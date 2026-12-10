require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { createOutboxWorker } = require("../email-service");
const { createEmailVerification } = require("../email-verification");
const { createEnquiryReplySender } = require("../enquiry-replies");
const { defaultSignupEmailTemplate } = require("../signup-email");

const env = {
  PUBLIC_BASE_URL: "https://library.example.test",
  MAIL_FROM: "hello@example.test",
};
const now = Date.parse("2026-12-10T09:00:00.000Z");
const tick = () => new Promise((resolve) => setImmediate(resolve));
const deferred = () => {
  let resolve;
  const promise = new Promise((yes) => { resolve = yes; });
  return { promise, resolve };
};

// Reads and commits genuinely yield; this catches accidentally treating a
// database promise as the old synchronous JSON object.
function asyncStore(initial) {
  let database = structuredClone(initial), tail = Promise.resolve(), failNext = false;
  return {
    async read() {
      await tail;
      await tick();
      return structuredClone(database);
    },
    update(mutator) {
      const operation = tail.then(async () => {
        await tick();
        if (failNext) { failNext = false; throw new Error("Disposable commit failed"); }
        const draft = structuredClone(database);
        const result = mutator(draft);
        assert.ok(!result?.then, "Store callbacks must finish synchronously.");
        await tick();
        database = draft;
        return structuredClone(result);
      });
      tail = operation.catch(() => {});
      return operation;
    },
    failNextCommit() { failNext = true; },
  };
}

function database(extra = {}) {
  return {
    users: [{
      id: "admin", role: "admin", name: "Fixture Admin", email: "admin@example.test",
    }],
    mailOutbox: [], signupEmailTests: [], enquiries: [],
    signupEmailTemplate: defaultSignupEmailTemplate(),
    ...extra,
  };
}

test("email template reads and saves wait for asynchronous storage and propagate failed commits", async () => {
  const store = asyncStore(database());
  const verification = createEmailVerification(store, { env, mailer: { configured: true } });
  assert.equal((await verification.info()).template.subject, defaultSignupEmailTemplate().subject);
  const proposed = { ...defaultSignupEmailTemplate(), subject: "A committed template" };
  assert.equal((await verification.save(proposed)).subject, proposed.subject);
  assert.equal((await store.read()).signupEmailTemplate.subject, proposed.subject);
  store.failNextCommit();
  await assert.rejects(verification.save({ ...proposed, subject: "Not committed" }), /commit failed/);
  assert.equal((await verification.info()).template.subject, proposed.subject);
});

test("verification and resend await database transactions and one-time verification cannot replay", async () => {
  const token = "a".repeat(64);
  const store = asyncStore(database({
    users: [{
      id: "customer", role: "customer", name: "Fixture Parent", email: "parent@example.test",
      emailVerificationRequired: true,
      emailVerification: {
        tokenHash: crypto.createHash("sha256").update(token).digest("hex"),
        expiresAt: new Date(now + 60000).toISOString(),
      },
    }],
  }));
  const verification = createEmailVerification(store, {
    env, mailer: { configured: true }, now: () => now,
  });
  assert.equal(await verification.verify(token), "customer");
  assert.equal((await store.read()).users[0].emailVerifiedAt, new Date(now).toISOString());
  await assert.rejects(verification.verify(token), /already used/);
  await store.update((draft) => {
    delete draft.users[0].emailVerifiedAt;
    delete draft.users[0].emailVerification;
  });
  assert.equal((await verification.resend("customer")).delivery, "pending");
  assert.equal((await store.read()).mailOutbox.length, 1);
});

test("outbox waits for asynchronous delivery status commits and removes private email bodies", async () => {
  const store = asyncStore(database({
    users: [{
      id: "customer", role: "customer", email: "parent@example.test",
      googleSubject: "fixture-google", emailVerifiedAt: new Date(now).toISOString(),
    }],
    mailOutbox: [{
      id: "welcome", kind: "google-welcome", userId: "customer", to: "parent@example.test",
      status: "pending", attempts: 0, nextAttemptAt: new Date(now).toISOString(),
      subject: "Fixture welcome", text: "Private fixture message", html: "<p>Private fixture</p>",
      inlineLogo: true,
    }],
  }));
  const calls = [];
  const worker = createOutboxWorker(store, {
    configured: true,
    async send(message) { calls.push(message.id); return "accepted-fixture"; },
  }, { now: () => now });
  await worker.flush();
  await worker.flush(undefined, true);
  assert.deepEqual(calls, ["welcome"]);
  const job = (await store.read()).mailOutbox[0];
  assert.equal(job.status, "sent");
  assert.equal(job.attempts, 1);
  assert.equal(job.text, undefined);
  assert.equal(job.html, undefined);
});

test("concurrent template tests claim a durable request once before contacting SMTP", async () => {
  const store = asyncStore(database());
  const entered = deferred(), release = deferred();
  let sends = 0;
  const verification = createEmailVerification(store, {
    env, now: () => now,
    mailer: {
      configured: true,
      async send() {
        sends++;
        assert.equal((await store.read()).signupEmailTests[0].status, "sending");
        entered.resolve();
        await release.promise;
      },
    },
  });
  const body = { requestId: crypto.randomUUID(), template: defaultSignupEmailTemplate() };
  const first = verification.sendTest("admin", body);
  await entered.promise;
  const duplicate = await verification.sendTest("admin", body);
  assert.equal(duplicate.status, "sending");
  release.resolve();
  assert.equal((await first).status, "sent");
  assert.equal(sends, 1);
  assert.equal((await store.read()).signupEmailTests.length, 1);
});

test("concurrent enquiry replies retain a single durable send claim with asynchronous storage", async () => {
  const store = asyncStore(database({
    enquiries: [{ id: "enquiry", email: "parent@example.test" }],
  }));
  const entered = deferred(), release = deferred();
  let sends = 0;
  const sender = createEnquiryReplySender(store, {
    configured: true,
    async send(message) {
      sends++;
      const saved = (await store.read()).enquiries[0].replies[0];
      assert.equal(saved.status, "sending");
      assert.equal(message.to, saved.to);
      entered.resolve();
      await release.promise;
    },
  });
  const body = { requestId: crypto.randomUUID(), subject: "Fixture enquiry", message: "Fixture reply." };
  // Start both before either read can finish, exercising the transactional recheck.
  const first = sender.send("enquiry", "admin", body);
  const second = sender.send("enquiry", "admin", body);
  await entered.promise;
  release.resolve();
  const results = await Promise.all([first, second]);
  assert.ok(results.some((result) => result.reply.status === "sent"));
  assert.equal(sends, 1);
  assert.equal((await store.read()).enquiries[0].replies.length, 1);
});

test("a rejected asynchronous send claim prevents any enquiry email from being sent", async () => {
  const store = asyncStore(database({
    enquiries: [{ id: "enquiry", email: "parent@example.test" }],
  }));
  const sender = createEnquiryReplySender(store, {
    configured: true, async send() { assert.fail("A failed claim cannot send email."); },
  });
  store.failNextCommit();
  await assert.rejects(sender.send("enquiry", "admin", {
    requestId: crypto.randomUUID(), subject: "Fixture enquiry", message: "Fixture reply.",
  }), /commit failed/);
  assert.equal((await store.read()).enquiries[0].replies, undefined);
});

function applicationJob() {
  return {
    id: "application-email", kind: "admin", applicationId: "application",
    to: "admin@example.test", status: "pending", attempts: 0,
    nextAttemptAt: new Date(now).toISOString(), subject: "Fixture application", text: "Fixture details.",
  };
}

test("independent outbox workers claim a shared SQL job only once before SMTP", async () => {
  const store = asyncStore(database({ mailOutbox: [applicationJob()] }));
  let sends = 0;
  const mailer = {
    configured: true,
    async send() {
      sends++;
      assert.equal((await store.read()).mailOutbox[0].status, "sending");
      await tick();
      return "accepted-fixture";
    },
  };
  const first = createOutboxWorker(store, mailer, { now: () => now });
  const second = createOutboxWorker(store, mailer, { now: () => now });
  await Promise.all([first.flush(), second.flush()]);
  assert.equal(sends, 1);
  assert.equal((await store.read()).mailOutbox[0].status, "sent");
});

test("an outbox claim failure cannot contact SMTP", async () => {
  const store = asyncStore(database({ mailOutbox: [applicationJob()] }));
  const worker = createOutboxWorker(store, {
    configured: true, async send() { assert.fail("The claim was not committed."); },
  }, { now: () => now });
  store.failNextCommit();
  await assert.rejects(worker.flush(), /commit failed/);
  assert.equal((await store.read()).mailOutbox[0].status, "pending");
});

test("accepted outbox mail with a failed final commit stays claimed across worker restarts", async () => {
  const store = asyncStore(database({ mailOutbox: [applicationJob()] }));
  let sends = 0;
  const mailer = {
    configured: true,
    async send() {
      sends++;
      store.failNextCommit();
      return "accepted-fixture";
    },
  };
  const first = createOutboxWorker(store, mailer, { now: () => now });
  await assert.rejects(first.flush(), /commit failed/);
  assert.equal((await store.read()).mailOutbox[0].status, "sending");
  await first.flush("application", true);
  await createOutboxWorker(store, mailer, { now: () => now }).flush("application", true);
  assert.equal(sends, 1, "Uncertain deliveries require review rather than automatic duplicates.");
});

test("failed SMTP sends return to pending with a safe delayed retry after a durable claim", async () => {
  const store = asyncStore(database({ mailOutbox: [applicationJob()] }));
  let sends = 0, reject = true;
  const worker = createOutboxWorker(store, {
    configured: true,
    async send() {
      sends++;
      if (reject) throw new Error("PRIVATE_SMTP_FIXTURE_SECRET");
      return "accepted-fixture";
    },
  }, { now: () => now });
  await worker.flush();
  const failed = (await store.read()).mailOutbox[0];
  assert.equal(failed.status, "pending");
  assert.equal(failed.attempts, 1);
  assert.ok(Date.parse(failed.nextAttemptAt) > now);
  assert.doesNotMatch(JSON.stringify(failed), /PRIVATE_SMTP_FIXTURE_SECRET/);
  await worker.flush();
  assert.equal(sends, 1, "An ordinary pass respects the retry delay.");
  reject = false;
  await worker.flush("application", true);
  assert.equal(sends, 2);
  assert.equal((await store.read()).mailOutbox[0].status, "sent");
});
