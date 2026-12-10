require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { OAuth2Client } = require("google-auth-library");
const { createAppServer, createStore } = require("../server");

// Every account, SMTP transport and database here is disposable. No real mail
// provider, Stripe service, private .env or customer database is used.
const verificationEnv = {
  PUBLIC_BASE_URL: "https://library.example.test",
  MAIL_FROM: "hello@igcselibrary.com",
};
const signupBody = (email = "new-parent@example.test") => ({
  name: "New Parent", email, password: "NewParentFixture!2026",
});
const digest = (token) => crypto.createHash("sha256").update(token).digest("hex");
const sessionCookie = (response) => response.headers.get("set-cookie")?.split(";")[0] || "";
const signupJobs = (f, userId) => f.store.read().mailOutbox.filter((job) =>
  job.kind === "email-verification" && (!userId || job.userId === userId));
const welcomeJobs = (f, userId) => f.store.read().mailOutbox.filter((job) =>
  job.kind === "google-welcome" && (!userId || job.userId === userId));
function tokenIn(job) {
  const match = `${job?.text || ""}\n${job?.html || ""}`.match(/[?&]token=([a-f0-9]{64})/);
  assert.ok(match, "The queued verification email contains its secure link.");
  return match[1];
}
async function eventually(check) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.ok(check(), "The injected transport finished processing the queued job.");
}

async function fixture(context, options = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-verification-"));
  const dbPath = path.join(directory, "db.json"), storagePath = path.join(directory, "materials");
  const store = createStore(dbPath, storagePath), calls = [];
  let now = Date.parse("2026-12-10T08:00:00Z");
  const mailer = options.mailer || {
    configured: true,
    async send(message) { calls.push(structuredClone(message)); return "fixture-provider-accepted"; },
  };
  const f = { directory, dbPath, storagePath, store, calls, mailer };
  f.request = (route, method = "GET", body, cookie = "", headers = {}) => fetch(f.base + route, {
    method,
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  f.login = async (role = "admin", email, password) => {
    const response = await f.request("/api/auth/login", "POST", {
      email: email || process.env[role === "admin" ? "STAGING_ADMIN_EMAIL" : "STAGING_CUSTOMER_EMAIL"],
      password: password || process.env[role === "admin" ? "STAGING_ADMIN_PASSWORD" : "STAGING_CUSTOMER_PASSWORD"],
    });
    assert.equal(response.status, 200);
    return sessionCookie(response);
  };
  f.signup = async (email) => {
    const body = signupBody(email);
    const response = await f.request("/api/auth/signup", "POST", body);
    assert.equal(response.status, 201, JSON.stringify(await response.clone().json()));
    const result = await response.json();
    return { ...result, cookie: sessionCookie(response), input: body };
  };
  f.advance = (milliseconds) => { now += milliseconds; };
  f.now = () => now;
  f.start = async () => {
    f.server = createAppServer({
      dbPath, storagePath, mailer, emailWorker: false, verificationEnv,
      verificationNow: () => now, ...options,
    });
    await new Promise((resolve) => f.server.listen(0, "127.0.0.1", resolve));
    f.base = `http://127.0.0.1:${f.server.address().port}`;
    f.owner = await f.login();
    f.customer = await f.login("customer");
  };
  f.restart = async () => {
    if (f.server?.listening) await new Promise((resolve) => f.server.close(resolve));
    await f.start();
  };
  context.after(async () => {
    if (f.server?.listening) await new Promise((resolve) => f.server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  await f.start();
  return f;
}

async function googleFixture(context, options = {}) {
  const clientId = "123456789-verificationfixture.apps.googleusercontent.com";
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const googleClient = new OAuth2Client({ clientId });
  googleClient.getFederatedSignonCertsAsync = async () => ({
    certs: { fixture: publicKey.export({ type: "spki", format: "pem" }) },
  });
  const f = await fixture(context, { googleEnv: { GOOGLE_CLIENT_ID: clientId }, googleClient, ...options });
  f.googleSignIn = async (overrides = {}, session = "", intent = "signin") => {
    const challenge = await f.request("/api/auth/google/challenge", "POST", {
      intent, ...(intent === "link" ? { currentPassword: signupBody().password } : {}),
    }, session, { Origin: f.base });
    assert.equal(challenge.status, 200, JSON.stringify(await challenge.clone().json()));
    const nonce = (await challenge.json()).nonce;
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const now = Math.floor(Date.now() / 1000);
    const content = `${encode({ alg: "RS256", kid: "fixture" })}.${encode({
      aud: clientId, iss: "https://accounts.google.com", iat: now, exp: now + 3600,
      nonce, sub: "google_verification_fixture", name: "Google Parent",
      email: "verified-parent@gmail.com", email_verified: true, ...overrides,
    })}`;
    const credential = `${content}.${crypto.sign("RSA-SHA256", Buffer.from(content), privateKey).toString("base64url")}`;
    return f.request("/api/auth/google/credential", "POST", { credential },
      [session, sessionCookie(challenge)].filter(Boolean).join("; "), { Origin: f.base });
  };
  return f;
}

test("signup queues a private 24-hour link, stores only its hash on the account and grants browsing access", async (context) => {
  const f = await fixture(context), before = f.store.read();
  const result = await f.signup();
  assert.equal(result.user.emailVerificationRequired, true);
  assert.equal(result.user.emailVerified, false);
  assert.equal(result.subscription, null);
  assert.ok(result.cookie);
  assert.equal(result.verification.required, true);
  const account = f.store.read().users.find((user) => user.id === result.user.id);
  const jobs = signupJobs(f, account.id);
  assert.equal(jobs.length, 1);
  const token = tokenIn(jobs[0]);
  assert.equal(account.emailVerification.tokenHash, digest(token));
  assert.equal(Date.parse(account.emailVerification.expiresAt), f.now() + 24 * 3600000);
  assert.equal(Date.parse(jobs[0].expiresAt), f.now() + 24 * 3600000);
  assert.match(jobs[0].text, /https:\/\/library\.example\.test\/verify-email#\/verify-email\?token=/);
  assert.ok(!JSON.stringify(account).includes(token));
  assert.ok(!JSON.stringify(result).includes(token));
  for (const privateField of ["emailVerification", "tokenHash", "salt", "hash"]) {
    assert.equal(result.user[privateField], undefined);
  }
  assert.equal((await f.request("/api/catalog", "GET", undefined, result.cookie)).status, 200);
  const status = await (await f.request("/api/status", "GET", undefined, result.cookie)).json();
  assert.equal(status.user.emailVerificationRequired, true);
  assert.equal(f.calls.length, 0);
  for (const key of ["plans", "resources", "subscriptions", "invoices", "chapterOrders"]) {
    assert.deepEqual(f.store.read()[key], before[key], key);
  }
});

test("legacy customers keep access without falsely marking them verified or changing their saved account", async (context) => {
  const f = await fixture(context), original = f.store.read().users.find((user) => user.role === "customer");
  const status = await (await f.request("/api/status", "GET", undefined, f.customer)).json();
  assert.equal(status.user.emailVerificationRequired, false);
  assert.equal(status.user.emailVerified, false);
  assert.deepEqual(f.store.read().users.find((user) => user.id === original.id), original);
  f.store.update((database) => { database.subscriptionsEnabled = true; });
  const activation = await f.request("/api/staging/activate-subscription", "POST",
    { planId: "ks3", billing: "monthly" }, f.customer);
  assert.equal(activation.status, 201);
  assert.equal(signupJobs(f).length, 0);
});

test("new unverified customers cannot start any checkout or activate staging access", async (context) => {
  const f = await fixture(context), result = await f.signup();
  f.store.update((database) => { database.subscriptionsEnabled = true; });
  for (const [route, body] of [
    ["/api/payments/chapters/checkout", { resourceIds: [1], quote: [{ id: 1, unitAmount: 1000 }] }],
    ["/api/payments/create-checkout-session", { planId: "ks3", billing: "monthly" }],
    ["/api/staging/activate-subscription", { planId: "ks3", billing: "monthly" }],
  ]) {
    const response = await f.request(route, "POST", body, result.cookie);
    assert.equal(response.status, 403, route);
    const error = await response.json();
    assert.equal(error.code, "EMAIL_VERIFICATION_REQUIRED");
    assert.match(error.error, /verify/i);
  }
  const database = f.store.read();
  assert.equal(database.checkoutAttempts.length, 0);
  assert.equal(database.chapterOrders.length, 0);
  assert.equal(database.subscriptions.length, 0);
});

test("verification is explicit, single-use, tied to its account and never signs another browser into that account", async (context) => {
  const f = await fixture(context), first = await f.signup(), second = await f.signup("second-parent@example.test");
  const job = signupJobs(f, first.user.id)[0], token = tokenIn(job);
  assert.notEqual((await f.request(`/api/auth/verify-email?token=${token}`)).status, 200);
  assert.ok(!f.store.read().users.find((user) => user.id === first.user.id).emailVerifiedAt);
  const response = await f.request("/api/auth/verify-email", "POST", { token }, second.cookie);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.verified, true);
  assert.equal(body.user.id, second.user.id);
  assert.equal(body.user.emailVerificationRequired, true);
  assert.equal(response.headers.get("set-cookie"), null);
  const firstSaved = f.store.read().users.find((user) => user.id === first.user.id);
  assert.equal(Date.parse(firstSaved.emailVerifiedAt), f.now());
  assert.ok(!firstSaved.emailVerification?.tokenHash);
  const firstStatus = await (await f.request("/api/status", "GET", undefined, first.cookie)).json();
  assert.equal(firstStatus.user.emailVerified, true);
  assert.equal(firstStatus.user.emailVerificationRequired, false);
  const replay = await f.request("/api/auth/verify-email", "POST", { token }, first.cookie);
  assert.equal(replay.status, 400);
  assert.ok(!JSON.stringify(await replay.json()).includes(token));
  const oldMail = signupJobs(f, first.user.id)[0];
  assert.ok(!oldMail.text && !oldMail.html);
  assert.ok(!JSON.stringify(oldMail).includes(token));
  f.store.update((database) => { database.subscriptionsEnabled = true; });
  assert.equal((await f.request("/api/staging/activate-subscription", "POST",
    { planId: "ks3", billing: "monthly" }, first.cookie)).status, 201);
});

test("malformed, forged, cross-site and expired verification requests cannot change accounts", async (context) => {
  const f = await fixture(context), result = await f.signup(), token = tokenIn(signupJobs(f, result.user.id)[0]);
  const original = f.store.read().users;
  for (const body of [null, [], {}, { token: "" }, { token: 123 }, { token: "x".repeat(64) },
    { token: "a".repeat(64) }, { token, userId: "usr_parent" }, { token, email: "other@example.test" }]) {
    assert.equal((await f.request("/api/auth/verify-email", "POST", body)).status, 400);
  }
  assert.equal((await f.request("/api/auth/verify-email", "POST", { token }, "", {
    Origin: "https://attacker.example.test",
  })).status, 403);
  assert.deepEqual(f.store.read().users, original);
  f.advance(24 * 3600000);
  const expired = await f.request("/api/auth/verify-email", "POST", { token }, result.cookie);
  assert.equal(expired.status, 400);
  assert.match((await expired.json()).error, /expired|request|valid/i);
  assert.ok(!f.store.read().users.find((user) => user.id === result.user.id).emailVerifiedAt);
});

test("resend requires the customer's own session and rejects recipient or account overrides", async (context) => {
  const f = await fixture(context), result = await f.signup(), before = f.store.read();
  assert.equal((await f.request("/api/auth/resend-verification", "POST", {})).status, 401);
  assert.equal((await f.request("/api/auth/resend-verification", "POST", {}, f.owner)).status, 403);
  for (const body of [null, [], { email: "other@example.test" }, { to: "other@example.test" }, { userId: "usr_parent" }]) {
    assert.equal((await f.request("/api/auth/resend-verification", "POST", body, result.cookie)).status, 400);
  }
  assert.deepEqual(f.store.read(), before);
});

test("resend replaces old links and enforces persistent 60-second and hourly limits", async (context) => {
  const f = await fixture(context), result = await f.signup();
  let cookie = result.cookie;
  const originalToken = tokenIn(signupJobs(f, result.user.id)[0]);
  const resend = () => f.request("/api/auth/resend-verification", "POST", {}, cookie);
  assert.equal((await resend()).status, 429);
  f.advance(60000);
  assert.equal((await resend()).status, 200);
  const jobs = signupJobs(f, result.user.id), replacement = jobs.at(-1);
  const newToken = tokenIn(replacement);
  assert.notEqual(newToken, originalToken);
  assert.equal(Date.parse(replacement.expiresAt), f.now() + 24 * 3600000);
  assert.ok(!jobs[0].text && !jobs[0].html);
  assert.equal((await f.request("/api/auth/verify-email", "POST", { token: originalToken })).status, 400);
  await f.restart();
  cookie = await f.login("customer", result.input.email, result.input.password);
  assert.equal((await resend()).status, 429);
  for (let i = 0; i < 3; i++) {
    f.advance(60000);
    assert.equal((await resend()).status, 200);
  }
  f.advance(60000);
  assert.equal((await resend()).status, 429);
  f.advance(3600000);
  assert.equal((await resend()).status, 200);
});

test("a verified customer can request resend safely without creating another email", async (context) => {
  const f = await fixture(context), result = await f.signup();
  const token = tokenIn(signupJobs(f, result.user.id)[0]);
  assert.equal((await f.request("/api/auth/verify-email", "POST", { token }, result.cookie)).status, 200);
  const count = signupJobs(f, result.user.id).length;
  const response = await f.request("/api/auth/resend-verification", "POST", {}, result.cookie);
  assert.equal(response.status, 200);
  assert.equal(signupJobs(f, result.user.id).length, count);
});

test("verification survives a restart and public endpoints never expose stored tokens or templates", async (context) => {
  const f = await fixture(context), result = await f.signup();
  const token = tokenIn(signupJobs(f, result.user.id)[0]);
  await f.restart();
  for (const route of ["/api/status", "/api/catalog", "/api/maintenance"]) {
    const response = await f.request(route);
    const body = await response.text();
    assert.ok(!body.includes(token));
    assert.ok(!body.includes(digest(token)));
    assert.ok(!body.includes('"emailTemplate"'));
    assert.ok(!body.includes('"mailOutbox"'));
  }
  const response = await f.request("/api/auth/verify-email", "POST", { token });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).user, null);
  assert.equal(response.headers.get("set-cookie"), null);
  const signedIn = await f.login("customer", result.input.email, result.input.password);
  assert.equal((await (await f.request("/api/status", "GET", undefined, signedIn)).json())
    .user.emailVerificationRequired, false);
});

test("successful fake delivery scrubs the email link after sending while preserving its usable hash", async (context) => {
  const f = await fixture(context, { emailWorker: true });
  const result = await f.signup();
  await eventually(() => f.calls.length === 1 &&
    signupJobs(f, result.user.id)[0]?.status === "sent");
  const message = f.calls[0], token = tokenIn(message);
  assert.equal(message.to, result.input.email);
  const saved = signupJobs(f, result.user.id)[0];
  assert.ok(!saved.text && !saved.html);
  assert.ok(!JSON.stringify(saved).includes(token));
  assert.equal(f.store.read().users.find((user) => user.id === result.user.id)
    .emailVerification.tokenHash, digest(token));
  assert.equal((await f.request("/api/auth/verify-email", "POST", { token })).status, 200);
});

test("an expired queued verification email is discarded before a restarted worker can send it", async (context) => {
  const options = { emailWorker: false };
  const f = await fixture(context, options), result = await f.signup();
  const original = tokenIn(signupJobs(f, result.user.id)[0]);
  f.store.update((database) => {
    database.mailOutbox.find((job) => job.userId === result.user.id).nextAttemptAt =
      new Date(f.now() + 48 * 3600000).toISOString();
  });
  f.advance(24 * 3600000);
  options.emailWorker = true;
  await f.restart();
  await eventually(() => signupJobs(f, result.user.id)[0]?.status !== "pending");
  const job = signupJobs(f, result.user.id)[0];
  assert.ok(!job.text && !job.html);
  assert.ok(!JSON.stringify(job).includes(original));
  assert.equal(f.calls.length, 0);
});

test("expired email links are scrubbed after restart even when SMTP is no longer configured", async (context) => {
  const options = { emailWorker: false };
  const f = await fixture(context, options), result = await f.signup();
  const original = tokenIn(signupJobs(f, result.user.id)[0]);
  f.advance(24 * 3600000);
  f.mailer.configured = false;
  options.emailWorker = true;
  await f.restart();
  await eventually(() => signupJobs(f, result.user.id)[0]?.status === "expired");
  const job = signupJobs(f, result.user.id)[0];
  assert.ok(!job.text && !job.html);
  assert.ok(!JSON.stringify(job).includes(original));
  assert.equal(f.calls.length, 0);
});

test("missing or failed SMTP delivery keeps accounts recoverable and never exposes transport details", async (context) => {
  const missing = await fixture(context, { mailer: { configured: false, async send() { assert.fail("SMTP is disabled."); } } });
  const result = await missing.signup();
  assert.equal(result.user.emailVerificationRequired, true);
  assert.equal(result.verification.delivery, "unavailable");
  assert.equal(signupJobs(missing, result.user.id).length, 0);
  assert.equal((await missing.request("/api/auth/resend-verification", "POST", {}, result.cookie)).status, 503);

  const marker = "PRIVATE_SMTP_CREDENTIAL_AND_PROVIDER_PAYLOAD";
  const failing = await fixture(context, {
    emailWorker: true,
    mailer: { configured: true, async send() { throw new Error(marker); } },
  });
  const pending = await failing.signup();
  await eventually(() => signupJobs(failing, pending.user.id)[0]?.attempts >= 1);
  const job = signupJobs(failing, pending.user.id)[0];
  assert.equal(job.status, "pending");
  assert.ok(job.text);
  assert.ok(!JSON.stringify(failing.store.read()).includes(marker));
  assert.ok(!JSON.stringify(pending).includes(marker));
});

test("only admins may read, edit or preview templates and cross-site requests cannot save them", async (context) => {
  const f = await fixture(context);
  const response = await f.request("/api/admin/email-template", "GET", undefined, f.owner);
  assert.equal(response.status, 200);
  const settings = await response.json();
  assert.ok(settings.template && settings.defaults && settings.delivery);
  assert.equal(settings.delivery.sender, verificationEnv.MAIL_FROM);
  assert.equal(settings.delivery.ready, true);
  for (const cookie of ["", f.customer]) {
    assert.equal((await f.request("/api/admin/email-template", "GET", undefined, cookie)).status, cookie ? 403 : 401);
    assert.equal((await f.request("/api/admin/email-template", "PUT", settings.template, cookie)).status, cookie ? 403 : 401);
    assert.equal((await f.request("/api/admin/email-template/preview", "POST", settings.template, cookie)).status, cookie ? 403 : 401);
  }
  const before = f.store.read();
  assert.equal((await f.request("/api/admin/email-template", "PUT", settings.template, f.owner, {
    Origin: "https://attacker.example.test",
  })).status, 403);
  assert.deepEqual(f.store.read(), before);
});

test("draft preview is escaped, nonfunctional and does not save or send; saved wording affects later signups", async (context) => {
  const f = await fixture(context);
  const initial = await (await f.request("/api/admin/email-template", "GET", undefined, f.owner)).json();
  const draft = { ...initial.template, subject: "Welcome from our updated library",
    message: 'Hi {name},\nA <script>alert("unsafe")</script> & a welcome.',
    buttonLabel: "Confirm my email", footer: "New footer for {name}" };
  const before = f.store.read();
  const preview = await f.request("/api/admin/email-template/preview", "POST", draft, f.owner);
  assert.equal(preview.status, 200);
  const rendered = await preview.json();
  assert.equal(rendered.subject, draft.subject);
  assert.match(rendered.html, /&lt;script&gt;/);
  assert.doesNotMatch(rendered.html, /<script>/);
  assert.doesNotMatch(rendered.html, /[?&]token=[a-f0-9]{64}/);
  assert.match(rendered.text, /preview|sample/i);
  assert.deepEqual(f.store.read(), before);
  assert.equal(f.calls.length, 0);
  assert.equal((await f.request("/api/admin/email-template", "PUT", draft, f.owner)).status, 200);
  await f.restart();
  const saved = await (await f.request("/api/admin/email-template", "GET", undefined, f.owner)).json();
  assert.deepEqual(saved.template, draft);
  const result = await f.signup();
  const message = signupJobs(f, result.user.id)[0];
  assert.equal(message.subject, draft.subject);
  assert.match(message.text, /New footer for New Parent/);
  assert.ok(!message.text.includes("{name}"));
});

test("template validation rejects unknown fields, header injection, unsupported placeholders and invalid support mail", async (context) => {
  const f = await fixture(context);
  const { template } = await (await f.request("/api/admin/email-template", "GET", undefined, f.owner)).json();
  const before = f.store.read();
  for (const body of [null, [], {}, { ...template, from: "attacker@example.test" },
    { ...template, subject: "Subject\r\nBcc: attacker@example.test" },
    { ...template, subject: "s".repeat(161) }, { ...template, message: "" },
    { ...template, message: "{verificationUrl}" }, { ...template, buttonLabel: "b".repeat(61) },
    { ...template, supportEmail: "bad-email" }, { ...template, supportEmail: "Name <good@example.test>" }]) {
    assert.equal((await f.request("/api/admin/email-template", "PUT", body, f.owner)).status, 400);
    assert.equal((await f.request("/api/admin/email-template/preview", "POST", body, f.owner)).status, 400);
  }
  assert.deepEqual(f.store.read(), before);
  assert.equal(f.calls.length, 0);
});

test("admin test emails use the current admin recipient and durable idempotency without activation links", async (context) => {
  const f = await fixture(context);
  const { template } = await (await f.request("/api/admin/email-template", "GET", undefined, f.owner)).json();
  const requestId = crypto.randomUUID(), body = { template, requestId };
  const route = "/api/admin/email-template/test", beforeTemplate = f.store.read().signupEmailTemplate;
  for (const bad of [{ ...body, to: "attacker@example.test" }, { ...body, recipient: "attacker@example.test" },
    { template, requestId: "invalid" }, { template }]) {
    assert.equal((await f.request(route, "POST", bad, f.owner)).status, 400);
  }
  assert.equal((await f.request(route, "POST", body)).status, 401);
  assert.equal((await f.request(route, "POST", body, f.customer)).status, 403);
  const response = await f.request(route, "POST", body, f.owner);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.status, "sent");
  assert.equal(result.recipient, process.env.STAGING_ADMIN_EMAIL);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].to, process.env.STAGING_ADMIN_EMAIL);
  assert.doesNotMatch(`${f.calls[0].text}\n${f.calls[0].html}`, /[?&]token=[a-f0-9]{64}/);
  assert.match(f.calls[0].text, /preview|sample|test/i);
  assert.deepEqual(f.store.read().signupEmailTemplate, beforeTemplate);
  assert.equal((await f.request(route, "POST", body, f.owner)).status, 200);
  assert.equal(f.calls.length, 1);
  assert.equal((await f.request(route, "POST", {
    ...body, template: { ...template, buttonLabel: "Different preview button" },
  }, f.owner)).status, 409);
  assert.equal(f.calls.length, 1);
  await f.restart();
  assert.equal((await f.request(route, "POST", body, f.owner)).status, 200);
  assert.equal(f.calls.length, 1);
});

test("test email failures are safe and cannot repeatedly resend an ambiguous request", async (context) => {
  const secret = "PRIVATE_SMTP_TRANSPORT_SECRET";
  let sends = 0;
  const f = await fixture(context, {
    mailer: { configured: true, async send() { sends++; throw new Error(secret); } },
  });
  const { template } = await (await f.request("/api/admin/email-template", "GET", undefined, f.owner)).json();
  const body = { template, requestId: crypto.randomUUID() }, route = "/api/admin/email-template/test";
  const first = await f.request(route, "POST", body, f.owner);
  assert.equal(first.status, 200);
  assert.equal((await first.json()).status, "unconfirmed");
  assert.equal(sends, 1);
  await f.restart();
  const second = await f.request(route, "POST", body, f.owner);
  assert.equal(second.status, 200);
  const result = await second.json();
  assert.equal(result.status, "unconfirmed");
  assert.equal(sends, 1);
  assert.ok(!JSON.stringify(result).includes(secret));
  assert.ok(!JSON.stringify(f.store.read()).includes(secret));
});

test("verification test requests saved before the Google template update remain idempotent", async (context) => {
  const f = await fixture(context);
  const { template } = await (await f.request("/api/admin/email-template", "GET", undefined, f.owner)).json();
  const legacy = { ...template };
  for (const key of ["googleSubject", "googleMessage", "googleButtonLabel"]) delete legacy[key];
  const requestId = crypto.randomUUID();
  f.store.update((database) => {
    const admin = database.users.find((user) => user.role === "admin");
    database.signupEmailTests.push({
      id: requestId, adminId: admin.id, recipient: admin.email, fingerprint: digest(JSON.stringify(legacy)),
      status: "sent", createdAt: new Date(f.now()).toISOString(),
    });
  });
  const route = "/api/admin/email-template/test";
  const response = await f.request(route, "POST", { template: legacy, requestId }, f.owner);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, "sent");
  assert.equal(f.calls.length, 0);
  assert.equal((await f.request(route, "POST", { template, requestId, mode: "google-welcome" }, f.owner)).status, 409);
  assert.equal(f.calls.length, 0);
});

test("admin test sending refuses missing mail settings or invalid public origins without contacting SMTP", async (context) => {
  for (const options of [
    { mailer: { configured: false, async send() { assert.fail("SMTP is disabled."); } } },
    { verificationEnv: { ...verificationEnv, PUBLIC_BASE_URL: "https://good.example.test/#/wrong" } },
    { verificationEnv: { ...verificationEnv, PUBLIC_BASE_URL: "http://external.example.test" } },
  ]) {
    const f = await fixture(context, options);
    const { template, delivery } = await (await f.request("/api/admin/email-template", "GET", undefined, f.owner)).json();
    assert.equal(delivery.ready, false);
    const response = await f.request("/api/admin/email-template/test", "POST",
      { template, requestId: crypto.randomUUID() }, f.owner);
    assert.equal(response.status, 503);
    assert.equal(f.calls.length, 0);
  }
});

test("new Gmail and Workspace Google customers get one welcome without another verification step", async (context) => {
  const f = await googleFixture(context);
  for (const overrides of [
    {},
    { sub: "workspace_fixture", email: "parent@school.example.test", hd: "school.example.test" },
  ]) {
    const response = await f.googleSignIn(overrides);
    assert.equal(response.status, 201);
    const result = await response.json();
    assert.equal(result.user.emailVerified, true);
    assert.equal(result.user.emailVerificationRequired, false);
    assert.equal(signupJobs(f, result.user.id).length, 0);
    const jobs = welcomeJobs(f, result.user.id);
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].to, overrides.email || "verified-parent@gmail.com");
    assert.equal(jobs[0].status, "pending");
    assert.equal(jobs[0].subject, "Welcome to IGCSE Library");
    assert.match(jobs[0].text, /Hi Google Parent,/);
    assert.match(jobs[0].text, /already verified/);
    assert.match(jobs[0].text, /https:\/\/library\.example\.test\/#\/library/);
    assert.doesNotMatch(`${jobs[0].text}\n${jobs[0].html}`, /verify-email|[?&]token=|expires in 24 hours|Verify my email/);
    const account = f.store.read().users.find((item) => item.id === result.user.id);
    assert.equal(account.emailVerification, undefined);
    assert.ok(!JSON.stringify(result).includes("mailOutbox"));
  }
  assert.equal(f.calls.length, 0, "This fixture leaves delivery to the worker.");
});

test("Google welcome is delivered by the worker once and not recreated by returning sign-ins or restarts", async (context) => {
  const f = await googleFixture(context, { emailWorker: true });
  let response = await f.googleSignIn();
  const first = await response.json();
  await eventually(() => welcomeJobs(f, first.user.id)[0]?.status === "sent");
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].kind, "google-welcome");
  assert.equal(f.calls[0].to, first.user.email);
  assert.equal(f.calls[0].inlineLogo, true);
  assert.match(f.calls[0].html, /href="https:\/\/library\.example\.test\/#\/library"/);
  assert.equal(welcomeJobs(f, first.user.id)[0].text, undefined);
  assert.equal(welcomeJobs(f, first.user.id)[0].html, undefined);
  await f.restart();
  response = await f.googleSignIn();
  assert.equal(response.status, 200);
  assert.equal((await response.json()).created, false);
  assert.equal(welcomeJobs(f, first.user.id).length, 1);
  assert.equal(f.calls.length, 1);
  // A Google account made before this update is not backfilled on login.
  f.store.update((database) => { database.mailOutbox = []; });
  response = await f.googleSignIn();
  assert.equal(response.status, 200);
  assert.equal(welcomeJobs(f, first.user.id).length, 0);
  assert.equal(f.calls.length, 1);
});

test("Google welcome waits safely for SMTP to recover and failure details stay private", async (context) => {
  const marker = "PRIVATE_GOOGLE_SMTP_FAILURE";
  const calls = [];
  const mailer = {
    configured: false,
    async send(message) {
      if (!calls.length) { calls.push("failed"); throw new Error(marker); }
      calls.push(message.to);
      return "accepted-after-recovery";
    },
  };
  const f = await googleFixture(context, { mailer, emailWorker: true });
  const response = await f.googleSignIn(), result = await response.json();
  assert.equal(response.status, 201);
  assert.equal(result.user.emailVerified, true);
  assert.equal(welcomeJobs(f, result.user.id)[0].status, "pending");
  assert.equal(calls.length, 0);
  mailer.configured = true;
  await f.restart();
  await eventually(() => welcomeJobs(f, result.user.id)[0]?.attempts === 1);
  assert.equal(welcomeJobs(f, result.user.id)[0].status, "pending");
  assert.ok(!JSON.stringify(f.store.read()).includes(marker));
  f.advance(120001);
  await f.restart();
  await eventually(() => welcomeJobs(f, result.user.id)[0]?.status === "sent");
  assert.deepEqual(calls, ["failed", result.user.email]);
});

test("queued Google welcomes are cancelled if the saved recipient changes or account is removed", async (context) => {
  for (const remove of [false, true]) {
    const f = await googleFixture(context);
    const result = await (await f.googleSignIn()).json();
    f.store.update((database) => {
      if (remove) database.users = database.users.filter((user) => user.id !== result.user.id);
      else database.users.find((user) => user.id === result.user.id).email = "new-mailbox@example.test";
    });
    const { createOutboxWorker } = require("../email-service");
    await createOutboxWorker(f.store, f.mailer, { now: f.now }).flush();
    const job = welcomeJobs(f, result.user.id)[0];
    assert.equal(job.status, "cancelled");
    assert.equal(job.text, undefined);
    assert.equal(job.html, undefined);
    assert.equal(f.calls.length, 0);
  }
});

test("Google signup still succeeds when the public origin is missing, without sending an invalid link", async (context) => {
  const f = await googleFixture(context, { verificationEnv: { MAIL_FROM: verificationEnv.MAIL_FROM } });
  const response = await f.googleSignIn();
  assert.equal(response.status, 201);
  const result = await response.json();
  assert.equal(result.user.emailVerified, true);
  assert.equal(welcomeJobs(f, result.user.id).length, 0);
  assert.equal(f.calls.length, 0);
});

test("Google welcome template editing, preview and test use the new fields without saving drafts or switching recipients", async (context) => {
  const f = await googleFixture(context);
  const { template } = await (await f.request("/api/admin/email-template", "GET", undefined, f.owner)).json();
  const draft = {
    ...template, googleSubject: "Your learning library is ready",
    googleMessage: "Welcome {name},\nRead <script>this</script> first.", googleButtonLabel: "My materials",
  };
  const before = f.store.read();
  for (const cookie of ["", f.customer]) {
    assert.equal((await f.request("/api/admin/email-template/preview?mode=google-welcome", "POST", draft, cookie))
      .status, cookie ? 403 : 401);
  }
  const preview = await f.request("/api/admin/email-template/preview?mode=google-welcome", "POST", draft, f.owner);
  assert.equal(preview.status, 200);
  const rendered = await preview.json();
  assert.equal(rendered.subject, draft.googleSubject);
  assert.match(rendered.html, /&lt;script&gt;this&lt;\/script&gt;/);
  assert.doesNotMatch(rendered.html, /<script>|[?&]token=/);
  assert.match(rendered.text, /SAMPLE/);
  assert.deepEqual(f.store.read(), before);
  const testBody = { template: draft, requestId: crypto.randomUUID(), mode: "google-welcome" };
  const route = "/api/admin/email-template/test";
  assert.equal((await f.request(route, "POST", testBody, f.owner)).status, 200);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].to, process.env.STAGING_ADMIN_EMAIL);
  assert.equal(f.calls[0].subject, `[Test] ${draft.googleSubject}`);
  assert.equal((await f.request(route, "POST", testBody, f.owner)).status, 200);
  assert.equal(f.calls.length, 1);
  assert.equal((await f.request(route, "POST", { ...testBody, mode: "verification" }, f.owner)).status, 409);
  assert.equal((await f.request("/api/admin/email-template/preview?mode=other", "POST", draft, f.owner)).status, 400);
  assert.equal((await f.request(route, "POST", { ...testBody, requestId: crypto.randomUUID(), mode: "other" }, f.owner))
    .status, 400);
  assert.equal((await f.request("/api/admin/email-template", "PUT", draft, f.owner)).status, 200);
  await f.restart();
  const result = await (await f.googleSignIn()).json();
  assert.equal(welcomeJobs(f, result.user.id)[0].subject, draft.googleSubject);
  assert.match(welcomeJobs(f, result.user.id)[0].text, /Welcome Google Parent,/);
  assert.match(welcomeJobs(f, result.user.id)[0].text, /My materials/);
});

test("returning Google customers cannot verify a different stored mailbox by changing their Google email", async (context) => {
  const f = await googleFixture(context);
  let response = await f.googleSignIn({ email: "third-party@example.test" });
  assert.equal(response.status, 201);
  const original = await response.json();
  assert.equal(original.user.emailVerificationRequired, true);
  assert.equal(original.user.emailVerified, false);
  assert.equal(signupJobs(f, original.user.id).length, 1);
  assert.equal(welcomeJobs(f, original.user.id).length, 0);
  const token = tokenIn(signupJobs(f, original.user.id)[0]);
  response = await f.googleSignIn({ email: "changed-parent@gmail.com" });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.user.id, original.user.id);
  assert.equal(result.user.email, "third-party@example.test");
  assert.equal(result.user.emailVerified, false);
  assert.equal(result.user.emailVerificationRequired, true);
  assert.equal(f.store.read().users.find((user) => user.id === original.user.id)
    .emailVerification.tokenHash, digest(token));
});

test("linking Google confirms a pending password account only when Google owns that same mailbox", async (context) => {
  for (const email of ["new-parent@gmail.com", "new-parent@example.test"]) {
    const f = await googleFixture(context), original = await f.signup(email);
    const job = signupJobs(f, original.user.id)[0], token = tokenIn(job);
    const response = await f.googleSignIn({ email }, original.cookie, "link");
    assert.equal(response.status, 200);
    const result = await response.json(), authoritative = email.endsWith("@gmail.com");
    assert.equal(result.user.id, original.user.id);
    assert.equal(result.user.emailVerified, authoritative);
    assert.equal(result.user.emailVerificationRequired, !authoritative);
    assert.equal(result.linked, true);
    assert.equal(welcomeJobs(f, original.user.id).length, 0);
    if (authoritative) {
      const cancelled = signupJobs(f, original.user.id)[0];
      assert.equal(cancelled.status, "cancelled");
      assert.ok(!cancelled.text && !cancelled.html);
      assert.equal((await f.request("/api/auth/verify-email", "POST", { token })).status, 400);
    } else {
      assert.equal(signupJobs(f, original.user.id)[0].status, "pending");
      assert.equal((await f.request("/api/auth/verify-email", "POST", { token })).status, 200);
    }
  }
});
