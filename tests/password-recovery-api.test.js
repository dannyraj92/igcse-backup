require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createAppServer, createStore } = require("../server");

// Disposable accounts, local HTTP and injected email only: never real settings,
// Hostinger storage, Stripe, Google or an SMTP provider.
const recoveryEnv = {
  PUBLIC_BASE_URL: "https://library.example.test",
  MAIL_FROM: "hello@igcselibrary.com",
};
const oldPassword = process.env.STAGING_CUSTOMER_PASSWORD;
const newPassword = "Different Parent Password!2026";
const cookieFrom = (response) => response.headers.get("set-cookie")?.split(";")[0] || "";
const jobs = (f) => f.store.read().mailOutbox.filter((job) => job.kind === "password-reset");
const tokenFrom = (job) => {
  const match = job?.text?.match(/\/reset-password#\/reset-password\?token=([a-f0-9]{64})/);
  assert.ok(match, "The private queued email has a reset link.");
  return match[1];
};

async function fixture(context, options = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-recovery-api-"));
  const dbPath = path.join(directory, "accounts.json");
  const storagePath = path.join(directory, "materials");
  const store = createStore(dbPath, storagePath);
  let now = Date.parse("2026-12-10T08:00:00Z");
  const calls = [];
  const mailer = options.mailer || {
    configured: true,
    async send(message) { calls.push(structuredClone(message)); return "fixture-accepted"; },
  };
  const asyncStore = {
    storagePath,
    async read() { await Promise.resolve(); return store.read(); },
    async update(mutator) { await Promise.resolve(); return store.update(mutator); },
  };
  const f = { directory, store, calls, mailer };
  f.advance = (milliseconds) => { now += milliseconds; };
  f.request = (route, { method = "GET", body, raw, cookie = "", headers = {} } = {}) => fetch(f.base + route, {
    method,
    headers: {
      ...(body === undefined && raw === undefined ? {} : { "Content-Type": "application/json" }),
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    ...(raw !== undefined ? { body: raw } : body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  f.post = (route, body, cookie = "", headers = {}) => f.request(route, { method: "POST", body, cookie, headers });
  f.login = async (email = process.env.STAGING_CUSTOMER_EMAIL, password = oldPassword) => {
    const response = await f.post("/api/auth/login", { email, password });
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
    return cookieFrom(response);
  };
  f.forgot = (email = process.env.STAGING_CUSTOMER_EMAIL, headers = {}) =>
    f.post("/api/auth/forgot-password", { email }, "", headers);
  f.reset = (token, password = newPassword, cookie = "") =>
    f.post("/api/auth/reset-password", { token, newPassword: password, confirmPassword: password }, cookie);
  f.server = createAppServer({
    dbPath, storagePath, store: options.asyncStore ? asyncStore : store,
    mailer, verificationEnv: recoveryEnv, passwordRecoveryEnv: recoveryEnv,
    verificationNow: () => now, passwordRecoveryNow: () => now, accountNow: () => now,
    accountWorker: false, emailWorker: false, ...options,
    // asyncStore is a fixture option rather than an application setting.
    ...(options.asyncStore ? { store: asyncStore } : {}),
  });
  await new Promise((resolve) => f.server.listen(0, "127.0.0.1", resolve));
  f.base = `http://127.0.0.1:${f.server.address().port}`;
  context.after(async () => {
    if (f.server.listening) await new Promise((resolve) => f.server.close(resolve));
    await f.server.dispose();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  return f;
}

test("recovery email, page opening and reset form replace the password without automatically signing in", async (context) => {
  const f = await fixture(context);
  const first = await f.login(), second = await f.login();
  const customerId = f.store.read().users.find((user) => user.email === process.env.STAGING_CUSTOMER_EMAIL).id;
  const before = f.store.read();
  const request = await f.forgot();
  assert.equal(request.status, 200);
  assert.deepEqual(Object.keys(await request.json()), ["message"]);
  assert.equal(f.calls.length, 0, "The fixture never contacts an email provider.");
  const token = tokenFrom(jobs(f).at(-1));
  const page = await f.request("/reset-password");
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("referrer-policy"), "no-referrer");
  assert.equal(page.headers.get("cache-control"), "no-store");
  assert.doesNotMatch(await page.text(), new RegExp(token));
  const getReset = await f.request("/api/auth/reset-password?token=" + token);
  assert.equal(getReset.status, 404);
  assert.ok(f.store.read().users.find((user) => user.id === customerId).passwordReset);
  const result = await f.reset(token, newPassword, first);
  assert.equal(result.status, 200);
  assert.match(result.headers.get("set-cookie"), /igcse_session=;.*Max-Age=0/);
  const response = await result.json();
  assert.equal(response.reset, true);
  assert.equal(response.user, undefined);
  assert.equal(response.userId, undefined);
  assert.equal(response.token, undefined);
  assert.match(response.message, /Sign in/);
  const saved = f.store.read().users.find((user) => user.id === customerId);
  assert.equal(saved.passwordReset, undefined);
  assert.notEqual(saved.hash, before.users.find((user) => user.id === customerId).hash);
  assert.equal(f.store.read().sessions.some((session) => session.userId === customerId), false);
  for (const cookie of [first, second]) {
    const status = await f.request("/api/status", { cookie });
    assert.equal((await status.json()).user, null);
  }
  const oldLogin = await f.post("/api/auth/login", { email: saved.email, password: oldPassword });
  assert.equal(oldLogin.status, 401);
  assert.ok(await f.login(saved.email, newPassword));
  for (const key of ["resources", "plans", "subscriptions", "invoices", "chapterOrders"]) {
    assert.deepEqual(f.store.read()[key], before[key], key);
  }
});

test("unknown, Google-only, deleted and eligible emails return the same public message", async (context) => {
  const f = await fixture(context);
  f.store.update((database) => {
    database.users.push({
      id: "google_fixture", role: "customer", name: "Google Only", email: "google@example.test",
      googleSubject: "fixture-subject", emailVerifiedAt: "2026-12-09T00:00:00Z",
    });
    database.users.push({
      ...database.users.find((user) => user.role === "customer"),
      id: "past_fixture", email: "past@example.test", accountStatus: "pending_deletion",
      deletionRequestedAt: "2026-12-09T00:00:00Z", deleteAfter: "2027-02-07T00:00:00Z",
    });
  });
  const replies = [];
  for (const email of [
    "missing@example.test", "google@example.test", "past@example.test",
    process.env.STAGING_CUSTOMER_EMAIL,
  ]) {
    const response = await f.forgot(email);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("set-cookie"), null);
    replies.push(await response.json());
  }
  assert.ok(replies.every((reply) => JSON.stringify(reply) === JSON.stringify(replies[0])));
  assert.deepEqual(Object.keys(replies[0]), ["message"]);
  assert.equal(jobs(f).length, 1);
  assert.equal(jobs(f)[0].to, process.env.STAGING_CUSTOMER_EMAIL);
});

test("replaced, expired, replayed and malformed reset links cannot change credentials", async (context) => {
  const f = await fixture(context);
  await f.forgot();
  const oldToken = tokenFrom(jobs(f).at(-1));
  f.advance(61000);
  await f.forgot();
  const replacement = tokenFrom(jobs(f).at(-1));
  assert.notEqual(replacement, oldToken);
  assert.equal((await f.reset(oldToken)).status, 400);
  assert.equal((await f.reset("<script>bad</script>")).status, 400);
  f.advance(30 * 60000);
  assert.equal((await f.reset(replacement)).status, 400);
  await f.forgot();
  const current = tokenFrom(jobs(f).at(-1));
  assert.equal((await f.reset(current)).status, 200);
  const replay = await f.reset(current, "Another Replacement Password!2026");
  assert.equal(replay.status, 400);
  assert.equal((await replay.json()).field, "token");
  assert.ok(await f.login(process.env.STAGING_CUSTOMER_EMAIL, newPassword));
});

test("input and origin validation reject extra fields, form posts and malformed recovery data", async (context) => {
  const f = await fixture(context);
  for (const [route, body] of [
    ["/api/auth/forgot-password", { email: process.env.STAGING_CUSTOMER_EMAIL, userId: "owner" }],
    ["/api/auth/forgot-password", { email: "bad\r\nBcc: attacker@example.test" }],
    ["/api/auth/forgot-password", { email: ["parent@example.test"] }],
    ["/api/auth/reset-password", { token: "a".repeat(64), newPassword, confirmPassword: newPassword, userId: "owner" }],
    ["/api/auth/reset-password", { token: "a".repeat(64), newPassword: "short", confirmPassword: "short" }],
    ["/api/auth/reset-password", { token: "a".repeat(64), newPassword, confirmPassword: "does not match" }],
  ]) {
    assert.equal((await f.post(route, body)).status, 400, route);
  }
  const formPost = await f.request("/api/auth/forgot-password", {
    method: "POST", raw: "email=parent%40example.test", headers: { "Content-Type": "application/x-www-form-urlencoded" },
  });
  assert.equal(formPost.status, 415);
  const foreign = await f.forgot(process.env.STAGING_CUSTOMER_EMAIL, { Origin: "https://attacker.example" });
  assert.equal(foreign.status, 403);
  const oversized = await f.request("/api/auth/forgot-password", {
    method: "POST", raw: JSON.stringify({ email: "x".repeat(5000) + "@example.test" }),
  }).catch((error) => error);
  // The server can close an oversized request before returning a body.
  assert.ok(oversized instanceof Error || oversized.status === 413);
  assert.equal(jobs(f).length, 0);
});

test("reset links use the configured public origin and never a supplied Host header", async (context) => {
  const f = await fixture(context);
  const response = await f.forgot(process.env.STAGING_CUSTOMER_EMAIL, { Host: "attacker.example" });
  assert.equal(response.status, 200);
  const job = jobs(f).at(-1);
  assert.match(job.text, /https:\/\/library\.example\.test\/reset-password#/);
  assert.doesNotMatch(job.text + job.html, /attacker\.example/);
});

test("recovery pages and APIs remain available during maintenance without granting public access", async (context) => {
  const f = await fixture(context);
  f.store.update((database) => { database.maintenance.enabled = true; });
  assert.equal((await f.request("/")).status, 503);
  for (const route of ["/forgot-password", "/forgot-password/", "/reset-password", "/reset-password/"]) {
    const response = await f.request(route);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  }
  assert.equal((await f.forgot()).status, 200);
  assert.equal((await f.reset(tokenFrom(jobs(f).at(-1)))).status, 200);
  assert.equal((await f.request("/api/catalog")).status, 503);
  assert.equal(f.store.read().maintenance.enabled, true);
});

test("ordinary password changes cancel outstanding reset links before another session can use them", async (context) => {
  const f = await fixture(context);
  const cookie = await f.login();
  await f.forgot();
  const token = tokenFrom(jobs(f).at(-1));
  const change = await f.post("/api/auth/change-password", {
    currentPassword: oldPassword, newPassword, confirmPassword: newPassword,
  }, cookie);
  assert.equal(change.status, 200);
  assert.equal((await f.reset(token, "Unwanted Replacement Password!2026")).status, 400);
  assert.equal(jobs(f)[0].status, "cancelled");
  assert.equal(jobs(f)[0].text, undefined);
  assert.ok(await f.login(process.env.STAGING_CUSTOMER_EMAIL, newPassword));
});

test("account closure invalidates an existing link and a later reset never reactivates a deactivated customer", async (context) => {
  const f = await fixture(context);
  const cookie = await f.login();
  await f.forgot();
  const token = tokenFrom(jobs(f).at(-1));
  const closed = await f.post("/api/account/deactivate", { confirmation: "DEACTIVATE" }, cookie);
  assert.equal(closed.status, 200, JSON.stringify(await closed.clone().json()));
  assert.equal((await f.reset(token)).status, 400);
  const userId = f.store.read().users.find((user) => user.email === process.env.STAGING_CUSTOMER_EMAIL).id;
  assert.equal(f.store.read().users.find((user) => user.id === userId).accountStatus, "deactivated");
  await f.forgot();
  const current = tokenFrom(jobs(f).at(-1));
  assert.equal((await f.reset(current)).status, 200);
  const saved = f.store.read().users.find((user) => user.id === userId);
  assert.equal(saved.accountStatus, "deactivated");
  assert.equal(saved.billingCancellationPending, false);
  assert.equal(f.store.read().sessions.some((session) => session.userId === userId), false);
  const login = await f.post("/api/auth/login", { email: saved.email, password: newPassword });
  assert.equal(login.status, 200);
  assert.equal((await login.json()).needsAccountReactivation, true);
});

test("concurrent reset requests against an asynchronous store consume one token only once", async (context) => {
  const f = await fixture(context, { asyncStore: true });
  await f.forgot();
  const token = tokenFrom(jobs(f).at(-1));
  const attempts = await Promise.all([
    f.reset(token, "First Concurrent Password!2026"),
    f.reset(token, "Second Concurrent Password!2026"),
  ]);
  assert.deepEqual(attempts.map((response) => response.status).sort(), [200, 400]);
  assert.equal(f.store.read().sessions.length, 0);
  assert.equal(f.store.read().users.find((user) => user.email === process.env.STAGING_CUSTOMER_EMAIL).passwordReset, undefined);
});

test("a slow email transport does not delay the generic recovery request response", async (context) => {
  let accept;
  let started;
  const began = new Promise((resolve) => { started = resolve; });
  const held = new Promise((resolve) => { accept = resolve; });
  const mailer = {
    configured: true,
    async send() { started(); await held; return "fixture-accepted"; },
  };
  const f = await fixture(context, { mailer, emailWorker: true });
  let timeout;
  try {
    const pending = f.forgot();
    const response = await Promise.race([
      pending,
      new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error("Request waited for SMTP.")), 2000); }),
    ]);
    assert.equal(response.status, 200);
    await began;
    assert.deepEqual(Object.keys(await response.json()), ["message"]);
  } finally { clearTimeout(timeout); accept(); }
});

test("unavailable email configuration does not reveal whether an account exists", async (context) => {
  const f = await fixture(context, { mailer: { configured: false, async send() { assert.fail("No provider call"); } } });
  const unknown = await f.forgot("unknown@example.test");
  const known = await f.forgot();
  assert.equal(unknown.status, 503);
  assert.equal(known.status, 503);
  assert.deepEqual(await unknown.json(), await known.json());
  assert.equal(jobs(f).length, 0);
});
