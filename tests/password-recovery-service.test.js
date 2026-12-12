const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const {
  createPasswordRecovery, cancelPasswordResetJobs, passwordResetObsolete, PASSWORD_RESET_TTL,
} = require("../password-recovery");
const { createOutboxWorker } = require("../email-service");

const env = {
  PUBLIC_BASE_URL: "https://library.example.test",
  MAIL_FROM: "hello@igcselibrary.com",
};
const password = "Original password fixture 2026";
const replacement = "Replacement password fixture 2026";
const hash = (text) => crypto.createHash("sha256").update(text).digest("hex");
function passwordRecord(value) {
  const salt = crypto.randomBytes(16).toString("hex");
  return { salt, hash: crypto.scryptSync(value, salt, 64).toString("hex") };
}
const baseCredentials = passwordRecord(password);

function fixture({ mailer, settings = env, users } = {}) {
  let time = Date.parse("2026-12-12T10:00:00Z");
  let database = {
    users: users || [{
      id: "customer", name: "Parent <script>alert(1)</script>", email: "parent@example.test",
      role: "customer", ...baseCredentials, emailVerificationRequired: true,
    }, {
      id: "other", name: "Another customer", email: "other@example.test", role: "customer", ...baseCredentials,
    }],
    sessions: [
      { userId: "customer", tokenHash: "session-one" },
      { userId: "customer", tokenHash: "session-two" },
      { userId: "other", tokenHash: "other-session" },
    ],
    subscriptions: [{ userId: "customer", status: "cancelled" }],
    invoices: [{ userId: "customer", total: 1000 }],
    chapterOrders: [{ userId: "customer", status: "paid" }],
    mailOutbox: [],
  };
  const store = {
    async read() { return structuredClone(database); },
    async update(mutator) {
      const next = structuredClone(database);
      const result = mutator(next);
      if (store.failNextCommit) { store.failNextCommit = false; throw new Error("Fixture commit failed"); }
      database = next;
      return structuredClone(result);
    },
  };
  const sent = [];
  mailer ||= { configured: true, async send(message) { sent.push(structuredClone(message)); return "fixture-message"; } };
  const recovery = createPasswordRecovery(store, {
    env: settings, mailer, now: () => time, passwordRecord,
  });
  const worker = createOutboxWorker(store, mailer, { now: () => time });
  return {
    store, recovery, worker, sent,
    now: () => time,
    advance(milliseconds) { time += milliseconds; },
    async user(id = "customer") { return (await store.read()).users.find((item) => item.id === id); },
    async job() { return (await store.read()).mailOutbox.filter((job) => job.kind === "password-reset").at(-1); },
    async token() {
      const job = await this.job();
      const match = job.text.match(/token=([a-f0-9]{64})/);
      assert.ok(match);
      return match[1];
    },
  };
}

test("recovery queues an escaped 30-minute email from the configured origin and stores only a token hash on the account", async () => {
  const f = fixture(), before = await f.store.read();
  const response = await f.recovery.request("  PARENT@example.test  ");
  const user = await f.user(), job = await f.job(), token = await f.token();
  assert.deepEqual(Object.keys(response), ["message"]);
  assert.equal(user.passwordReset.tokenHash, hash(token));
  assert.equal(Date.parse(user.passwordReset.expiresAt), f.now() + PASSWORD_RESET_TTL);
  assert.equal(PASSWORD_RESET_TTL, 30 * 60000);
  assert.equal(job.to, "parent@example.test");
  assert.equal(job.kind, "password-reset");
  assert.equal(job.tokenHash, user.passwordReset.tokenHash);
  assert.match(job.text, /https:\/\/library\.example\.test\/reset-password#\/reset-password\?token=[a-f0-9]{64}/);
  assert.match(job.text, /expires in 30 minutes/);
  assert.match(job.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(job.html, /<script>/);
  assert.equal(JSON.stringify(user).includes(token), false);
  assert.equal(JSON.stringify(response).includes(token), false);
  assert.equal(user.hash, before.users[0].hash);
  for (const collection of ["sessions", "subscriptions", "invoices", "chapterOrders"]) {
    assert.deepEqual((await f.store.read())[collection], before[collection]);
  }
  assert.equal(f.sent.length, 0, "Requesting a link does not wait for SMTP.");
});

test("unknown, Google-only, pending-deletion, unknown-state and transitional accounts receive the same generic result without mail", async () => {
  const f = fixture(), expected = await f.recovery.request("parent@example.test");
  for (const state of ["pending_deletion", "deletion_pending_billing", "deactivating", "unrecognised"]) {
    const g = fixture({ users: [{
      id: "customer", email: "parent@example.test", role: "customer", ...baseCredentials, accountStatus: state,
    }] });
    assert.deepEqual(await g.recovery.request("parent@example.test"), expected);
    assert.equal((await g.store.read()).mailOutbox.length, 0);
  }
  const google = fixture({ users: [{
    id: "google", email: "google@example.test", role: "customer", googleSubject: "fixture-google",
  }] });
  assert.deepEqual(await google.recovery.request("google@example.test"), expected);
  assert.deepEqual(await google.recovery.request("missing@example.test"), expected);
  assert.equal((await google.store.read()).mailOutbox.length, 0);
  const pendingBilling = fixture({ users: [{
    id: "customer", email: "parent@example.test", role: "customer", ...baseCredentials,
    accountStatus: "deactivated", billingCancellationPending: true,
  }] });
  assert.deepEqual(await pendingBilling.recovery.request("parent@example.test"), expected);
  assert.equal((await pendingBilling.store.read()).mailOutbox.length, 0);
});

test("invalid emails and unavailable delivery are validated before account lookup without disclosing existence", async () => {
  for (const value of ["", "bad", "a@example.test\r\nBcc:bad@example.test", null, [], {}, "a".repeat(255) + "@example.test"]) {
    const f = fixture();
    await assert.rejects(f.recovery.request(value), { statusCode: 400, field: "email" });
    assert.equal((await f.store.read()).mailOutbox.length, 0);
  }
  for (const settings of [
    { ...env, PUBLIC_BASE_URL: "https://evil.example.test/path" },
    { ...env, PUBLIC_BASE_URL: "https://user:password@library.example.test" },
    { ...env, PUBLIC_BASE_URL: "http://library.example.test" },
    { ...env, MAIL_FROM: "not-an-email" },
  ]) {
    const f = fixture({ settings });
    for (const email of ["parent@example.test", "missing@example.test"]) {
      await assert.rejects(f.recovery.request(email), { statusCode: 503 });
    }
    assert.equal((await f.store.read()).mailOutbox.length, 0);
  }
  const f = fixture({ mailer: { configured: false } });
  await assert.rejects(f.recovery.request("parent@example.test"), { statusCode: 503 });
  await assert.rejects(f.recovery.request("missing@example.test"), { statusCode: 503 });
});

test("request cooldown and hourly account limit persist and replacement requests invalidate older links", async () => {
  const f = fixture(), expected = await f.recovery.request("parent@example.test");
  const first = await f.token();
  await Promise.all([f.recovery.request("parent@example.test"), f.recovery.request("parent@example.test")]);
  assert.equal((await f.store.read()).mailOutbox.length, 1);
  for (let count = 2; count <= 5; count++) {
    f.advance(60000);
    assert.deepEqual(await f.recovery.request("parent@example.test"), expected);
    assert.equal((await f.user()).passwordReset.requests, count);
  }
  const jobs = (await f.store.read()).mailOutbox;
  assert.equal(jobs.length, 5);
  assert.equal(jobs[0].status, "cancelled");
  assert.equal(jobs[0].text, undefined);
  assert.equal(jobs[0].html, undefined);
  assert.equal(jobs[0].inlineLogo, undefined);
  await assert.rejects(f.recovery.reset({ token: first, newPassword: replacement, confirmPassword: replacement }), {
    statusCode: 400, field: "token",
  });
  f.advance(60000);
  assert.deepEqual(await f.recovery.request("parent@example.test"), expected);
  assert.equal((await f.store.read()).mailOutbox.length, 5);
  f.advance(3600000);
  await f.recovery.request("parent@example.test");
  assert.equal((await f.user()).passwordReset.requests, 1);
  assert.equal((await f.store.read()).mailOutbox.length, 6);
});

test("a successful reset changes credentials once, revokes all user sessions and preserves purchases and verification state", async () => {
  const f = fixture();
  await f.recovery.request("parent@example.test");
  const token = await f.token(), before = await f.store.read();
  const result = await f.recovery.reset({ token, newPassword: replacement, confirmPassword: replacement });
  const user = await f.user(), after = await f.store.read();
  assert.equal(result.userId, "customer");
  assert.match(result.message, /Sign in with your new password/);
  assert.notEqual(user.salt, baseCredentials.salt);
  assert.notEqual(user.hash, baseCredentials.hash);
  assert.equal(user.hash, crypto.scryptSync(replacement, user.salt, 64).toString("hex"));
  assert.equal(user.passwordReset, undefined);
  assert.ok(user.passwordChangedAt);
  assert.deepEqual(after.sessions, before.sessions.filter((session) => session.userId !== user.id));
  for (const collection of ["subscriptions", "invoices", "chapterOrders"]) {
    assert.deepEqual(after[collection], before[collection]);
  }
  assert.equal(user.emailVerificationRequired, true);
  assert.equal(user.emailVerifiedAt, undefined);
  assert.equal(user.accountStatus, undefined);
  assert.equal((await f.job()).status, "cancelled");
  assert.equal((await f.job()).text, undefined);
  await assert.rejects(f.recovery.reset({ token, newPassword: password, confirmPassword: password }), {
    statusCode: 400, field: "token",
  });
});

test("admins, tutors and deactivated customers can reset without changing their roles or reactivating billing", async () => {
  for (const role of ["admin", "tutor", "customer"]) {
    const f = fixture({ users: [{
      id: "customer", email: "parent@example.test", role, ...baseCredentials,
      ...(role === "customer" ? { accountStatus: "deactivated", deactivatedAt: "2026-12-01T00:00:00Z" } : {}),
    }] });
    await f.recovery.request("parent@example.test");
    const before = await f.store.read(), token = await f.token();
    await f.recovery.reset({ token, newPassword: replacement, confirmPassword: replacement });
    const after = await f.store.read(), user = await f.user();
    assert.equal(user.role, role);
    assert.equal(user.accountStatus, before.users[0].accountStatus);
    assert.deepEqual(after.subscriptions, before.subscriptions);
  }
});

test("expired tokens, changed credentials or emails and deletion after requesting a link all fail closed", async () => {
  for (const change of ["expired", "password", "email", "deleted", "deletion-requested"]) {
    const f = fixture();
    await f.recovery.request("parent@example.test");
    const token = await f.token();
    if (change === "expired") f.advance(PASSWORD_RESET_TTL);
    else await f.store.update((database) => {
      const user = database.users[0];
      if (change === "password") Object.assign(user, passwordRecord("A manually changed password 2026"));
      if (change === "email") user.email = "changed@example.test";
      if (change === "deleted") database.users.shift();
      if (change === "deletion-requested") user.accountStatus = "deletion_pending_billing";
    });
    const before = await f.store.read();
    await assert.rejects(f.recovery.reset({ token, newPassword: replacement, confirmPassword: replacement }), {
      statusCode: 400, field: "token",
    });
    assert.deepEqual(await f.store.read(), before);
  }
});

test("invalid new passwords and unmatched confirmation do not consume a valid token", async () => {
  const f = fixture();
  await f.recovery.request("parent@example.test");
  const token = await f.token();
  for (const newPassword of ["short", "a".repeat(129), null, 12345]) {
    await assert.rejects(f.recovery.reset({ token, newPassword, confirmPassword: newPassword }), {
      statusCode: 400, field: "newPassword",
    });
  }
  await assert.rejects(f.recovery.reset({ token, newPassword: replacement, confirmPassword: password }), {
    statusCode: 400, field: "confirmPassword",
  });
  for (const body of [null, [], { token, newPassword: replacement, confirmPassword: replacement, userId: "other" }]) {
    await assert.rejects(f.recovery.reset(body), { statusCode: 400 });
  }
  for (const invalid of ["", "wrong", "a".repeat(63), "A".repeat(64), {}, null]) {
    await assert.rejects(f.recovery.reset({ token: invalid, newPassword: replacement, confirmPassword: replacement }), {
      statusCode: 400, field: "token",
    });
  }
  assert.ok((await f.user()).passwordReset);
  await f.recovery.reset({ token, newPassword: replacement, confirmPassword: replacement });
  assert.equal((await f.user()).passwordReset, undefined);
});

test("concurrent resets can consume a token only once and a failed commit preserves recoverability and sessions", async () => {
  const f = fixture();
  await f.recovery.request("parent@example.test");
  const token = await f.token(), before = await f.store.read();
  f.store.failNextCommit = true;
  await assert.rejects(f.recovery.reset({ token, newPassword: replacement, confirmPassword: replacement }), /Fixture commit failed/);
  assert.deepEqual(await f.store.read(), before);
  const results = await Promise.allSettled([
    f.recovery.reset({ token, newPassword: replacement, confirmPassword: replacement }),
    f.recovery.reset({ token, newPassword: password, confirmPassword: password }),
  ]);
  assert.equal(results.filter((item) => item.status === "fulfilled").length, 1);
  assert.equal(results.filter((item) => item.status === "rejected").length, 1);
});

test("password-change stamps always advance even when an earlier change used the same millisecond", async () => {
  const f = fixture();
  await f.store.update((database) => { database.users[0].passwordChangedAt = new Date(f.now()).toISOString(); });
  await f.recovery.request("parent@example.test");
  const token = await f.token();
  await f.recovery.reset({ token, newPassword: replacement, confirmPassword: replacement });
  assert.equal(Date.parse((await f.user()).passwordChangedAt), f.now() + 1);
});

test("outbox sends reset emails through the existing worker and discards their private link after acceptance", async () => {
  const f = fixture();
  await f.recovery.request("parent@example.test");
  const token = await f.token();
  await f.worker.flush();
  assert.equal(f.sent.length, 1);
  assert.match(f.sent[0].text, new RegExp(token));
  const job = await f.job();
  assert.equal(job.status, "sent");
  for (const key of ["text", "html", "inlineLogo"]) assert.equal(job[key], undefined);
  await f.worker.flush();
  assert.equal(f.sent.length, 1);
});

test("outbox discards obsolete links before attempting delivery even when SMTP is disabled", async () => {
  for (const obsoleteBy of ["expired", "password-change", "email-change", "deleted", "deletion", "replaced"]) {
    const f = fixture();
    await f.recovery.request("parent@example.test");
    const firstJob = await f.job();
    if (obsoleteBy === "expired") f.advance(PASSWORD_RESET_TTL);
    else if (obsoleteBy === "replaced") { f.advance(60000); await f.recovery.request("parent@example.test"); }
    else await f.store.update((database) => {
      if (obsoleteBy === "password-change") database.users[0].hash = "changed";
      if (obsoleteBy === "email-change") database.users[0].email = "new@example.test";
      if (obsoleteBy === "deleted") database.users.shift();
      if (obsoleteBy === "deletion") database.users[0].accountStatus = "pending_deletion";
    });
    assert.equal(passwordResetObsolete(await f.store.read(), firstJob, f.now()), true);
    const disabledWorker = createOutboxWorker(f.store, { configured: false }, { now: f.now });
    await disabledWorker.flush();
    const retired = (await f.store.read()).mailOutbox.find((job) => job.id === firstJob.id);
    assert.equal(retired.status, obsoleteBy === "expired" ? "expired" : "cancelled");
    assert.equal(retired.text, undefined);
    assert.equal(retired.html, undefined);
    assert.equal(retired.inlineLogo, undefined);
    assert.equal(f.sent.length, 0);
  }
});

test("failed delivery retries without exposing provider details and expiration cancels retries", async () => {
  let count = 0;
  const f = fixture({ mailer: {
    configured: true, async send() { count++; throw new Error("PRIVATE_SMTP_PASSWORD_AND_TOKEN"); },
  } });
  await f.recovery.request("parent@example.test");
  await f.worker.flush();
  assert.equal(count, 1);
  assert.equal((await f.job()).status, "pending");
  assert.equal(JSON.stringify(await f.store.read()).includes("PRIVATE_SMTP_PASSWORD_AND_TOKEN"), false);
  f.advance(PASSWORD_RESET_TTL);
  await f.worker.flush();
  assert.equal(count, 1);
  assert.equal((await f.job()).status, "expired");
  assert.equal((await f.job()).text, undefined);
});

test("scoped worker flushes only the selected account's reset and cancellation removes pending token bodies", async () => {
  const f = fixture();
  await f.recovery.request("parent@example.test");
  await f.recovery.request("other@example.test");
  await f.worker.flush(undefined, false, { passwordResetUserId: "other" });
  assert.equal(f.sent.length, 1);
  assert.equal(f.sent[0].to, "other@example.test");
  assert.equal((await f.store.read()).mailOutbox.find((job) => job.userId === "customer").status, "pending");
  await f.store.update((database) => cancelPasswordResetJobs(database, "customer"));
  const cancelled = (await f.store.read()).mailOutbox.find((job) => job.userId === "customer");
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.text, undefined);
});

test("a post-delivery database failure keeps the send claimed instead of sending the reset link twice", async () => {
  let accepted = 0;
  let f;
  f = fixture({ mailer: {
    configured: true,
    async send() {
      accepted++;
      f.store.failNextCommit = true;
      return "fixture-provider-accepted";
    },
  } });
  await f.recovery.request("parent@example.test");
  await assert.rejects(f.worker.flush(), /Fixture commit failed/);
  assert.equal((await f.job()).status, "sending");
  f.advance(60000);
  await f.worker.flush();
  assert.equal(accepted, 1);
  f.advance(PASSWORD_RESET_TTL);
  await f.worker.flush();
  assert.equal((await f.job()).status, "expired");
  assert.equal((await f.job()).text, undefined);
});

test("a reset or replacement during slow SMTP delivery cannot revive the obsolete link or restore its body", async () => {
  let finish;
  const sending = new Promise((resolve) => { finish = resolve; });
  const f = fixture({ mailer: { configured: true, async send() { await sending; return "fixture-accepted"; } } });
  await f.recovery.request("parent@example.test");
  const token = await f.token();
  const flush = f.worker.flush();
  for (let tries = 0; tries < 20 && (await f.job()).status !== "sending"; tries++) {
    await new Promise(setImmediate);
  }
  assert.equal((await f.job()).status, "sending");
  await f.recovery.reset({ token, newPassword: replacement, confirmPassword: replacement });
  finish();
  await flush;
  const job = await f.job();
  assert.equal(job.status, "cancelled");
  assert.equal(job.text, undefined);
  assert.equal(job.html, undefined);
  await assert.rejects(f.recovery.reset({ token, newPassword: password, confirmPassword: password }), {
    statusCode: 400, field: "token",
  });
});
