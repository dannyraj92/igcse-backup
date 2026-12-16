require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { OAuth2Client } = require("google-auth-library");
const { createGoogleAuth } = require("../google-auth");
const { createAppServer, createStore, createProductionDatabase } = require("../server");

const clientId = "123456789-testfixture.apps.googleusercontent.com";
const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const verifier = () => {
  const client = new OAuth2Client({ clientId });
  // Test-only public certificate source; the real SDK still verifies the signed JWT.
  client.getFederatedSignonCertsAsync = async () => ({
    certs: { fixture: publicKey.export({ type: "spki", format: "pem" }) },
  });
  return client;
};
const token = (nonce, overrides = {}, signingKey = privateKey) => {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    aud: clientId, iss: "https://accounts.google.com", iat: now, exp: now + 3600,
    nonce, sub: "google_fixture_customer", name: "Google Parent",
    email: "google-parent@gmail.com", email_verified: true, ...overrides,
  };
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const input = `${encode({ alg: "RS256", kid: "fixture" })}.${encode(payload)}`;
  return `${input}.${crypto.sign("RSA-SHA256", Buffer.from(input), signingKey).toString("base64url")}`;
};

async function setup(context, options = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-google-test-"));
  const dbPath = path.join(directory, "database.json");
  const storagePath = path.join(directory, "materials");
  const store = options.store || createStore(dbPath, storagePath);
  const server = createAppServer({
    dbPath, storagePath, store, googleEnv: { GOOGLE_CLIENT_ID: clientId },
    googleClient: verifier(), ...options,
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (endpoint, body, cookie = "", headers = {}) => fetch(`${base}${endpoint}`, {
    ...(body === undefined ? {} : { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }),
    headers: { "Content-Type": "application/json", Origin: base, ...(cookie ? { Cookie: cookie } : {}), ...headers },
  });
  return { base, request, store, server };
}

function cookies(response) {
  return response.headers.getSetCookie().map((value) => value.split(";")[0])
    .filter((value) => !value.endsWith("=")).join("; ");
}
async function challenge(request, cookie = "", intent = "signin", currentPassword) {
  const response = await request("/api/auth/google/challenge", {
    intent, ...(currentPassword === undefined ? {} : { currentPassword }),
  }, cookie);
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
  return { body: await response.json(), cookie: [cookie, cookies(response)].filter(Boolean).join("; ") };
}
async function passwordLogin(request, email = "customer@fixture.example.test", password = "TestOnlyCustomer!2026") {
  const response = await request("/api/auth/login", { email, password });
  assert.equal(response.status, 200);
  return cookies(response);
}

test("Google SDK verifies RSA signatures, issuer, audience, expiry, nonce and verified email without leaking tokens", async () => {
  const google = createGoogleAuth({ GOOGLE_CLIENT_ID: clientId }, verifier());
  const nonce = "a".repeat(64);
  assert.deepEqual(await google.verify(token(nonce), nonce), {
    subject: "google_fixture_customer", email: "google-parent@gmail.com", name: "Google Parent",
    emailAuthoritative: true,
  });
  assert.equal((await google.verify(token(nonce, { email: "parent@example.test" }), nonce)).emailAuthoritative, false);
  assert.equal((await google.verify(token(nonce, { email: "teacher@school.example.test", hd: "school.example.test" }), nonce))
    .emailAuthoritative, true);
  assert.equal((await google.verify(token(nonce, { email: "parent@example.test", hd: "" }), nonce)).emailAuthoritative, false);
  const otherKey = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
  const invalid = [
    token(nonce, {}, otherKey), token(nonce, { aud: "other-client" }), token(nonce, { iss: "https://attacker.test" }),
    token(nonce, { exp: Math.floor(Date.now() / 1000) - 1 }), token("b".repeat(64)),
    token("é".repeat(64)), token(nonce, { email_verified: false }), token(nonce, { email_verified: "true" }),
    token(nonce, { email: "not-an-email" }), token(nonce, { sub: {} }),
    token(nonce, { iat: Math.floor(Date.now() / 1000) + 500 }), "not-a-token",
  ];
  for (const credential of invalid) {
    await assert.rejects(google.verify(credential, nonce), (error) =>
      error.statusCode === 401 && !error.message.includes(credential));
  }
  assert.equal((await google.verify(token(nonce, { name: "\n123\n", email: "Name@Example.test" }), nonce)).name, "Library customer");
  const disabled = createGoogleAuth({ GOOGLE_CLIENT_ID: "invalid" }, verifier());
  assert.deepEqual(disabled.settings, { configured: false, clientId: "" });
  await assert.rejects(disabled.verify(token(nonce), nonce), { statusCode: 503 });
});

test("Google registration creates only a customer account, uses private session cookies and keeps tokens out of storage", async (context) => {
  const { request, store } = await setup(context);
  const before = store.read();
  const start = await challenge(request);
  const credential = token(start.body.nonce);
  const response = await request("/api/auth/google/credential", { credential }, start.cookie);
  assert.equal(response.status, 201);
  const result = await response.json();
  assert.equal(result.created, true);
  assert.equal(result.user.role, "customer");
  assert.equal(result.user.hasPassword, false);
  assert.equal(result.user.googleLinked, true);
  assert.equal(result.user.googleSubject, undefined);
  assert.equal(result.subscription, null);
  const account = store.read().users.find((item) => item.id === result.user.id);
  assert.equal(account.googleSubject, "google_fixture_customer");
  assert.equal(account.salt, undefined);
  assert.equal(account.hash, undefined);
  assert.ok(!JSON.stringify(store.read()).includes(credential));
  for (const key of ["subscriptions", "invoices", "resources", "plans"]) {
    assert.deepEqual(store.read()[key], before[key]);
  }
  assert.match(response.headers.getSetCookie().find((value) => value.startsWith("igcse_session=")), /HttpOnly.*SameSite=Lax/);
  assert.match(response.headers.getSetCookie().find((value) => value.startsWith("igcse_google=")), /Max-Age=0/);
  const signedIn = cookies(response);
  assert.equal((await (await request("/api/status", undefined, signedIn)).json()).user.id, account.id);
  const change = await request("/api/auth/change-password", {
    currentPassword: "not-a-real-password", newPassword: "NewTestPassword!2026", confirmPassword: "NewTestPassword!2026",
  }, signedIn);
  assert.equal(change.status, 400);
  assert.match((await change.json()).error, /no website password/);
  await request("/api/auth/logout", {}, signedIn);
  const repeat = await challenge(request);
  const login = await request("/api/auth/google/credential", {
    credential: token(repeat.body.nonce, { email: "changed-email@gmail.com" }),
  }, repeat.cookie);
  assert.equal(login.status, 200);
  assert.equal((await login.json()).user.id, account.id);
  assert.equal(store.read().users.length, before.users.length + 1);
  assert.equal(store.read().users.find((item) => item.id === account.id).email, account.email);
});

test("matching email never merges accounts; password-confirmed linking preserves subscriptions, invoices and profiles", async (context) => {
  const { request, store } = await setup(context);
  store.update((database) => {
    const parent = database.users.find((item) => item.id === "usr_parent");
    Object.assign(parent, { address: "Private billing address", mobileNumber: "+60123456789", dateOfBirth: "1980-01-01", stripeCustomerId: "cus_fixture" });
    database.subscriptions.push({
      id: "sub_fixture", userId: parent.id, planId: "ks3", billing: "monthly", provider: "admin",
      status: "active", currentPeriodEnd: new Date(Date.now() + 86400000).toISOString(),
    });
    database.invoices.push({
      id: "in_fixture", userId: parent.id, status: "paid", number: "TEST-1",
      paidAt: new Date().toISOString(), amountPaid: 10000, currency: "myr", planName: "KS3 Library",
    });
    database.users.push({ ...parent, id: "usr_other_parent", email: "other-parent@example.test", stripeCustomerId: "cus_other" });
    database.invoices.push({
      id: "in_other", userId: "usr_other_parent", status: "paid", number: "TEST-2",
      paidAt: new Date().toISOString(), amountPaid: 13000, currency: "myr", planName: "KS4 IGCSE",
    });
  });
  const before = store.read();
  const original = before.users.find((item) => item.id === "usr_parent");
  let start = await challenge(request);
  let response = await request("/api/auth/google/credential", {
    credential: token(start.body.nonce, { email: original.email }),
  }, start.cookie);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "GOOGLE_LINK_REQUIRED");
  assert.deepEqual(store.read(), before);
  const session = await passwordLogin(request);
  start = await challenge(request, session, "link", "TestOnlyCustomer!2026");
  response = await request("/api/auth/google/credential", {
    credential: token(start.body.nonce, { email: original.email }),
  }, start.cookie);
  assert.equal(response.status, 200);
  const linked = await response.json();
  assert.equal(linked.linked, true);
  assert.equal(linked.user.id, original.id);
  assert.equal(linked.subscription.planId, "ks3");
  const after = store.read();
  for (const key of ["subscriptions", "invoices", "resources", "plans"]) assert.deepEqual(after[key], before[key]);
  const account = after.users.find((item) => item.id === original.id);
  for (const [key, value] of Object.entries(original)) assert.deepEqual(account[key], value);
  assert.equal(after.users.length, before.users.length);
  const googleSession = cookies(response);
  const invoice = await request("/api/account/invoices/in_fixture", undefined, googleSession);
  assert.equal(invoice.status, 200);
  assert.equal((await request("/api/account/invoices/in_other", undefined, googleSession)).status, 404);
  await request("/api/auth/logout", {}, googleSession);
  start = await challenge(request);
  response = await request("/api/auth/google/credential", {
    credential: token(start.body.nonce, { email: original.email }),
  }, start.cookie);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).user.id, original.id);
  assert.ok(await passwordLogin(request));
});

test("linking requires password reauthentication, the same email, the same session and a customer role", async (context) => {
  const { request, store } = await setup(context);
  const original = store.read();
  assert.equal((await request("/api/auth/google/challenge", { intent: "link", currentPassword: "TestOnlyCustomer!2026" })).status, 401);
  const customer = await passwordLogin(request);
  assert.equal((await request("/api/auth/google/challenge", { intent: "link" }, customer)).status, 400);
  assert.equal((await request("/api/auth/google/challenge", { intent: "link", currentPassword: "wrong" }, customer)).status, 403);
  let start = await challenge(request, customer, "link", "TestOnlyCustomer!2026");
  assert.equal((await request("/api/auth/google/credential", { credential: token(start.body.nonce) }, start.cookie)).status, 409);
  const owner = await passwordLogin(request, "owner@fixture.example.test", "TestOnlyOwner!2026");
  assert.equal((await request("/api/auth/google/challenge", { intent: "link", currentPassword: "TestOnlyOwner!2026" }, owner)).status, 403);
  start = await challenge(request, customer, "link", "TestOnlyCustomer!2026");
  const nonceCookie = start.cookie.split("; ").find((value) => value.startsWith("igcse_google="));
  assert.equal((await request("/api/auth/google/credential", {
    credential: token(start.body.nonce, { email: "customer@fixture.example.test" }),
  }, `${owner}; ${nonceCookie}`)).status, 401);
  start = await challenge(request, customer, "link", "TestOnlyCustomer!2026");
  store.update((database) => { database.users.find((item) => item.id === "usr_parent").hash = "0".repeat(128); });
  assert.equal((await request("/api/auth/google/credential", {
    credential: token(start.body.nonce, { email: "customer@fixture.example.test" }),
  }, start.cookie)).status, 401);
  assert.ok(!store.read().users.some((item) => item.googleSubject));
  assert.deepEqual(store.read().subscriptions, original.subscriptions);
});

test("Google challenges block CSRF, malformed input, stolen tokens, replay and parallel duplicate registration", async (context) => {
  const { request, store } = await setup(context);
  const original = store.read();
  const endpoint = "/api/auth/google/challenge";
  assert.equal((await request(endpoint, { intent: "signin" }, "", { Origin: "" })).status, 403);
  assert.equal((await request(endpoint, { intent: "signin" }, "", { Origin: "https://attacker.test" })).status, 403);
  assert.equal((await request(endpoint, { intent: "signin" }, "", { Origin: "not-an-origin" })).status, 403);
  assert.equal((await request(endpoint, { intent: "signin" }, "", { "Content-Type": "text/plain" })).status, 415);
  assert.equal((await request(endpoint, [], "")).status, 400);
  assert.equal((await request(endpoint, { intent: "admin" })).status, 400);
  assert.equal((await request(endpoint, { intent: "signin", role: "admin" })).status, 400);
  let start = await challenge(request);
  const credential = token(start.body.nonce);
  assert.equal((await request("/api/auth/google/credential", { credential })).status, 401);
  assert.equal((await request("/api/auth/google/credential", { credential, role: "admin" }, start.cookie)).status, 400);
  const duplicate = await Promise.all([1, 2].map(() =>
    request("/api/auth/google/credential", { credential }, start.cookie)));
  assert.deepEqual(duplicate.map((response) => response.status).sort(), [201, 401]);
  assert.equal(store.read().users.length, original.users.length + 1);
  assert.equal((await request("/api/auth/google/credential", { credential }, start.cookie)).status, 401);
  start = await challenge(request);
  assert.equal((await request("/api/auth/google/credential", { credential: "a.b.c" }, start.cookie)).status, 401);
  assert.equal((await request("/api/auth/google/credential", { credential: token(start.body.nonce) }, start.cookie)).status, 401);
});

test("Google challenges expire and access is checked again after token verification", async (context) => {
  let release;
  let entered;
  const waiting = new Promise((resolve) => { entered = resolve; });
  const client = {
    async verifyIdToken() {
      entered();
      return new Promise((resolve) => { release = resolve; });
    },
  };
  const { request, store } = await setup(context, { googleClient: client });
  const session = await passwordLogin(request);
  const start = await challenge(request, session, "link", "TestOnlyCustomer!2026");
  const pending = request("/api/auth/google/credential", { credential: "a.b.c" }, start.cookie);
  await waiting;
  await request("/api/auth/logout", {}, session);
  const now = Math.floor(Date.now() / 1000);
  release({ getPayload: () => ({
    aud: clientId, iss: "https://accounts.google.com", iat: now, exp: now + 3600,
    nonce: start.body.nonce, sub: "subject", email: "customer@fixture.example.test", email_verified: true,
  }) });
  assert.equal((await pending).status, 401);
  assert.ok(!store.read().users.some((user) => user.googleSubject));
  const fresh = await challenge(request);
  const actualNow = Date.now();
  context.mock.method(Date, "now", () => actualNow + 301000);
  assert.equal((await request("/api/auth/google/credential", {
    credential: token(fresh.body.nonce),
  }, fresh.cookie)).status, 401);
});

test("Google linking limits wrong passwords and anonymous sign-in attempts", async (context) => {
  const { request } = await setup(context);
  const session = await passwordLogin(request);
  for (let index = 0; index < 5; index++) {
    assert.equal((await request("/api/auth/google/challenge", { intent: "link", currentPassword: "wrong" }, session)).status, 403);
  }
  assert.equal((await request("/api/auth/google/challenge", {
    intent: "link", currentPassword: "TestOnlyCustomer!2026",
  }, session)).status, 429);
  for (let index = 0; index < 54; index++) {
    assert.equal((await request("/api/auth/google/challenge", { intent: "signin" })).status, 200);
  }
  assert.equal((await request("/api/auth/google/challenge", { intent: "signin" })).status, 429);
});

test("disabled Google setup keeps password sign-in; configured CSP permits only Google's required resources", async (context) => {
  const disabled = await setup(context, { googleEnv: {} });
  const status = await (await disabled.request("/api/status")).json();
  assert.deepEqual(status.google, { enabled: false, clientId: "" });
  assert.ok(await passwordLogin(disabled.request));
  assert.equal((await disabled.request("/api/auth/google/challenge", { intent: "signin" })).status, 503);
  assert.ok(!(await fetch(disabled.base)).headers.get("Content-Security-Policy").includes("accounts.google.com"));
  const active = await setup(context);
  const page = await fetch(active.base);
  assert.match(page.headers.get("Content-Security-Policy"), /script-src 'self' https:\/\/accounts.google.com\/gsi\/client/);
  assert.match(page.headers.get("Content-Security-Policy"), /frame-src 'self' https:\/\/accounts.google.com\/gsi\//);
  assert.equal(page.headers.get("Cross-Origin-Opener-Policy"), "same-origin-allow-popups");
  assert.doesNotMatch(page.headers.get("Content-Security-Policy"), /unsafe-eval|script-src[^;]*unsafe-inline/);
  assert.equal((await fetch(`${active.base}/.env`)).status, 404);
  assert.match((await fetch(`${active.base}/google-auth.js`)).headers.get("Content-Type"), /text\/html/);
});

test("Google UI keeps auth forms and Google-only password handling without a Profile linking section", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8").replace(/\nbootstrap\(\);\s*$/, "");
  const sandbox = {
    document: { querySelector: () => ({}), addEventListener() {} },
    window: { addEventListener() {} }, setTimeout() {}, module: { exports: {} },
  };
  vm.runInNewContext(`${source}\nmodule.exports = { state, renderSignIn, renderProfileForm, renderChangePassword };`, sandbox);
  const view = sandbox.module.exports;
  view.state.google = { enabled: true, clientId };
  for (const signup of [false, true]) {
    const html = view.renderSignIn(new URLSearchParams(signup ? "mode=signup" : ""));
    assert.match(html, /data-google-intent="signin"/);
    assert.match(html, /or use email/);
    assert.match(html, /id="auth-form"/);
    assert.match(html, /name="password"/);
  }
  view.state.user = { name: "Parent", email: "customer@example.test", role: "customer", hasPassword: true };
  assert.doesNotMatch(view.renderProfileForm(), /google-profile|google-link-form|Verify password/);
  view.state.user.googleLinked = true;
  view.state.user.googleEmail = "<test>@example.test";
  assert.doesNotMatch(view.renderProfileForm(), /google-profile|google-link-form|Google is linked/);
  view.state.user.hasPassword = false;
  assert.doesNotMatch(view.renderProfileForm(), /href="#\/change-password"/);
  assert.match(view.renderChangePassword(), /no website password/);
  view.state.user.role = "admin";
  assert.doesNotMatch(view.renderProfileForm(), /Google sign-in/);
});

test("local Google pages use the same localhost cookie host as Stripe returns; API and assets stay unchanged", async (context) => {
  const { base, request } = await setup(context);
  const previous = process.env.PUBLIC_BASE_URL;
  context.after(() => { process.env.PUBLIC_BASE_URL = previous; });
  const localBase = base.replace("127.0.0.1", "localhost");
  process.env.PUBLIC_BASE_URL = localBase;
  const page = await fetch(`${base}/?check=1`, { redirect: "manual" });
  assert.equal(page.status, 307);
  assert.equal(page.headers.get("location"), `${localBase}/?check=1`);
  assert.equal((await request("/api/status")).status, 200);
  assert.equal((await fetch(`${base}/app.js`, { redirect: "manual" })).status, 200);
  assert.equal((await fetch(`${base}/.env`, { redirect: "manual" })).status, 404);
});

test("production Google sign-in rejects HTTP and uses secure cookies behind the HTTPS proxy", async (context) => {
  const publicOrigin = "https://library.example.test";
  const env = {
    NODE_ENV: "production", PUBLIC_BASE_URL: publicOrigin, COOKIE_SECURE: "false",
    GOOGLE_CLIENT_ID: clientId,
    ADMIN_EMAIL: "owner@google-production.example.test", ADMIN_PASSWORD: "DisposableGoogleOwner!2026",
  };
  let saved = createProductionDatabase(env);
  const store = {
    storagePath: path.join(os.tmpdir(), "unused-google-production-materials"),
    read() { return structuredClone(saved); },
    update(change) {
      const next = structuredClone(saved);
      const result = change(next);
      saved = next;
      return structuredClone(result);
    },
  };
  const { request } = await setup(context, {
    env, store, accountWorker: false, emailWorker: false,
    mailer: { configured: false, async send() { assert.fail("Google tests never send email"); } },
  });
  assert.equal((await request("/api/auth/google/challenge", { intent: "signin" }, "", {
    Origin: "http://library.example.test",
  })).status, 403);
  const proxyHeaders = { Origin: publicOrigin, Host: "upstream.internal", "x-forwarded-proto": "http" };
  const response = await request("/api/auth/google/challenge", { intent: "signin" }, "", {
    ...proxyHeaders,
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.getSetCookie()[0], /HttpOnly.*SameSite=Lax.*Secure/);
  const { nonce } = await response.json();
  const signedIn = await request("/api/auth/google/credential", {
    credential: token(nonce),
  }, cookies(response), proxyHeaders);
  assert.equal(signedIn.status, 201);
  assert.match(signedIn.headers.getSetCookie().find((value) => value.startsWith("igcse_session=")),
    /HttpOnly.*SameSite=Lax.*Secure/);
  assert.match(signedIn.headers.getSetCookie().find((value) => value.startsWith("igcse_google=")),
    /Max-Age=0.*Secure/);
  assert.equal((await signedIn.json()).user.role, "customer");
});
