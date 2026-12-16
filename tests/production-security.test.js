require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createAppServer, createProductionDatabase, normaliseDatabase } = require("../server");

// Only disposable records and injected providers are used. No private .env,
// deployed database, uploaded file, email or external identity service is used.
const credentials = {
  ADMIN_EMAIL: "owner@production-security.example.test",
  ADMIN_PASSWORD: "DisposableSecurityOwner!2026",
};
const publicOrigin = "https://library.example.test";
const integrationSettings = {
  STRIPE_SECRET_KEY: "sk_test_securityfixture",
  STRIPE_PUBLISHABLE_KEY: "pk_test_securityfixture",
  STRIPE_WEBHOOK_SECRET: "whsec_securityfixture",
  GOOGLE_CLIENT_ID: "123456789-securityfixture.apps.googleusercontent.com",
};
const cookieOf = (response) => response.headers.getSetCookie()
  .map((value) => value.split(";")[0]).filter((value) => !value.endsWith("=")).join("; ");
const assertSecure = (response, name) => {
  const cookie = response.headers.getSetCookie().find((value) => value.startsWith(`${name}=`));
  assert.ok(cookie, `Expected ${name} cookie`);
  assert.match(cookie, /;\s*HttpOnly(?:;|$)/i);
  assert.match(cookie, /;\s*SameSite=Lax(?:;|$)/i);
  assert.match(cookie, /;\s*Secure(?:;|$)/i);
  return cookie;
};

async function fixture(context, options = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "igcse-production-security-"));
  const storagePath = path.join(directory, "uploads", "materials");
  await fs.mkdir(storagePath, { recursive: true, mode: 0o700 });
  const env = {
    ...credentials, NODE_ENV: "production", PUBLIC_BASE_URL: publicOrigin,
    COOKIE_SECURE: "false", STAGING_ALLOW_TEST_ACTIVATION: "true",
    ...options.env,
  };
  let saved = createProductionDatabase(env);
  normaliseDatabase(saved);
  if (options.customer) {
    saved.users.push({
      ...saved.users[0], id: "usr_production_security_customer",
      name: "Disposable Customer", role: "customer",
      email: "customer@production-security.example.test",
      emailVerifiedAt: new Date().toISOString(), emailVerificationRequired: true,
    });
    saved.subscriptionsEnabled = true;
  }
  let pending = Promise.resolve(), readError, updateError;
  const store = {
    storagePath,
    async read() {
      await pending;
      if (readError) throw readError;
      return structuredClone(saved);
    },
    update(change) {
      const operation = pending.then(() => {
        if (updateError) throw updateError;
        const next = structuredClone(saved);
        const result = change(next);
        assert.ok(!result || typeof result.then !== "function", "Store changes must be synchronous");
        saved = next;
        return structuredClone(result);
      });
      pending = operation.then(() => {}, () => {});
      return operation;
    },
  };
  const appOptions = {
    env, store, accountWorker: false, emailWorker: false,
    ...(!options.nativeMailer ? {
      mailer: { configured: false, async send() { assert.fail("Production security tests never send email"); } },
    } : {}),
    ...options.appOptions,
  };
  let server;
  context.after(async () => {
    server?.stopWorkers?.();
    if (server?.listening) {
      const closed = new Promise((resolve, reject) =>
        server.close((error) => error ? reject(error) : resolve()));
      server.closeIdleConnections();
      await closed;
    }
    await server?.dispose?.();
    await fs.rm(directory, { recursive: true, force: true });
  });
  server = createAppServer(appOptions);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (route, {
    method = "GET", body, raw, cookie = "", headers = {},
  } = {}) => fetch(base + route, {
    method,
    headers: {
      ...(body !== undefined || raw !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(method !== "GET" && method !== "HEAD" ? { Origin: publicOrigin } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    ...(raw !== undefined ? { body: raw } : body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const login = (extra = {}) => request("/api/auth/login", {
    method: "POST", body: { email: credentials.ADMIN_EMAIL, password: credentials.ADMIN_PASSWORD },
    ...extra,
  });
  return {
    env, store, server, request, login,
    failReads(error) { readError = error; },
    failUpdates(error) { updateError = error; },
  };
}

test("production requires supplied storage before creating any local staging records", async (context) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "igcse-no-production-fallback-"));
  let unexpectedServer;
  context.after(async () => {
    await unexpectedServer?.dispose?.();
    await fs.rm(directory, { recursive: true, force: true });
  });
  const dbPath = path.join(directory, "staging-db.json");
  assert.throws(() => {
    unexpectedServer = createAppServer({
      env: { NODE_ENV: "production", PUBLIC_BASE_URL: publicOrigin },
      dbPath, storagePath: path.join(directory, "materials"),
      accountWorker: false, emailWorker: false,
    });
  }, (error) => error.code === "STORAGE_CONFIGURATION" && /stor(?:e|age)/i.test(error.message));
  assert.equal(await fs.stat(dbPath).catch(() => null), null);
  assert.deepEqual(await fs.readdir(directory), []);
});

test("production rejects configured website addresses that are not a plain HTTPS origin", () => {
  const store = {
    storagePath: path.join(os.tmpdir(), "unused-production-security-materials"),
    read() { assert.fail("Invalid website settings must fail before reading storage"); },
    update() { assert.fail("Invalid website settings must fail before changing storage"); },
  };
  for (const address of [
    "invalid", "http://library.example.test", `${publicOrigin}/nested`,
    `${publicOrigin}/?query=value`, `${publicOrigin}/#fragment`,
    "https://user:password@library.example.test",
  ]) {
    assert.throws(() => createAppServer({
      env: { NODE_ENV: "production", PUBLIC_BASE_URL: address },
      store, accountWorker: false, emailWorker: false,
    }), (error) => error.code === "ENV_CONFIGURATION" && /PUBLIC_BASE_URL/.test(error.message), address);
  }
});

test("production uses its supplied settings for integration status and email configuration", async (context) => {
  // Mail transport is lazy; these read-only requests never send a message.
  const f = await fixture(context, {
    nativeMailer: true,
    env: {
      ...integrationSettings, SMTP_HOST: "smtp.example.test", SMTP_PORT: "465",
      SMTP_USER: "mailer@example.test", SMTP_PASSWORD: "DisposableSmtpFixtureOnly",
      MAIL_FROM: "mailer@example.test",
    },
  });
  const status = await (await f.request("/api/status")).json();
  assert.equal(status.mode, "production");
  assert.equal(status.allowStagingActivation, false);
  assert.equal(status.stripeConfigured, true);
  assert.equal(status.stripeMode, "test");
  assert.deepEqual(status.google, { enabled: true, clientId: integrationSettings.GOOGLE_CLIENT_ID });
  const login = await f.login();
  assert.equal(login.status, 200);
  const response = await f.request("/api/admin/email-template", { cookie: cookieOf(login) });
  assert.equal(response.status, 200);
  const { delivery } = await response.json();
  assert.equal(delivery.configured, true);
  assert.equal(delivery.baseUrlReady, true);
  assert.equal(delivery.ready, true);
  assert.equal(delivery.sender, "mailer@example.test");
  assert.deepEqual((await f.store.read()).mailOutbox, []);
});

test("production session, Google challenge and logout cookies remain Secure when COOKIE_SECURE is false", async (context) => {
  const f = await fixture(context, { env: { GOOGLE_CLIENT_ID: integrationSettings.GOOGLE_CLIENT_ID } });
  const login = await f.login();
  assert.equal(login.status, 200);
  assertSecure(login, "igcse_session");
  const challenge = await f.request("/api/auth/google/challenge", {
    method: "POST", body: { intent: "signin" }, headers: { Host: "upstream.internal" },
  });
  assert.equal(challenge.status, 200);
  assertSecure(challenge, "igcse_google");
  const logout = await f.request("/api/auth/logout", {
    method: "POST", body: {}, cookie: cookieOf(login),
  });
  assert.equal(logout.status, 200);
  assert.match(assertSecure(logout, "igcse_session"), /;\s*Max-Age=0(?:;|$)/i);
  assert.deepEqual((await f.store.read()).sessions || [], []);
});

test("production trusts the configured HTTPS origin despite proxy Host and rejects spoofed or HTTP origins", async (context) => {
  const f = await fixture(context);
  for (const headers of [
    { Origin: "http://library.example.test", Host: "library.example.test" },
    { Origin: "https://other.example.test", Host: "other.example.test" },
    { Origin: "https://upstream.internal", Host: "upstream.internal" },
    { Origin: "not-an-origin", Host: "upstream.internal" },
  ]) {
    const response = await f.login({ headers });
    assert.equal(response.status, 403, JSON.stringify(headers));
    assert.equal(response.headers.get("set-cookie"), null);
  }
  assert.deepEqual((await f.store.read()).sessions || [], []);
  const response = await f.login({ headers: { Origin: publicOrigin, Host: "upstream.internal" } });
  assert.equal(response.status, 200);
  assertSecure(response, "igcse_session");
});

test("password sign-in requires bounded JSON credentials and rejects unlisted fields", async (context) => {
  const f = await fixture(context);
  const valid = { email: credentials.ADMIN_EMAIL, password: credentials.ADMIN_PASSWORD };
  const wrongType = await f.login({ headers: { "Content-Type": "text/plain" } });
  assert.equal(wrongType.status, 415);
  for (const body of [
    null, [], {}, { ...valid, extra: true }, { ...valid, email: "invalid" },
    { ...valid, email: null }, { ...valid, password: "" },
    { ...valid, password: "x".repeat(129) }, { ...valid, password: 123 },
  ]) {
    const response = await f.login({ body });
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.equal(response.headers.get("set-cookie"), null);
  }
  const malformed = await f.login({ raw: "{" });
  assert.equal(malformed.status, 400);
  const oversized = await f.login({
    raw: JSON.stringify({ email: credentials.ADMIN_EMAIL, password: "x".repeat(5000) }),
  }).catch((error) => {
    // Closing an oversized request is also an acceptable refusal to parse it.
    assert.equal(error.name, "TypeError");
    return null;
  });
  if (oversized) assert.equal(oversized.status, 413);
  assert.deepEqual((await f.store.read()).sessions || [], []);
  assert.equal((await f.login()).status, 200);
});

test("password sign-in limits each normalized email and resets after fifteen minutes", async (context) => {
  let time = Date.now();
  const f = await fixture(context, { appOptions: { verificationNow: () => time } });
  for (let index = 0; index < 30; index++) {
    const response = await f.login({
      body: {
        email: index % 2 ? "MISSING-IDENTITY@EXAMPLE.TEST" : "missing-identity@example.test",
        password: "wrong-password",
      },
    });
    assert.equal(response.status, 401, `Attempt ${index + 1}`);
    await response.arrayBuffer();
  }
  const limited = await f.login({
    body: { email: "Missing-Identity@Example.Test", password: "wrong-password" },
  });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("set-cookie"), null);
  assert.deepEqual((await f.store.read()).sessions || [], []);
  assert.equal((await f.login()).status, 200, "One limited email must not block other accounts");
  time += 15 * 60 * 1000 + 1;
  assert.equal((await f.login({
    body: { email: "missing-identity@example.test", password: "wrong-password" },
  })).status, 401);
});

test("a shared proxy permits forty independent sign-in identities on the same socket address", async (context) => {
  const f = await fixture(context);
  for (let index = 0; index < 40; index++) {
    const response = await f.login({
      body: { email: `shared-proxy-${index}@example.test`, password: "wrong-password" },
    });
    assert.equal(response.status, 401, `Independent identity ${index + 1}`);
    await response.arrayBuffer();
  }
  assert.equal((await f.login()).status, 200);
});

test("the socket guard limits one thousand attempts regardless of forwarded IP and expires after fifteen minutes", async (context) => {
  let time = Date.now();
  const f = await fixture(context, { appOptions: { verificationNow: () => time } });
  for (let index = 0; index < 1000; index++) {
    const response = await f.login({
      body: { email: `network-guard-${index}@example.test`, password: "wrong-password" },
      headers: { "X-Forwarded-For": `198.51.100.${index % 254 + 1}` },
    });
    assert.equal(response.status, 401, `Network attempt ${index + 1}`);
    await response.arrayBuffer();
  }
  const limited = await f.login({ headers: { "X-Forwarded-For": "203.0.113.250" } });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("set-cookie"), null);
  assert.deepEqual((await f.store.read()).sessions || [], []);
  time += 15 * 60 * 1000 + 1;
  assert.equal((await f.login()).status, 200);
});

test("production cannot activate a no-payment subscription even when the staging flag is true", async (context) => {
  const f = await fixture(context, { customer: true });
  const login = await f.login({
    body: { email: "customer@production-security.example.test", password: credentials.ADMIN_PASSWORD },
  });
  assert.equal(login.status, 200);
  const status = await (await f.request("/api/status", { cookie: cookieOf(login) })).json();
  assert.equal(status.mode, "production");
  assert.equal(status.allowStagingActivation, false);
  const response = await f.request("/api/staging/activate-subscription", {
    method: "POST", cookie: cookieOf(login), body: { planId: "complete", billing: "monthly" },
  });
  assert.equal(response.status, 403);
  assert.deepEqual((await f.store.read()).subscriptions, []);
});

test("production server failures conceal private messages including errors handled inside signup", async (context) => {
  const f = await fixture(context);
  const privateMessage = "PRIVATE_FIXTURE_ERROR customer@example.test password=fixture-provider-secret";
  for (const statusCode of [undefined, 503]) {
    const error = new Error(privateMessage);
    if (statusCode) error.statusCode = statusCode;
    f.failReads(error);
    const response = await f.request("/api/status");
    assert.equal(response.status, statusCode || 500);
    const result = await response.json();
    assert.equal(typeof result.error, "string");
    assert.ok(result.error.length > 0);
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE_FIXTURE_ERROR|customer@example\.test|fixture-provider-secret/);
  }
  f.failReads();
  f.failUpdates(Object.assign(new Error(privateMessage), { statusCode: 503 }));
  const signup = await f.request("/api/auth/signup", {
    method: "POST", body: {
      name: "Disposable Customer", email: "signup@example.test", password: "DisposableSignupOnly!2026",
    },
  });
  assert.equal(signup.status, 503);
  assert.doesNotMatch(await signup.text(), /PRIVATE_FIXTURE_ERROR|customer@example\.test|fixture-provider-secret/);
  f.failUpdates();
  assert.equal((await f.store.read()).users.length, 1);
});

test("production retains safe payment guidance while concealing the provider failure", async (context) => {
  let checkoutCalls = 0;
  const f = await fixture(context, {
    customer: true, env: integrationSettings,
    appOptions: { stripeClient: {
      checkout: { sessions: { async create() {
        checkoutCalls++;
        throw new Error("PRIVATE_STRIPE_FIXTURE provider-secret customer@example.test");
      } } },
    } },
  });
  const login = await f.login({
    body: { email: "customer@production-security.example.test", password: credentials.ADMIN_PASSWORD },
  });
  assert.equal(login.status, 200);
  const response = await f.request("/api/payments/create-checkout-session", {
    method: "POST", cookie: cookieOf(login), body: { planId: "complete", billing: "monthly" },
  });
  assert.equal(response.status, 502);
  const result = await response.json();
  assert.match(result.error, /Stripe/i);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_STRIPE_FIXTURE|provider-secret|customer@example\.test/);
  assert.equal(checkoutCalls, 1);
  assert.deepEqual((await f.store.read()).subscriptions, []);
});
