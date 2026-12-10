require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { OAuth2Client } = require("google-auth-library");
const { createAppServer, createStore } = require("../server");
const { DELETION_DELAY_MS } = require("../account-lifecycle");

// Every account, file and payment transport below is disposable. No live
// customer database, private .env, email provider or Stripe service is used.
const stripeEnv = {
  NODE_ENV: "test", STRIPE_SECRET_KEY: "sk_test_fixture123",
  STRIPE_PUBLISHABLE_KEY: "pk_test_fixture123", STRIPE_WEBHOOK_SECRET: "whsec_fixture123",
  PUBLIC_BASE_URL: "https://library.example.test",
};
const password = () => process.env.STAGING_CUSTOMER_PASSWORD;
const cookie = (response) => response.headers.getSetCookie()
  .find((value) => value.startsWith("igcse_session="))?.split(";")[0] || "";
const day = 24 * 60 * 60 * 1000;
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6xkAAAAASUVORK5CYII=", "base64");
const googleClientId = "123456789-accountfixture.apps.googleusercontent.com";
const googleKeys = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
function googleVerifier() {
  const client = new OAuth2Client({ clientId: googleClientId });
  client.getFederatedSignonCertsAsync = async () => ({
    certs: { fixture: googleKeys.publicKey.export({ type: "spki", format: "pem" }) },
  });
  return client;
}

async function googleSignin(f) {
  const challenge = await f.request("/api/auth/google/challenge", "POST",
    { intent: "signin" }, "", { Origin: f.base });
  assert.equal(challenge.status, 200);
  const googleCookie = challenge.headers.getSetCookie()
    .find((value) => value.startsWith("igcse_google=")).split(";")[0];
  const { nonce } = await challenge.json();
  const issued = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const signed = `${encode({ alg: "RS256", kid: "fixture" })}.${encode({
    aud: googleClientId, iss: "https://accounts.google.com", iat: issued, exp: issued + 3600,
    nonce, sub: "google_account_fixture", name: "Fixture Google Parent",
    email: process.env.STAGING_CUSTOMER_EMAIL, email_verified: true,
  })}`;
  const credential = `${signed}.${crypto.sign("RSA-SHA256", Buffer.from(signed), googleKeys.privateKey).toString("base64url")}`;
  return f.request("/api/auth/google/credential", "POST", { credential }, googleCookie, { Origin: f.base });
}

async function fixture(context, options = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-account-api-"));
  const dbPath = path.join(directory, "accounts.json");
  const storagePath = path.join(directory, "materials");
  const photoPath = path.join(directory, "profile-photos");
  const store = createStore(dbPath, storagePath);
  let now = Date.parse("2026-12-10T08:00:00Z");
  const calls = { cancel: [], list: [], expire: [] };
  const control = { failCancel: options.failCancel || false };
  const subscriptions = new Map(options.stripe ? [
    ["sub_parentFixture", {
      id: "sub_parentFixture", customer: "cus_parentFixture", status: "active",
      metadata: { userId: "usr_parent", planId: "ks3", billing: "monthly" },
    }],
  ] : []);
  const sdk = {
    subscriptions: {
      async retrieve(id) { return structuredClone(subscriptions.get(id)); },
      list(details) {
        calls.list.push(details);
        return {
          async *[Symbol.asyncIterator]() {
            for (const subscription of subscriptions.values()) {
              if (subscription.customer === details.customer) yield structuredClone(subscription);
            }
          },
        };
      },
      async cancel(id, details) {
        calls.cancel.push({ id, details });
        if (control.failCancel) throw new Error("PRIVATE_STRIPE_TRANSPORT_DETAIL");
        const record = { ...subscriptions.get(id), status: "canceled" };
        subscriptions.set(id, record);
        return structuredClone(record);
      },
    },
    checkout: {
      sessions: {
        list() { return { async *[Symbol.asyncIterator]() {} }; },
        async expire(id) { calls.expire.push(id); return { id, status: "expired" }; },
      },
    },
  };
  store.update((database) => {
    const parent = database.users.find((user) => user.id === "usr_parent");
    database.users.push({ ...parent, id: "usr_other", email: "other-parent@example.test", name: "Other parent" });
    database.users.push({ ...parent, id: "usr_tutor", role: "tutor", email: "tutor@example.test", name: "Tutor" });
    if (options.stripe) parent.stripeCustomerId = "cus_parentFixture";
    database.subscriptions.push({
      id: "subscription_fixture", userId: parent.id, planId: "ks3", billing: "monthly",
      provider: options.stripe ? "stripe" : "admin",
      ...(options.stripe ? { stripeSubscriptionId: "sub_parentFixture" } : {}),
      status: "active", currentPeriodEnd: "2027-12-10T00:00:00.000Z",
      cancelAtPeriodEnd: false, createdAt: new Date(now).toISOString(),
    });
    const resource = database.resources[0];
    database.chapterOrders.push({
      id: "chapter_fixture", userId: parent.id, status: "paid", total: 1000, currency: "myr",
      items: [{ id: resource.id, title: resource.title, year: resource.year, subject: resource.subject, unitAmount: 1000 }],
      customer: { id: parent.id, email: parent.email },
      paidAt: new Date(now).toISOString(), createdAt: new Date(now).toISOString(),
    });
    database.invoices.push({
      id: "in_accountFixture", userId: parent.id, chapterOrderId: "chapter_fixture",
      number: "FIXTURE-ACCOUNT", status: "paid", currency: "myr", amountPaid: 1000,
      customerName: parent.name, customerEmail: parent.email, paidAt: new Date(now).toISOString(),
      lines: [{ description: "Fixture material", quantity: 1, amount: 1000 }],
    });
  });
  const f = { directory, dbPath, storagePath, photoPath, store, calls, control, sdk, subscriptions };
  f.advance = (milliseconds) => { now += milliseconds; };
  f.now = () => now;
  f.request = (route, method = "GET", body, session = "", headers = {}) => fetch(f.base + route, {
    method, headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(session ? { Cookie: session } : {}), ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  f.loginResponse = (email = process.env.STAGING_CUSTOMER_EMAIL, secret = password()) =>
    f.request("/api/auth/login", "POST", { email, password: secret });
  f.login = async (email, secret) => {
    const response = await f.loginResponse(email, secret);
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
    return { response, cookie: cookie(response), body: await response.json() };
  };
  f.account = () => f.store.read().users.find((user) => user.id === "usr_parent");
  f.start = async () => {
    f.server = createAppServer({
      dbPath, storagePath, profilePhotoStoragePath: photoPath,
      accountNow: () => now, accountWorker: false, emailWorker: false,
      stripeEnv: options.stripe ? stripeEnv : {}, stripeClient: sdk, googleEnv: {},
      ...options.server,
    });
    await new Promise((resolve) => f.server.listen(0, "127.0.0.1", resolve));
    f.base = `http://127.0.0.1:${f.server.address().port}`;
    f.owner = (await f.login(process.env.STAGING_ADMIN_EMAIL, process.env.STAGING_ADMIN_PASSWORD)).cookie;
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
  f.customer = (await f.login()).cookie;
  f.other = (await f.login("other-parent@example.test")).cookie;
  f.tutor = (await f.login("tutor@example.test")).cookie;
  return f;
}

test("deactivation cancels every subscription and requires explicit reactivation after a new login", async (context) => {
  const f = await fixture(context, { stripe: true });
  const secondSession = (await f.login()).cookie;
  const response = await f.request("/api/account/deactivate", "POST", { confirmation: "DEACTIVATE" }, f.customer);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.user, null);
  assert.equal(f.account().accountStatus, "deactivated");
  assert.equal(f.account().billingCancellationPending, false);
  assert.deepEqual(f.calls.cancel, [{ id: "sub_parentFixture", details: { invoice_now: false, prorate: false } }]);
  const local = f.store.read().subscriptions.find((subscription) => subscription.userId === "usr_parent");
  assert.equal(local.status, "cancelled");
  assert.ok(Date.parse(local.currentPeriodEnd) <= f.now());
  assert.equal((await f.request("/api/account/chapters", "GET", undefined, secondSession)).status, 401);
  const login = await f.login();
  assert.equal(login.body.needsAccountReactivation, true);
  assert.equal(login.body.user.accountStatus, "deactivated");
  assert.equal(login.body.subscription, null);
  const blocked = await f.request("/api/account/chapters", "GET", undefined, login.cookie);
  assert.equal(blocked.status, 403);
  const cancelled = structuredClone(f.store.read().subscriptions);
  const reactivate = await f.request("/api/account/reactivate", "POST", { confirmation: true }, login.cookie);
  assert.equal(reactivate.status, 200);
  const active = await reactivate.json();
  assert.equal(active.user.accountStatus, "active");
  assert.deepEqual(f.store.read().subscriptions, cancelled);
  assert.equal(f.calls.cancel.length, 1);
  const activeCookie = cookie(reactivate) || login.cookie;
  assert.equal((await f.request("/api/account/chapters", "GET", undefined, activeCookie)).status, 200);
  assert.equal((await f.request("/api/account/chapters", "GET", undefined, f.other)).status, 200);
});

test("restricted sessions cannot read private materials, invoices, photos or start a checkout by editing URLs", async (context) => {
  const f = await fixture(context);
  await f.request("/api/account/deactivate", "POST", { confirmation: "DEACTIVATE" }, f.customer);
  const session = (await f.login()).cookie;
  const resource = f.store.read().resources[0];
  for (const [route, method, body] of [
    ["/api/account/profile", "GET"],
    ["/api/account/photo", "GET"],
    ["/api/account/subscription", "GET"],
    ["/api/account/chapters", "GET"],
    ["/api/account/invoices", "GET"],
    ["/api/account/invoices/in_accountFixture", "GET"],
    [`/api/materials/${resource.id}/content`, "GET"],
    ["/api/payments/create-checkout-session", "POST", { planId: "ks3", billing: "monthly" }],
    ["/api/payments/chapters/checkout", "POST", { resourceIds: [resource.id], quote: [{ id: resource.id, unitAmount: 1000 }] }],
    ["/api/account/photo", "DELETE"],
    ["/api/account/profile", "PUT", { name: "Edited while inactive", address: "", dateOfBirth: "", mobileNumber: "" }],
  ]) {
    const response = await f.request(route, method, body, session);
    assert.equal(response.status, 403, `${method} ${route} must not grant inactive access.`);
    const rendered = JSON.stringify(await response.json());
    assert.ok(!rendered.includes("FIXTURE-ACCOUNT"));
  }
  const status = await (await f.request("/api/status", "GET", undefined, session)).json();
  assert.equal(status.user.accountStatus, "deactivated");
  assert.equal(status.subscription, null);
  assert.equal(status.chapters, null);
  assert.equal(status.checkout, null);
  assert.equal(f.account().name, "Amina Rahman");
});

test("closure and reactivation require the customer's own session and an exact confirmation", async (context) => {
  const f = await fixture(context);
  for (const [route, confirmation] of [
    ["/api/account/deactivate", "DEACTIVATE"], ["/api/account/delete", "DELETE"],
  ]) {
    for (const [session, status] of [["", 401], [f.owner, 403], [f.tutor, 403]]) {
      assert.equal((await f.request(route, "POST", { confirmation }, session)).status, status);
    }
    for (const body of [{}, null, [], { confirmation: true }, { confirmation: confirmation.toLowerCase() },
      { confirmation, userId: "usr_other" }, { confirmation, customerId: "usr_other" }]) {
      assert.equal((await f.request(route, "POST", body, f.customer)).status, 400);
    }
    assert.equal((await f.request(route, "POST", { confirmation }, f.customer, {
      Origin: "https://attacker.example.test",
    })).status, 403);
  }
  assert.equal(f.account().accountStatus || "active", "active");
  await f.request("/api/account/deactivate", "POST", { confirmation: "DEACTIVATE" }, f.customer);
  const session = (await f.login()).cookie;
  for (const body of [{}, { confirmation: false }, { confirmation: "yes" }, { confirmation: true, userId: "usr_other" }]) {
    assert.equal((await f.request("/api/account/reactivate", "POST", body, session)).status, 400);
  }
  assert.equal((await f.request("/api/account/reactivate", "POST", { confirmation: true })).status, 401);
  assert.equal((await f.request("/api/account/reactivate", "POST", { confirmation: true }, f.owner)).status, 403);
  assert.equal(f.account().accountStatus, "deactivated");
});

test("deletion blocks sign-in, preserves the deadline and reserves the email until permanent removal", async (context) => {
  const f = await fixture(context);
  const response = await f.request("/api/account/delete", "POST", { confirmation: "DELETE" }, f.customer);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).user, null);
  const account = f.account();
  assert.equal(account.accountStatus, "pending_deletion");
  assert.equal(Date.parse(account.deleteAfter) - Date.parse(account.deletionRequestedAt), DELETION_DELAY_MS);
  const login = await f.loginResponse();
  assert.equal(login.status, 403);
  assert.equal((await login.json()).code, "ACCOUNT_PENDING_DELETION");
  assert.ok(!cookie(login), "A pending deletion cannot create a reactivation session.");
  const signup = await f.request("/api/auth/signup", "POST", {
    name: "Replacement parent", email: process.env.STAGING_CUSTOMER_EMAIL, password: "ReplacementParent!2026",
  });
  assert.equal(signup.status, 409);
  const data = await (await f.request("/api/admin/data", "GET", undefined, f.owner)).json();
  const past = data.customers.find((user) => user.id === "usr_parent");
  assert.equal(past.accountStatus, "pending_deletion");
  assert.equal(past.deleteAfter, account.deleteAfter);
  f.advance(3 * day);
  await f.server.runAccountMaintenance();
  assert.equal(f.account().deleteAfter, account.deleteAfter);
  assert.equal((await f.request("/api/account/reactivate", "POST", { confirmation: true }, f.customer)).status, 401);
});

test("only an admin may permanently remove a past customer before 60 days", async (context) => {
  const f = await fixture(context);
  const route = "/api/admin/customers/usr_parent";
  assert.equal((await f.request(route, "DELETE", undefined, f.owner)).status, 409);
  await f.request("/api/account/delete", "POST", { confirmation: "DELETE" }, f.customer);
  for (const [session, status] of [["", 401], [f.other, 403], [f.tutor, 403]]) {
    assert.equal((await f.request(route, "DELETE", undefined, session)).status, status);
  }
  const invoice = structuredClone(f.store.read().invoices[0]);
  assert.equal((await f.request(route, "DELETE", undefined, f.owner)).status, 200);
  assert.equal(f.account(), undefined);
  assert.deepEqual(f.store.read().invoices[0], invoice, "Private accounting records remain intact.");
  const tombstone = f.store.read().deletedCustomers.find((record) => record.userId === "usr_parent");
  assert.ok(tombstone);
  assert.ok(!JSON.stringify(tombstone).includes(process.env.STAGING_CUSTOMER_EMAIL));
  assert.equal((await f.request("/api/admin/customers/usr_admin", "DELETE", undefined, f.owner)).status, 404);
  assert.equal((await f.request("/api/admin/customers/usr_other", "DELETE", undefined, f.owner)).status, 409);
});

test("the 60-day worker removes the account and private photo and a fresh signup inherits no old purchases", async (context) => {
  const f = await fixture(context);
  const filename = `${crypto.randomUUID()}.png`;
  fs.mkdirSync(f.photoPath, { recursive: true });
  fs.writeFileSync(path.join(f.photoPath, filename), png, { mode: 0o600 });
  f.store.update((database) => {
    database.users.find((user) => user.id === "usr_parent").profilePhoto = {
      storedFile: filename, type: "image/png", name: "Profile.png",
    };
    database.mailOutbox.push({
      id: "private_account_mail", userId: "usr_parent", kind: "email-verification",
      to: process.env.STAGING_CUSTOMER_EMAIL, text: "private link", status: "pending",
    });
  });
  assert.equal((await f.request("/api/account/photo", "GET", undefined, f.customer)).status, 200);
  await f.request("/api/account/delete", "POST", { confirmation: "DELETE" }, f.customer);
  f.advance(DELETION_DELAY_MS - 1);
  await f.server.runAccountMaintenance();
  assert.ok(f.account());
  assert.ok(fs.existsSync(path.join(f.photoPath, filename)));
  f.advance(1);
  await f.server.runAccountMaintenance();
  assert.equal(f.account(), undefined);
  assert.equal(fs.existsSync(path.join(f.photoPath, filename)), false);
  assert.equal(f.store.read().mailOutbox.some((job) => job.userId === "usr_parent"), false);
  assert.equal((await f.request("/api/account/chapters", "GET", undefined, f.customer)).status, 401);
  const signup = await f.request("/api/auth/signup", "POST", {
    name: "Fresh parent", email: process.env.STAGING_CUSTOMER_EMAIL, password: "FreshParentFixture!2026",
  });
  assert.equal(signup.status, 201);
  const result = await signup.json(), fresh = cookie(signup);
  assert.notEqual(result.user.id, "usr_parent");
  const chapters = await (await f.request("/api/account/chapters", "GET", undefined, fresh)).json();
  assert.deepEqual(chapters.chapters.resourceIds, []);
  const invoices = await (await f.request("/api/account/invoices", "GET", undefined, fresh)).json();
  assert.deepEqual(invoices.invoices, []);
  assert.equal((await f.request("/api/account/invoices/in_accountFixture", "GET", undefined, fresh)).status, 404);
  assert.equal(f.store.read().invoices[0].userId, "usr_parent");
});

test("failed provider cancellation leaves access blocked and a persisted retry finishes safely", async (context) => {
  const f = await fixture(context, { stripe: true, failCancel: true });
  const response = await f.request("/api/account/deactivate", "POST", { confirmation: "DEACTIVATE" }, f.customer);
  assert.equal(response.status, 202);
  const result = await response.json();
  assert.ok(!JSON.stringify(result).includes("PRIVATE_STRIPE_TRANSPORT_DETAIL"));
  assert.equal(f.account().accountStatus, "deactivating");
  assert.equal(f.account().billingCancellationPending, true);
  const login = await f.login();
  assert.equal(login.body.needsAccountReactivation, false);
  assert.equal(login.body.user.accountStatus, "deactivating");
  assert.equal(login.body.user.billingCancellationPending, true);
  assert.equal((await f.request("/api/account/reactivate", "POST", { confirmation: true }, login.cookie)).status, 409);
  assert.equal((await f.request("/api/account/chapters", "GET", undefined, login.cookie)).status, 403);
  f.control.failCancel = false;
  await f.restart();
  await f.server.runAccountMaintenance();
  assert.equal(f.account().accountStatus, "deactivated");
  assert.equal(f.account().billingCancellationPending, false);
  assert.equal(f.store.read().subscriptions[0].status, "cancelled");
  assert.ok(!JSON.stringify(f.store.read()).includes("PRIVATE_STRIPE_TRANSPORT_DETAIL"));
});

test("a deletion overdue during a billing outage keeps its original deadline and purges after cancellation recovers", async (context) => {
  const f = await fixture(context, { stripe: true, failCancel: true });
  const response = await f.request("/api/account/delete", "POST", { confirmation: "DELETE" }, f.customer);
  assert.equal(response.status, 202);
  const deadline = f.account().deleteAfter;
  assert.equal(f.account().accountStatus, "deletion_pending_billing");
  f.advance(DELETION_DELAY_MS + day);
  await f.server.runAccountMaintenance();
  assert.ok(f.account(), "Do not erase billing bindings while cancellation is still failing.");
  assert.equal(f.account().deleteAfter, deadline);
  assert.equal((await f.request("/api/admin/customers/usr_parent", "DELETE", undefined, f.owner)).status, 409);
  f.control.failCancel = false;
  await f.server.runAccountMaintenance();
  assert.equal(f.account(), undefined);
  assert.equal(f.subscriptions.get("sub_parentFixture").status, "canceled");
});

test("Google sign-in obeys pending billing, reactivation and deletion without restoring old purchases", async (context) => {
  const f = await fixture(context, {
    stripe: true, failCancel: true,
    server: { googleEnv: { GOOGLE_CLIENT_ID: googleClientId }, googleClient: googleVerifier() },
  });
  f.store.update((database) => {
    Object.assign(database.users.find((user) => user.id === "usr_parent"), {
      googleSubject: "google_account_fixture", googleEmail: process.env.STAGING_CUSTOMER_EMAIL,
    });
  });
  const closing = await f.request("/api/account/deactivate", "POST", { confirmation: "DEACTIVATE" }, f.customer);
  assert.equal(closing.status, 202);
  const pendingLogin = await googleSignin(f);
  assert.equal(pendingLogin.status, 200);
  const pending = await pendingLogin.json();
  assert.equal(pending.user.accountStatus, "deactivating");
  assert.equal(pending.user.billingCancellationPending, true);
  assert.equal(pending.needsAccountReactivation, false);
  assert.equal((await f.request("/api/account/reactivate", "POST", { confirmation: true }, cookie(pendingLogin))).status, 409);
  assert.equal((await f.request("/api/account/invoices", "GET", undefined, cookie(pendingLogin))).status, 403);
  f.control.failCancel = false;
  await f.server.runAccountMaintenance();
  const inactiveLogin = await googleSignin(f);
  assert.equal(inactiveLogin.status, 200);
  const inactive = await inactiveLogin.json();
  assert.equal(inactive.user.id, "usr_parent");
  assert.equal(inactive.user.accountStatus, "deactivated");
  assert.equal(inactive.needsAccountReactivation, true);
  assert.equal(inactive.subscription, null);
  const subscriptions = structuredClone(f.store.read().subscriptions);
  const restored = await f.request("/api/account/reactivate", "POST", { confirmation: true }, cookie(inactiveLogin));
  assert.equal(restored.status, 200);
  assert.equal((await restored.json()).user.accountStatus, "active");
  assert.deepEqual(f.store.read().subscriptions, subscriptions);
  const deleting = await f.request("/api/account/delete", "POST", { confirmation: "DELETE" }, cookie(restored));
  assert.equal(deleting.status, 200);
  const denied = await googleSignin(f);
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).code, "ACCOUNT_PENDING_DELETION");
  assert.equal(cookie(denied), "");
  f.advance(DELETION_DELAY_MS);
  await f.server.runAccountMaintenance();
  const freshLogin = await googleSignin(f);
  assert.equal(freshLogin.status, 201);
  const fresh = await freshLogin.json();
  assert.notEqual(fresh.user.id, "usr_parent");
  assert.equal(fresh.created, true);
  const chapters = await (await f.request("/api/account/chapters", "GET", undefined, cookie(freshLogin))).json();
  assert.deepEqual(chapters.chapters.resourceIds, []);
  const invoices = await (await f.request("/api/account/invoices", "GET", undefined, cookie(freshLogin))).json();
  assert.deepEqual(invoices.invoices, []);
  const tombstone = f.store.read().deletedCustomers.find((record) => record.userId === "usr_parent");
  assert.ok(!JSON.stringify(tombstone).includes("google_account_fixture"));
});

test("a retired profile photo left after a process interruption is removed after restart", async (context) => {
  const f = await fixture(context);
  const storedFile = `${crypto.randomUUID()}.png`;
  fs.mkdirSync(f.photoPath, { recursive: true });
  fs.writeFileSync(path.join(f.photoPath, storedFile), png, { mode: 0o600 });
  // Model the committed state of a purge interrupted before file cleanup.
  // No global filesystem patch or platform-specific permission trick is needed.
  f.store.update((database) => {
    database.users = database.users.filter((user) => user.id !== "usr_parent");
    database.deletedCustomers = [{ userId: "usr_parent", stripeCustomerIds: [], stripeSubscriptionIds: [],
      deletedAt: new Date(f.now()).toISOString() }];
    database.retiredProfilePhotos = [{ type: "image/png", storedFile }];
  });
  await f.restart();
  assert.equal(f.store.read().retiredProfilePhotos.length, 1);
  assert.ok(fs.existsSync(path.join(f.photoPath, storedFile)));
  await f.server.runAccountMaintenance();
  assert.equal(fs.existsSync(path.join(f.photoPath, storedFile)), false);
  assert.deepEqual(f.store.read().retiredProfilePhotos, []);
  assert.equal(f.account(), undefined);
  await f.server.runAccountMaintenance();
  assert.deepEqual(f.store.read().retiredProfilePhotos, [], "Repeated cleanup stays idempotent.");
});

test("the startup worker deletes an overdue account even when the email worker is disabled", async (context) => {
  const f = await fixture(context, { server: { accountWorker: true } });
  assert.equal((await f.request("/api/account/delete", "POST", { confirmation: "DELETE" }, f.customer)).status, 200);
  const deadline = f.account().deleteAfter;
  f.advance(DELETION_DELAY_MS);
  // The server's listening handler performs cleanup; there is no manual call.
  await f.restart();
  assert.equal(f.account(), undefined);
  const deleted = f.store.read().deletedCustomers.find((item) => item.userId === "usr_parent");
  assert.ok(deleted);
  assert.equal(deleted.deletedAt, deadline);
});
