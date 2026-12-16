require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");
const Stripe = require("stripe");
const { paymentSettings, createStripePayments } = require("../stripe-payments");
const { createAppServer, createStore } = require("../server");
const { savePaidInvoice } = require("../invoices");

// Dummy sandbox values; never load the project's real .env in tests.
const env = {
  NODE_ENV: "test", STRIPE_SECRET_KEY: "sk_test_fixture123",
  STRIPE_PUBLISHABLE_KEY: "pk_test_fixture123", STRIPE_WEBHOOK_SECRET: "whsec_fixture123",
  PUBLIC_BASE_URL: "http://127.0.0.1:4173",
};
const verifier = new Stripe(env.STRIPE_SECRET_KEY).webhooks;
function signed(body, secret = env.STRIPE_WEBHOOK_SECRET, timestamp) {
  return verifier.generateTestHeaderString({ payload: body, secret, ...(timestamp ? { timestamp } : {}) });
}
function paidInvoice(id = "in_fixture123", overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  return {
    id, number: `INV-${id}`, status: "paid", livemode: false,
    customer: "cus_fixture123", customer_name: "Test Parent",
    customer_email: "parent@example.test", customer_address: { line1: "Test billing address", country: "MY" },
    parent: { subscription_details: { subscription: "sub_fixture123", metadata: {
      userId: "usr_parent", planId: "complete", billing: "monthly",
    } } },
    currency: "myr", subtotal: 18000, total: 18000, amount_paid: 18000,
    created: now, status_transitions: { paid_at: now },
    lines: { data: [{ description: "Complete Library subscription", amount: 18000, quantity: 1,
      period: { start: now, end: now + 30 * 86400 } }] },
    ...overrides,
  };
}

async function fixture(context) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-stripe-"));
  const dbPath = path.join(directory, "db.json");
  const storagePath = path.join(directory, "materials");
  const store = createStore(dbPath, storagePath);
  store.update((database) => { database.subscriptionsEnabled = true; });
  const end = Math.floor(Date.now() / 1000) + 30 * 86400;
  const calls = { checkout: [], checkoutOptions: [], retrieve: [], cancel: [], portal: [], expiredCheckouts: [], subscriptionLists: [] };
  const checkoutSessions = new Map();
  const checkoutKeys = new Map();
  let subscriptionHistory = [];
  let checkoutWait = null;
  let current = {
    id: "sub_fixture123", customer: "cus_fixture123", status: "active",
    metadata: { userId: "usr_parent", planId: "complete", billing: "monthly" },
    items: { data: [{ current_period_end: end }] },
    latest_invoice: { id: "in_fixture123", status: "paid", lines: { data: [{ period: { end } }] } },
    cancel_at_period_end: false,
  };
  let sdkError;
  const paidHistory = [];
  const historicalInvoices = new Map();
  const client = {
    webhooks: verifier,
    checkout: { sessions: { async create(details, options) {
      calls.checkout.push(details);
      calls.checkoutOptions.push(options);
      if (checkoutWait) await checkoutWait;
      if (sdkError) throw sdkError;
      if (options?.idempotencyKey && checkoutKeys.has(options.idempotencyKey)) return checkoutKeys.get(options.idempotencyKey);
      const id = `cs_test_fixture${checkoutSessions.size + 1}`;
      const session = { id, status: "open", metadata: details.metadata,
        client_reference_id: details.client_reference_id,
        url: `https://checkout.stripe.com/c/pay/${id}`, expires_at: Math.floor(Date.now() / 1000) + 86400 };
      checkoutSessions.set(id, session);
      if (options?.idempotencyKey) checkoutKeys.set(options.idempotencyKey, session);
      return session;
    },
    async retrieve(id) {
      if (sdkError) throw sdkError;
      return checkoutSessions.get(id);
    },
    async expire(id) {
      if (sdkError) throw sdkError;
      calls.expiredCheckouts.push(id);
      const session = checkoutSessions.get(id);
      session.status = "expired";
      session.url = null;
      return session;
    } } },
    subscriptions: {
      async retrieve(id, options) { calls.retrieve.push({ id, options }); if (sdkError) throw sdkError; return current; },
      async update(id, details) { calls.cancel.push({ id, details }); return current; },
      list(details) {
        calls.subscriptionLists.push(details);
        return { async *[Symbol.asyncIterator]() {
          if (sdkError) throw sdkError;
          for (const subscription of subscriptionHistory) yield subscription;
        } };
      },
    },
    billingPortal: { sessions: { async create(details) { calls.portal.push(details); return { url: "https://billing.stripe.com/p/session/fixture123" }; } } },
    invoices: {
      async retrieve(id) {
        if (sdkError) throw sdkError;
        return historicalInvoices.get(id) || current.latest_invoice;
      },
      list(details) {
        calls.invoiceHistory = details;
        return { async *[Symbol.asyncIterator]() {
          if (sdkError) throw sdkError;
          for (const invoice of paidHistory) yield invoice;
        } };
      },
      listLineItems(id) {
        return { async *[Symbol.asyncIterator]() {
          for (const line of (historicalInvoices.get(id) || current.latest_invoice).lines.data) yield line;
        } };
      },
    },
  };
  const server = createAppServer({ dbPath, storagePath, stripeEnv: env, stripeClient: client });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (route, method = "GET", body, cookie = "") => fetch(base + route, {
    method, headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(cookie ? { Cookie: cookie } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const login = await request("/api/auth/login", "POST", { email: process.env.STAGING_CUSTOMER_EMAIL, password: process.env.STAGING_CUSTOMER_PASSWORD });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const webhook = (event, signature) => {
    const body = typeof event === "string" ? event : JSON.stringify(event);
    return fetch(base + "/api/webhooks/stripe", {
      method: "POST", headers: { "Content-Type": "application/json", ...(signature === null ? {} : { "stripe-signature": signature || signed(body) }) }, body,
    });
  };
  return {
    base, store, calls, request, cookie, webhook, end,
    current: () => current, setCurrent: (value) => { current = value; },
    setError: (value) => { sdkError = value; },
    addInvoice: (invoice) => { historicalInvoices.set(invoice.id, invoice); paidHistory.push(invoice); },
    checkoutSessions,
    setSubscriptions: (value) => { subscriptionHistory = value; },
    setCheckoutWait: (value) => { checkoutWait = value; },
  };
}
const event = (id, type = "checkout.session.completed", object = { subscription: "sub_fixture123" }) => ({
  id: `evt_${id}`, type, livemode: false, created: Math.floor(Date.now() / 1000), data: { object },
});

test("paused subscription sales reject new and resumed Checkout without calling Stripe, but allow cancellation", async (context) => {
  const f = await fixture(context), route = "/api/payments/create-checkout-session";
  const payload = { planId: "complete", billing: "monthly" };
  f.store.update((database) => { database.subscriptionsEnabled = false; });
  assert.equal((await f.request(route, "POST", payload, f.cookie)).status, 403);
  assert.equal(f.calls.checkout.length, 0);
  assert.equal(f.calls.subscriptionLists.length, 0);
  f.store.update((database) => { database.subscriptionsEnabled = true; });
  assert.equal((await f.request(route, "POST", payload, f.cookie)).status, 200);
  f.store.update((database) => { database.subscriptionsEnabled = false; });
  assert.equal((await f.request(route, "POST", payload, f.cookie)).status, 403);
  assert.equal(f.calls.checkout.length, 1);
  assert.equal((await f.request("/api/payments/cancel-checkout-session", "POST", {}, f.cookie)).status, 200);
  assert.equal(f.calls.expiredCheckouts.length, 1);
});

test("pausing during Checkout creation withholds the link but verified earlier payments and renewals still grant access and invoices", async (context) => {
  const f = await fixture(context);
  let release;
  f.setCheckoutWait(new Promise((resolve) => { release = resolve; }));
  const pending = f.request("/api/payments/create-checkout-session", "POST", { planId: "complete", billing: "monthly" }, f.cookie);
  for (let index = 0; !f.calls.checkout.length && index < 100; index++) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(f.calls.checkout.length, 1);
  f.store.update((database) => { database.subscriptionsEnabled = false; });
  release();
  assert.equal((await pending).status, 403);
  assert.ok(f.store.read().checkoutAttempts[0].sessionId);
  assert.equal(f.store.read().subscriptions.length, 0);
  f.setCurrent({ ...f.current(), latest_invoice: paidInvoice() });
  assert.equal((await f.webhook(event("earlierpaidwhilepaused"))).status, 200);
  assert.equal(f.store.read().subscriptions[0].status, "active");
  assert.equal(f.store.read().invoices.length, 1);
  const renewal = paidInvoice("in_pausedrenewal");
  f.setCurrent({ ...f.current(), latest_invoice: renewal });
  assert.equal((await f.webhook(event("renewalwhilepaused", "invoice.paid", renewal))).status, 200);
  assert.equal(f.store.read().invoices.length, 2);
  assert.equal(f.store.read().subscriptionsEnabled, false);
});

test("payment settings reject placeholders, mixed modes and live keys on a non-production server", () => {
  assert.equal(paymentSettings(env).configured, true);
  assert.equal(paymentSettings({ ...env, STRIPE_SECRET_KEY: "sk_test_xxxxxxxx" }).configured, false);
  assert.equal(paymentSettings({ ...env, STRIPE_WEBHOOK_SECRET: "" }).configured, false);
  assert.equal(paymentSettings({ ...env, STRIPE_PUBLISHABLE_KEY: "pk_live_fixture123" }).configured, false);
  assert.equal(paymentSettings({ ...env, STRIPE_SECRET_KEY: "sk_live_fixture123", STRIPE_PUBLISHABLE_KEY: "pk_live_fixture123" }).configured, false);
  assert.equal(paymentSettings({ ...env, NODE_ENV: "production", STRIPE_SECRET_KEY: "sk_live_fixture123", STRIPE_PUBLISHABLE_KEY: "pk_live_fixture123" }).configured, true);
});

test("Checkout uses server prices, authenticates customers and grants no access before a webhook", async (context) => {
  const f = await fixture(context);
  const before = f.store.read();
  const route = "/api/payments/create-checkout-session";
  assert.equal((await f.request(route, "POST", { planId: "complete", billing: "monthly" })).status, 401);
  for (const body of [{ planId: "../complete", billing: "monthly" }, { planId: "complete", billing: "weekly" }, { planId: "unknown", billing: "monthly" }]) {
    assert.equal((await f.request(route, "POST", body, f.cookie)).status, 400);
  }
  const checkout = await f.request(route, "POST", { planId: "complete", billing: "monthly", amount: 1, price: "price_spoof", quantity: 999 }, f.cookie);
  assert.equal(checkout.status, 200);
  assert.match((await checkout.json()).url, /^https:\/\/checkout\.stripe\.com\//);
  const details = f.calls.checkout[0];
  assert.equal(details.mode, "subscription");
  assert.deepEqual(details.allowed_payment_method_types, ["card"]);
  assert.equal(Object.hasOwn(details, "payment_method_types"), false);
  assert.equal(details.line_items[0].quantity, 1);
  assert.equal(details.line_items[0].price_data.currency, "myr");
  assert.equal(details.line_items[0].price_data.unit_amount, before.plans.find((plan) => plan.id === "complete").monthly * 100);
  assert.equal(details.line_items[0].price_data.recurring.interval, "month");
  assert.equal(details.success_url, env.PUBLIC_BASE_URL + "/#/success");
  assert.equal(details.client_reference_id, "usr_parent");
  assert.deepEqual(details.subscription_data.metadata, { userId: "usr_parent", planId: "complete", billing: "monthly" });
  assert.deepEqual(f.store.read().subscriptions, before.subscriptions);
  assert.deepEqual(f.store.read().users, before.users);
  assert.deepEqual(f.store.read().invoices, before.invoices);
  assert.equal(f.store.read().checkoutAttempts.length, 1);
  assert.equal((await f.request("/api/materials/1/content", "GET", undefined, f.cookie)).status, 403);
  assert.equal((await f.request("/api/staging/activate-subscription", "POST", { planId: "complete", billing: "monthly" }, f.cookie)).status, 403);
  // Opening the redirect page cannot change the private database.
  assert.equal((await f.request("/#/success")).status, 200);
  assert.deepEqual(f.store.read().subscriptions, before.subscriptions);
  assert.equal((await f.request("/api/payments/cancel-checkout-session", "POST", {}, f.cookie)).status, 200);
  assert.equal((await f.request(route, "POST", { planId: "complete", billing: "annual" }, f.cookie)).status, 200);
  assert.equal(f.calls.checkout[1].line_items[0].price_data.recurring.interval, "year");
});

test("webhooks reject unsigned, forged, changed, stale and wrong-mode events with 400 and no writes", async (context) => {
  const f = await fixture(context);
  const original = f.store.read();
  const payload = JSON.stringify(event("invalid123"));
  for (const [body, signature] of [
    [payload, null], [payload, "invalid"], [payload, signed(payload, "whsec_wrong123")],
    [payload.replace("completed", "expired"), signed(payload)],
    [payload, signed(payload, env.STRIPE_WEBHOOK_SECRET, Math.floor(Date.now() / 1000) - 600)],
    [JSON.stringify({ ...event("live123"), livemode: true }), undefined],
    ["not-json", undefined],
  ]) {
    assert.equal((await f.webhook(body, signature)).status, 400);
    assert.deepEqual(f.store.read(), original);
  }
  assert.equal(f.calls.retrieve.length, 0);
});

test("new annual Checkout charges the configured discounted price in exact sen and old quotes remain unchanged", async (context) => {
  const f = await fixture(context);
  const login = await f.request("/api/auth/login", "POST", {
    email: process.env.STAGING_ADMIN_EMAIL, password: process.env.STAGING_ADMIN_PASSWORD,
  });
  const owner = login.headers.get("set-cookie").split(";")[0];
  assert.equal((await f.request("/api/admin/plans/ks3", "PUT", { monthly: 2 }, owner)).status, 200);
  assert.equal((await f.request("/api/admin/annual-discount", "PUT", { percent: 27.54 }, owner)).status, 200);
  const before = f.store.read();
  const route = "/api/payments/create-checkout-session";
  assert.equal((await f.request(route, "POST", { planId: "ks3", billing: "annual", annual: 1, amount: 1 }, f.cookie)).status, 200);
  assert.equal(f.calls.checkout[0].line_items[0].price_data.unit_amount, 1739);
  assert.equal(f.calls.checkout[0].line_items[0].price_data.recurring.interval, "year");
  assert.deepEqual(f.store.read().invoices, before.invoices);
  assert.deepEqual(f.store.read().subscriptions, before.subscriptions);
  assert.equal((await f.request("/api/admin/annual-discount", "PUT", { percent: 20 }, owner)).status, 200);
  assert.equal((await f.request(route, "POST", { planId: "ks3", billing: "annual" }, f.cookie)).status, 200);
  assert.equal(f.calls.checkout.length, 1); // Resume the already-quoted session, not a second charge.
  const status = await (await f.request("/api/account/subscription", "GET", undefined, f.cookie)).json();
  assert.equal(status.checkout.priceChanged, true);
  assert.equal(status.checkout.quotedPrice, 17.39);
  assert.equal((await f.request("/api/payments/cancel-checkout-session", "POST", {}, f.cookie)).status, 200);
  assert.equal((await f.request(route, "POST", { planId: "ks3", billing: "annual" }, f.cookie)).status, 200);
  assert.equal(f.calls.checkout[1].line_items[0].price_data.unit_amount, 1920);
  await f.request("/api/payments/cancel-checkout-session", "POST", {}, f.cookie);
  assert.equal((await f.request(route, "POST", { planId: "ks3", billing: "monthly" }, f.cookie)).status, 200);
  assert.equal(f.calls.checkout[2].line_items[0].price_data.unit_amount, 200);
});

test("verified paid webhooks unlock subscriptions once and handle current and legacy invoice shapes", async (context) => {
  const f = await fixture(context);
  const pending = { ...f.current(), latest_invoice: { id: "in_fixture123", status: "open", lines: { data: [] } } };
  f.setCurrent(pending);
  assert.equal((await f.webhook(event("pending123"))).status, 200);
  assert.equal(f.store.read().subscriptions[0].status, "pending");
  assert.equal((await f.request("/api/materials/1/content", "GET", undefined, f.cookie)).status, 403);
  f.setCurrent({ ...pending, latest_invoice: { id: "in_fixture123", status: "paid", lines: { data: [{ period: { end: f.end } }] } } });
  const paid = event("paid123", "invoice.paid", { parent: { subscription_details: { subscription: "sub_fixture123" } } });
  assert.equal((await f.webhook(paid)).status, 200);
  const database = f.store.read();
  assert.equal(database.subscriptions[0].status, "active");
  assert.equal(database.subscriptions[0].currentPeriodEnd, new Date(f.end * 1000).toISOString());
  assert.equal(database.users.find((user) => user.id === "usr_parent").stripeCustomerId, "cus_fixture123");
  assert.equal(database.activity.filter((item) => item.message === "Stripe payment confirmed").length, 1);
  assert.equal((await f.request("/api/materials/1/content", "GET", undefined, f.cookie)).status, 200);
  const retrieved = f.calls.retrieve.length;
  assert.equal((await f.webhook(paid)).status, 200);
  assert.deepEqual(f.store.read(), database);
  assert.equal(f.calls.retrieve.length, retrieved);
  assert.equal((await f.webhook(event("older123", "customer.subscription.updated", { id: "sub_fixture123", status: "incomplete" }))).status, 200);
  assert.equal(f.store.read().subscriptions[0].status, "active");
  assert.equal(f.store.read().activity.filter((item) => item.message === "Stripe payment confirmed").length, 1);
  assert.equal((await f.request("/api/payments/create-checkout-session", "POST", { planId: "complete", billing: "monthly" }, f.cookie)).status, 409);
  assert.equal((await f.request("/api/billing/create-portal-session", "POST", {}, f.cookie)).status, 200);
  assert.equal(f.calls.portal[0].customer, "cus_fixture123");
  assert.equal((await f.request("/api/account/cancel", "POST", {}, f.cookie)).status, 200);
  assert.deepEqual(f.calls.cancel[0], { id: "sub_fixture123", details: { cancel_at_period_end: true } });
  // Old API versions used invoice.subscription and invoice.paid.
  f.setCurrent({ ...f.current(), latest_invoice: { id: "in_legacy123", paid: true, lines: { data: [{ period: { end: f.end + 86400 } }] } } });
  assert.equal((await f.webhook(event("legacy123", "invoice.paid", { subscription: "sub_fixture123" }))).status, 200);
  assert.equal(f.store.read().subscriptions[0].lastPaidInvoiceId, "in_legacy123");
});

test("failed renewals never extend paid access, deletion blocks materials and unsupported events do nothing", async (context) => {
  const f = await fixture(context);
  assert.equal((await f.webhook(event("initial123"))).status, 200);
  const paidUntil = f.store.read().subscriptions[0].currentPeriodEnd;
  f.setCurrent({ ...f.current(), status: "past_due", items: { data: [{ current_period_end: f.end + 30 * 86400 }] }, latest_invoice: { id: "in_failed123", status: "open" } });
  assert.equal((await f.webhook(event("failed123", "invoice.payment_failed", { parent: { subscription_details: { subscription: "sub_fixture123" } } }))).status, 200);
  assert.equal(f.store.read().subscriptions[0].currentPeriodEnd, paidUntil);
  f.store.update((database) => { database.subscriptions[0].currentPeriodEnd = new Date(Date.now() - 1000).toISOString(); });
  assert.equal((await f.request("/api/materials/1/content", "GET", undefined, f.cookie)).status, 403);
  const deleted = event("deleted123", "customer.subscription.deleted", { ...f.current(), status: "canceled" });
  assert.equal((await f.webhook(deleted)).status, 200);
  assert.equal(f.store.read().subscriptions[0].status, "cancelled");
  const subscriptions = f.store.read().subscriptions;
  assert.equal((await f.webhook(event("unrelated123", "payment_intent.created", { id: "pi_other123" }))).status, 200);
  assert.deepEqual(f.store.read().subscriptions, subscriptions);
});

test("Stripe errors expose no SDK payload, leave failed webhooks retryable and reject unsafe redirect URLs", async (context) => {
  const f = await fixture(context);
  const before = f.store.read();
  const sensitive = "PRIVATE_CUSTOMER_CARD_PAYLOAD";
  f.setError(Object.assign(new Error(sensitive), { statusCode: 503 }));
  const logs = [];
  const previous = console.error;
  console.error = (...values) => logs.push(values.join(" "));
  try {
    const failed = await f.webhook(event("retry123"));
    assert.equal(failed.status, 502);
    assert.doesNotMatch(JSON.stringify(await failed.json()), new RegExp(sensitive));
    assert.deepEqual(f.store.read(), before);
    assert.equal(logs.some((value) => value.includes(sensitive)), false);
  } finally { console.error = previous; }
  f.setError(null);
  assert.equal((await f.webhook(event("retry123"))).status, 200);
  const payments = createStripePayments({ ...env, PUBLIC_BASE_URL: "http://evil.example" }, {
    checkout: { sessions: { create() { throw new Error("Must not call Stripe with an unsafe URL."); } } },
  });
  await assert.rejects(payments.checkout({ id: "user", email: "qa@example.test" }, { id: "ks3", name: "KS3", monthly: 100 }, "monthly"), { statusCode: 503 });
});

test("Checkout has a sandbox test button and success stays pending without server-confirmed access", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8").replace(/\nbootstrap\(\);\s*$/, "");
  const sandbox = {
    module: { exports: {} }, URLSearchParams, localStorage: { getItem: () => null },
    document: { querySelector: () => ({}), addEventListener() {} },
    window: { addEventListener() {} }, setTimeout() {},
  };
  vm.runInNewContext(`${source}\nmodule.exports = { state, renderCheckout, renderSuccess };`, sandbox);
  const view = sandbox.module.exports;
  view.state.subscriptionsEnabled = true;
  view.state.user = { id: "qa", role: "customer", name: "QA", email: "qa@example.test" };
  view.state.staging.stripeConfigured = true;
  view.state.staging.stripeMode = "test";
  view.state.plansReady = true;
  const html = view.renderCheckout(new URLSearchParams("plan=complete&billing=monthly"));
  assert.match(html, /Test Stripe checkout/);
  assert.match(html, /4242 4242 4242 4242/);
  assert.doesNotMatch(html, /name="(?:card|cvc|amount|price)"/);
  view.state.subscription = { status: "pending", currentPeriodEnd: new Date(Date.now() + 86400000).toISOString() };
  assert.match(view.renderSuccess(), /Confirming your subscription/);
  assert.doesNotMatch(view.renderSuccess(), /Your library is open/);
  view.state.subscription = null;
  view.state.staging.stripeMode = "live";
  assert.doesNotMatch(view.renderCheckout(new URLSearchParams("plan=complete")), /4242|sandbox testing/i);
});

test(".env is private, ignored by Git and absent from the public frontend", (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-ignore-proof-"));
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  execFileSync("git", ["init", "--quiet", directory]);
  fs.copyFileSync(path.join(__dirname, "..", ".gitignore"), path.join(directory, ".gitignore"));
  const ignored = execFileSync("git", ["-C", directory, "check-ignore", "--no-index", ".env", ".env.local", ".env.example"], { encoding: "utf8" }).trim().split("\n");
  assert.deepEqual(ignored, [".env", ".env.local"]);
  const example = require("dotenv").parse(fs.readFileSync(path.join(__dirname, "..", ".env.example")));
  for (const key of ["STRIPE_PUBLISHABLE_KEY", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"]) assert.equal(example[key], "");
  const privateEnv = path.join(directory, ".env");
  fs.writeFileSync(privateEnv, "STRIPE_SECRET_KEY=disposable-fixture-only\n", { mode: 0o600 });
  assert.equal(fs.statSync(privateEnv).mode & 0o777, 0o600);
  const app = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  assert.doesNotMatch(app, /STRIPE_SECRET_KEY|STRIPE_WEBHOOK_SECRET|sk_test_|sk_live_|whsec_/);
});

test("paid initial and renewal invoices are durable, immutable and deduplicated across webhook events", async (context) => {
  const f = await fixture(context);
  const first = paidInvoice();
  f.setCurrent({ ...f.current(), latest_invoice: first });
  assert.equal((await f.webhook(event("invoicefirst123"))).status, 200);
  assert.equal(f.store.read().invoices.length, 1);
  const snapshot = f.store.read().invoices[0];
  assert.equal(snapshot.amountPaid, 18000);
  assert.equal(snapshot.number, first.number);
  assert.equal(snapshot.testMode, true);
  assert.equal(snapshot.customerAddress.line1, "Test billing address");
  f.store.update((database) => { database.plans.find((plan) => plan.id === "complete").monthly = 1; });
  assert.equal((await f.webhook(event("invoiceanother123", "customer.subscription.updated", { id: "sub_fixture123" }))).status, 200);
  assert.equal(f.store.read().invoices.length, 1);
  f.setCurrent({ ...f.current(), latest_invoice: { ...first, amount_paid: 9900 } });
  assert.equal((await f.webhook(event("sameinvoice123"))).status, 200);
  assert.deepEqual(f.store.read().invoices[0], snapshot);
  const second = paidInvoice("in_renewal123", { amount_paid: 15000, subtotal: 18000, total: 15000,
    total_discount_amounts: [{ amount: 3000 }] });
  f.setCurrent({ ...f.current(), latest_invoice: second });
  assert.equal((await f.webhook(event("renewalinvoice123", "invoice.paid", second))).status, 200);
  assert.equal(f.store.read().invoices.length, 2);
  assert.equal(f.store.read().invoices[1].amountPaid, 15000);
  assert.equal(f.store.read().invoices[1].discount, 3000);
  f.setCurrent({ ...f.current(), latest_invoice: paidInvoice("in_failed123", { status: "open", amount_paid: 0 }), status: "past_due" });
  assert.equal((await f.webhook(event("failedinvoice123", "invoice.payment_failed", { parent: { subscription_details: { subscription: "sub_fixture123" } } }))).status, 200);
  assert.equal(f.store.read().invoices.length, 2);
});

test("late invoice.paid events archive the original payment, not only the subscription's newest invoice", async (context) => {
  const f = await fixture(context);
  const old = paidInvoice("in_old123", { amount_paid: 13000, total: 13000, subtotal: 13000 });
  const latest = paidInvoice("in_new123");
  f.addInvoice(old);
  f.setCurrent({ ...f.current(), latest_invoice: latest });
  assert.equal((await f.webhook(event("delayedinvoice123", "invoice.paid", old))).status, 200);
  const invoices = f.store.read().invoices;
  assert.equal(invoices.length, 2);
  assert.equal(invoices.find((invoice) => invoice.id === old.id).amountPaid, 13000);
  assert.equal(invoices.find((invoice) => invoice.id === latest.id).amountPaid, 18000);
});

test("invoice access requires its customer login but never requires an active subscription", async (context) => {
  const f = await fixture(context);
  f.setCurrent({ ...f.current(), latest_invoice: paidInvoice() });
  assert.equal((await f.webhook(event("privateinvoice123"))).status, 200);
  assert.equal((await f.request("/api/account/invoices")).status, 401);
  assert.equal((await f.request("/api/account/invoices/in_fixture123")).status, 401);
  const ownerLogin = await f.request("/api/auth/login", "POST", {
    email: process.env.STAGING_ADMIN_EMAIL, password: process.env.STAGING_ADMIN_PASSWORD,
  });
  const ownerCookie = ownerLogin.headers.get("set-cookie").split(";")[0];
  assert.equal((await f.request("/api/account/invoices", "GET", undefined, ownerCookie)).status, 403);
  const signup = await f.request("/api/auth/signup", "POST", {
    name: "Different Parent", email: "different-parent@example.test", password: "DifferentParentPassword!1",
  });
  assert.equal(signup.status, 201);
  const otherCookie = signup.headers.get("set-cookie").split(";")[0];
  assert.deepEqual((await (await f.request("/api/account/invoices", "GET", undefined, otherCookie)).json()).invoices, []);
  assert.equal((await f.request("/api/account/invoices/in_fixture123", "GET", undefined, otherCookie)).status, 404);
  f.store.update((database) => {
    database.subscriptions[0].status = "cancelled";
    database.subscriptions[0].currentPeriodEnd = new Date(Date.now() - 1000).toISOString();
    database.users.find((user) => user.id === "usr_parent").name = "New Name";
  });
  const detail = await f.request("/api/account/invoices/in_fixture123", "GET", undefined, f.cookie);
  assert.equal(detail.status, 200);
  assert.equal(detail.headers.get("cache-control"), "no-store");
  const invoice = (await detail.json()).invoice;
  assert.equal(invoice.customerName, "Test Parent");
  assert.equal(Object.hasOwn(invoice, "userId"), false);
  assert.equal(Object.hasOwn(invoice, "stripeSubscriptionId"), false);
  assert.equal((await f.request("/api/materials/1/content", "GET", undefined, f.cookie)).status, 403);
  const reopened = createStore(f.store.storagePath.replace(/materials$/, "db.json"), f.store.storagePath).read();
  assert.equal(reopened.invoices.length, 1);
});

test("customers cannot read each other's invoices by changing invoice IDs or ownership parameters in the URL", async (context) => {
  const f = await fixture(context);
  f.setCurrent({ ...f.current(), latest_invoice: paidInvoice("in_customer1") });
  assert.equal((await f.webhook(event("customer1invoice"))).status, 200);

  const signup = await f.request("/api/auth/signup", "POST", {
    name: "Second Parent", email: "second-parent@example.test", password: "SecondParentPassword!1",
  });
  assert.equal(signup.status, 201);
  const secondCookie = signup.headers.get("set-cookie").split(";")[0];
  const secondUser = (await signup.json()).user;
  const secondSubscription = {
    id: "sub_customer2", customer: "cus_customer2",
    metadata: { userId: secondUser.id, planId: "complete", billing: "monthly" },
  };
  f.store.update((database) => {
    assert.ok(savePaidInvoice(database, paidInvoice("in_customer2", {
      customer: secondSubscription.customer, customer_name: "Second Parent",
      customer_email: "second-parent@example.test",
      parent: { subscription_details: {
        subscription: secondSubscription.id, metadata: secondSubscription.metadata,
      } },
    }), secondSubscription));
  });
  const before = f.store.read();

  for (const [cookie, ownId, otherId, otherUserId, otherCustomerId] of [
    [f.cookie, "in_customer1", "in_customer2", secondUser.id, "cus_customer2"],
    [secondCookie, "in_customer2", "in_customer1", "usr_parent", "cus_fixture123"],
  ]) {
    assert.equal((await f.request(`/api/account/invoices/${ownId}`, "GET", undefined, cookie)).status, 200);
    for (const query of [
      "",
      `?userId=${encodeURIComponent(otherUserId)}`,
      `?customer=${otherCustomerId}&ownerId=${encodeURIComponent(otherUserId)}`,
    ]) {
      const denied = await f.request(`/api/account/invoices/${otherId}${query}`, "GET", undefined, cookie);
      assert.equal(denied.status, 404);
      assert.deepEqual(await denied.json(), { error: "This invoice was not found in your account." });
    }
    const missing = await f.request("/api/account/invoices/in_nonexistent123", "GET", undefined, cookie);
    assert.equal(missing.status, 404);
    assert.deepEqual(await missing.json(), { error: "This invoice was not found in your account." });
    const list = await f.request(`/api/account/invoices?userId=${encodeURIComponent(otherUserId)}&customer=${otherCustomerId}`, "GET", undefined, cookie);
    assert.equal(list.status, 200);
    assert.deepEqual((await list.json()).invoices.map((invoice) => invoice.id), [ownId]);
  }
  assert.deepEqual(f.store.read(), before);
});

test("historical invoice refresh backfills paid records using the signed-in customer's Stripe identity", async (context) => {
  const f = await fixture(context);
  f.store.update((database) => { database.users.find((user) => user.id === "usr_parent").stripeCustomerId = "cus_fixture123"; });
  f.addInvoice(paidInvoice("in_history123"));
  const route = "/api/account/invoices/sync";
  assert.equal((await f.request(route, "POST", {}, "")).status, 401);
  assert.equal((await f.request(route, "POST", { customer: "cus_another123" }, f.cookie)).status, 400);
  const sync = await f.request(route, "POST", {}, f.cookie);
  assert.equal(sync.status, 200);
  assert.equal((await sync.json()).invoices.length, 1);
  assert.deepEqual(f.calls.invoiceHistory, { customer: "cus_fixture123", status: "paid", limit: 100 });
  assert.equal((await f.request(route, "POST", {}, f.cookie)).status, 200);
  assert.equal(f.store.read().invoices.length, 1);
  assert.equal(f.store.read().subscriptions.length, 0); // History must not grant learning-material access.
  f.setError(new Error("PRIVATE_STRIPE_CUSTOMER_PAYLOAD"));
  const savedError = console.error;
  console.error = () => {};
  try { assert.equal((await f.request(route, "POST", {}, f.cookie)).status, 502); }
  finally { console.error = savedError; }
  assert.equal((await f.request("/api/account/invoices/in_history123", "GET", undefined, f.cookie)).status, 200);
});

test("invoice snapshots reject failed, unrelated or malformed payments and support zero-value paid invoices", () => {
  const subscription = { id: "sub_fixture123", customer: "cus_fixture123",
    metadata: { userId: "usr_parent", planId: "complete", billing: "monthly" } };
  const database = { users: [{ id: "usr_parent", role: "customer", name: "Parent", email: "parent@example.test" }],
    plans: [{ id: "complete", name: "Complete Library" }], invoices: [] };
  for (const overrides of [
    { status: "open" }, { status: "void" }, { customer: "cus_other123" },
    { currency: "<script>" }, { amount_paid: -1 }, { amount_paid: "18000" },
    { parent: { subscription_details: { subscription: "sub_other123" } } },
  ]) assert.equal(savePaidInvoice(database, paidInvoice("in_invalid123", overrides), subscription), null);
  assert.equal(database.invoices.length, 0);
  assert.equal(savePaidInvoice(database, paidInvoice("in_free123", { amount_paid: 0, total: 0, subtotal: 0 }), subscription).amountPaid, 0);
});

test("invoice history appears on expired dashboards and invoice pages escape billing details", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8").replace(/\nbootstrap\(\);\s*$/, "");
  const sandbox = {
    module: { exports: {} }, URLSearchParams, Intl, localStorage: { getItem: () => null },
    document: { querySelector: () => ({}), addEventListener() {} },
    window: { addEventListener() {} }, setTimeout() {},
  };
  vm.runInNewContext(`${source}\nmodule.exports = { state, renderLibrary, renderInvoice };`, sandbox);
  const view = sandbox.module.exports;
  view.state.user = { id: "qa", role: "customer", name: "Parent", email: "parent@example.test" };
  view.state.subscription = { status: "cancelled", currentPeriodEnd: new Date(Date.now() - 1000).toISOString() };
  view.state.invoices = [{ id: "in_saved123", number: "INV-123", planName: "Complete Library", currency: "myr",
    amountPaid: 18000, status: "paid", paidAt: new Date().toISOString(), testMode: true }];
  const dashboard = view.renderLibrary();
  assert.match(dashboard, /Invoices/);
  assert.match(dashboard, /View invoice/);
  assert.match(dashboard, /invoice\?id=in_saved123/);
  view.state.invoiceId = "in_saved123";
  view.state.invoice = { ...view.state.invoices[0], customerName: "<script>alert(1)</script>",
    customerEmail: "parent@example.test", sellerName: "IGCSE Library", profileBillingAddress: "Test address",
    subtotal: 18000, total: 18000, billing: "monthly", lines: [] };
  const invoice = view.renderInvoice(new URLSearchParams("id=in_saved123"));
  assert.match(invoice, /Print invoice/);
  assert.match(invoice, /&lt;script&gt;/);
  assert.doesNotMatch(invoice, /<script>/);
  assert.match(invoice, /no real money was charged/);
  assert.match(invoice, /not a MyInvois-validated e-invoice/);
});

test("invoice snapshots keep all line items when Stripe paginates the invoice", async (context) => {
  const f = await fixture(context);
  const invoice = paidInvoice("in_paged123");
  invoice.lines.has_more = true;
  invoice.lines.data.push({ description: "Second billing item", quantity: 1, amount: 0 });
  f.setCurrent({ ...f.current(), latest_invoice: invoice });
  assert.equal((await f.webhook(event("pagedinvoice123"))).status, 200);
  assert.equal(f.store.read().invoices[0].lines.length, 2);
});

test("switching customers clears invoice state and ignores the previous customer's pending request", async () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8").replace(/\nbootstrap\(\);\s*$/, "");
  let resolveFetch;
  const sandbox = {
    module: { exports: {} }, URLSearchParams, Intl, localStorage: { getItem: () => null },
    document: { querySelector: () => ({}), addEventListener() {} },
    window: { addEventListener() {} }, setTimeout() {},
    fetch: () => new Promise((resolve) => { resolveFetch = resolve; }),
  };
  vm.runInNewContext(`${source}\nmodule.exports = { state, loadInvoices, resetInvoices };`, sandbox);
  const view = sandbox.module.exports;
  view.state.user = { id: "parent_a", role: "customer" };
  view.state.invoice = { number: "PRIVATE_INVOICE_A" };
  const pending = view.loadInvoices();
  view.resetInvoices();
  view.state.user = { id: "parent_b", role: "customer" };
  resolveFetch({ ok: true, json: async () => ({ invoices: [{ number: "PRIVATE_INVOICE_A" }] }) });
  await pending;
  assert.equal(view.state.invoices, null);
  assert.equal(view.state.invoice, null);
  assert.equal(view.state.invoicesLoading, false);
});

test("ongoing subscriptions block every plan and billing frequency, even after paid access expires", async (context) => {
  const f = await fixture(context);
  for (const status of ["active", "trialing", "past_due", "unpaid", "paused", "pending", "incomplete"]) {
    f.store.update((database) => {
      database.subscriptions = [{
        id: "local_subscription", userId: "usr_parent", provider: "stripe",
        stripeSubscriptionId: "sub_fixture123", planId: "complete", billing: "monthly",
        status, currentPeriodEnd: new Date(Date.now() - 1000).toISOString(), cancelAtPeriodEnd: true,
      }];
    });
    for (const planId of ["complete", "ks3", "ks4"]) {
      for (const billing of ["monthly", "annual"]) {
        const denied = await f.request("/api/payments/create-checkout-session", "POST", { planId, billing }, f.cookie);
        assert.equal(denied.status, 409, `${status}: ${planId}/${billing}`);
      }
    }
    const account = await (await f.request("/api/account/subscription", "GET", undefined, f.cookie)).json();
    assert.equal(account.subscription.status, status);
    assert.equal(account.checkout, null);
  }
  assert.equal(f.calls.checkout.length, 0);
  assert.equal(f.store.read().checkoutAttempts.length, 0);
  assert.equal((await f.request("/api/materials/1/content", "GET", undefined, f.cookie)).status, 403);
});

test("scheduled cancellation and active owner-granted plans still block duplicate purchases", async (context) => {
  const f = await fixture(context);
  for (const provider of ["stripe", "admin"]) {
    f.store.update((database) => {
      database.subscriptions = [{ id: "local", userId: "usr_parent", provider, planId: "ks3", billing: "annual",
        status: "active", currentPeriodEnd: new Date(f.end * 1000).toISOString(), cancelAtPeriodEnd: true }];
    });
    assert.equal((await f.request("/api/payments/create-checkout-session", "POST", { planId: "ks4", billing: "monthly" }, f.cookie)).status, 409);
  }
  assert.equal(f.calls.checkout.length, 0);
});

test("fully cancelled and incomplete-expired subscriptions allow a new checkout", async (context) => {
  const f = await fixture(context);
  for (const status of ["cancelled", "incomplete_expired"]) {
    f.store.update((database) => {
      database.subscriptions = [{ id: "local", userId: "usr_parent", provider: "stripe", planId: "ks3", billing: "annual",
        status, currentPeriodEnd: new Date(Date.now() - 1000).toISOString() }];
    });
    assert.equal((await f.request("/api/payments/create-checkout-session", "POST", { planId: "ks4", billing: "monthly" }, f.cookie)).status, 200);
    assert.equal((await f.request("/api/payments/cancel-checkout-session", "POST", {}, f.cookie)).status, 200);
  }
  assert.equal(f.calls.checkout.length, 2);
});

test("Stripe's current subscriptions block checkout when the website's webhook record is stale", async (context) => {
  const f = await fixture(context);
  f.store.update((database) => { database.users.find((user) => user.id === "usr_parent").stripeCustomerId = "cus_fixture123"; });
  f.setSubscriptions([{ id: "sub_other123", status: "canceled" }, { id: "sub_fixture123", status: "unpaid" }]);
  assert.equal((await f.request("/api/payments/create-checkout-session", "POST", { planId: "complete", billing: "monthly" }, f.cookie)).status, 409);
  assert.deepEqual(f.calls.subscriptionLists[0], { customer: "cus_fixture123", status: "all", limit: 100 });
  assert.equal(f.calls.checkout.length, 0);
  f.setError(new Error("Stripe read failed"));
  assert.equal((await f.request("/api/payments/create-checkout-session", "POST", { planId: "complete", billing: "monthly" }, f.cookie)).status, 502);
  assert.equal(f.calls.checkout.length, 0);
  assert.equal(f.store.read().subscriptions.length, 0);
  assert.equal(f.store.read().invoices.length, 0);
});

test("unfinished checkout is reused, cannot switch plans, and is expired before replacement", async (context) => {
  const f = await fixture(context);
  const route = "/api/payments/create-checkout-session";
  const payload = { planId: "complete", billing: "monthly" };
  const first = await (await f.request(route, "POST", payload, f.cookie)).json();
  const again = await (await f.request(route, "POST", payload, f.cookie)).json();
  assert.deepEqual(again, first);
  assert.equal(f.calls.checkout.length, 1);
  assert.equal((await f.request(route, "POST", { planId: "ks3", billing: "annual" }, f.cookie)).status, 409);
  const account = await (await f.request("/api/account/subscription", "GET", undefined, f.cookie)).json();
  assert.deepEqual(account.checkout, { planId: "complete", billing: "monthly", status: "open" });
  assert.equal(account.subscription, null);
  assert.equal((await f.request("/api/payments/cancel-checkout-session", "POST", { customer: "cus_someoneelse" }, f.cookie)).status, 400);
  assert.equal((await f.request("/api/payments/cancel-checkout-session", "POST", {})).status, 401);
  assert.equal((await f.request("/api/payments/cancel-checkout-session", "POST", {}, f.cookie)).status, 200);
  assert.deepEqual(f.calls.expiredCheckouts, ["cs_test_fixture1"]);
  assert.equal((await f.request(route, "POST", { planId: "ks3", billing: "annual" }, f.cookie)).status, 200);
  assert.equal(f.calls.checkout.length, 2);
  assert.notEqual(f.calls.checkoutOptions[0].idempotencyKey, f.calls.checkoutOptions[1].idempotencyKey);
  assert.equal(f.store.read().invoices.length, 0);
});

test("complete checkout waits for a verified payment and cannot be cancelled or paid twice", async (context) => {
  const f = await fixture(context);
  const payload = { planId: "complete", billing: "monthly" };
  await f.request("/api/payments/create-checkout-session", "POST", payload, f.cookie);
  f.checkoutSessions.get("cs_test_fixture1").status = "complete";
  assert.equal((await f.request("/api/payments/create-checkout-session", "POST", payload, f.cookie)).status, 409);
  assert.equal((await f.request("/api/payments/cancel-checkout-session", "POST", {}, f.cookie)).status, 409);
  const account = await (await f.request("/api/account/subscription", "GET", undefined, f.cookie)).json();
  assert.equal(account.checkout.status, "complete");
  assert.equal(account.subscription, null);
  assert.equal(f.calls.checkout.length, 1);
  assert.equal(f.store.read().invoices.length, 0);
  assert.equal((await f.request("/api/materials/1/content", "GET", undefined, f.cookie)).status, 403);
  assert.equal((await f.webhook(event("checkoutconfirmed123"))).status, 200);
  assert.equal(f.store.read().checkoutAttempts[0].status, "fulfilled");
  assert.equal((await (await f.request("/api/account/subscription", "GET", undefined, f.cookie)).json()).checkout, null);
});

test("an unpaid completed checkout clears only when its verified subscription becomes terminal", async (context) => {
  const f = await fixture(context);
  const payload = { planId: "complete", billing: "monthly" };
  await f.request("/api/payments/create-checkout-session", "POST", payload, f.cookie);
  const checkout = f.checkoutSessions.get("cs_test_fixture1");
  checkout.status = "complete";
  f.setCurrent({ ...f.current(), status: "incomplete", latest_invoice: { id: "in_unpaid123", status: "open" } });
  assert.equal((await f.webhook(event("incompletecheckout123", "checkout.session.completed", {
    id: checkout.id, subscription: "sub_fixture123", metadata: checkout.metadata, client_reference_id: checkout.client_reference_id,
  }))).status, 200);
  assert.equal(f.store.read().checkoutAttempts[0].stripeSubscriptionId, "sub_fixture123");
  assert.equal((await f.request("/api/payments/create-checkout-session", "POST", payload, f.cookie)).status, 409);
  f.setCurrent({ ...f.current(), status: "incomplete_expired" });
  assert.equal((await f.webhook(event("incompleteexpired123", "customer.subscription.updated", { id: "sub_fixture123" }))).status, 200);
  assert.equal(f.store.read().checkoutAttempts[0].status, "fulfilled");
  assert.equal((await f.request("/api/payments/create-checkout-session", "POST", payload, f.cookie)).status, 200);
  assert.equal(f.store.read().invoices.length, 0);
});

test("webhook arriving during Checkout creation keeps the attempt fulfilled rather than reopening it", async (context) => {
  const f = await fixture(context);
  let release;
  f.setCheckoutWait(new Promise((resolve) => { release = resolve; }));
  const creating = f.request("/api/payments/create-checkout-session", "POST", { planId: "complete", billing: "monthly" }, f.cookie);
  while (!f.calls.checkout.length) await new Promise(setImmediate);
  assert.equal((await f.webhook(event("racepaid123"))).status, 200);
  assert.equal(f.store.read().checkoutAttempts[0].status, "fulfilled");
  release();
  assert.equal((await creating).status, 200);
  assert.equal(f.store.read().checkoutAttempts[0].status, "fulfilled");
  assert.equal((await f.request("/api/payments/create-checkout-session", "POST", { planId: "ks3", billing: "annual" }, f.cookie)).status, 409);
});

test("simultaneous checkout clicks create only one session and timeout retries keep the original key and price", async (context) => {
  const f = await fixture(context);
  const route = "/api/payments/create-checkout-session";
  const payload = { planId: "complete", billing: "monthly" };
  let release;
  f.setCheckoutWait(new Promise((resolve) => { release = resolve; }));
  const first = f.request(route, "POST", payload, f.cookie);
  while (!f.calls.checkout.length) await new Promise(setImmediate);
  assert.equal((await f.request(route, "POST", payload, f.cookie)).status, 409);
  release();
  assert.equal((await first).status, 200);
  assert.equal(f.calls.checkout.length, 1);
  await f.request("/api/payments/cancel-checkout-session", "POST", {}, f.cookie);
  f.setCheckoutWait(null);
  f.setError(new Error("Simulated timeout"));
  assert.equal((await f.request(route, "POST", payload, f.cookie)).status, 502);
  const failedKey = f.calls.checkoutOptions.at(-1).idempotencyKey;
  const price = f.calls.checkout.at(-1).line_items[0].price_data.unit_amount;
  f.store.update((database) => { database.plans.find((plan) => plan.id === "complete").monthly = 999; });
  f.setError(null);
  assert.equal((await f.request(route, "POST", payload, f.cookie)).status, 200);
  assert.equal(f.calls.checkoutOptions.at(-1).idempotencyKey, failedKey);
  assert.equal(f.calls.checkout.at(-1).line_items[0].price_data.unit_amount, price);
});

test("checkout sessions belong to their customer and uncertain old attempts fail closed", async (context) => {
  const f = await fixture(context);
  const route = "/api/payments/create-checkout-session";
  const payload = { planId: "complete", billing: "monthly" };
  await f.request(route, "POST", payload, f.cookie);
  f.checkoutSessions.get("cs_test_fixture1").metadata.userId = "someone_else";
  assert.equal((await f.request(route, "POST", payload, f.cookie)).status, 502);
  assert.equal((await f.request("/api/payments/cancel-checkout-session", "POST", {}, f.cookie)).status, 502);
  assert.equal(f.calls.expiredCheckouts.length, 0);
  f.store.update((database) => {
    const attempt = database.checkoutAttempts[0];
    delete attempt.sessionId;
    attempt.status = "creating";
    attempt.createdAt = new Date(Date.now() - 25 * 3600000).toISOString();
  });
  assert.equal((await f.request(route, "POST", payload, f.cookie)).status, 409);
  assert.equal((await f.request("/api/payments/cancel-checkout-session", "POST", {}, f.cookie)).status, 409);
  assert.equal(f.calls.checkout.length, 1);
});

function plansView(fetch = async () => ({ ok: true, json: async () => ({ subscription: null, checkout: null, subscriptionsEnabled: true }) })) {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8").replace(/\nbootstrap\(\);\s*$/, "");
  const sandbox = {
    module: { exports: {} }, URLSearchParams, Intl, location: { hash: "#/pricing" },
    localStorage: { getItem: () => null }, document: { querySelector: () => ({}), addEventListener() {} },
    window: { addEventListener() {} }, setTimeout() {}, fetch,
  };
  vm.runInNewContext(`${source}\nrender = () => {};\nmodule.exports = { state, renderPricing, renderCheckout, refreshPlanStatus, resetPlanStatus };`, sandbox);
  const view = sandbox.module.exports;
  view.state.subscriptionsEnabled = true;
  view.state.user = { id: "qa", role: "customer", name: "QA", email: "qa@example.test", stripeCustomerId: "cus_qa123" };
  view.state.plansReady = true;
  return view;
}

test("Plans identifies the current plan and billing, replaces purchases and blocks direct checkout URLs", () => {
  const view = plansView();
  for (const billing of ["monthly", "annual"]) {
    view.state.subscription = { provider: "stripe", planId: "ks3", billing, status: "active",
      currentPeriodEnd: new Date(Date.now() + 86400000).toISOString(), cancelAtPeriodEnd: false };
    const html = view.renderPricing();
    assert.match(html, /Your current plan/);
    assert.match(html, /current-plan/);
    assert.match(html, new RegExp(billing === "annual" ? "Yearly billing" : "Monthly billing"));
    assert.match(html, /Next renewal/);
    assert.match(html, /Open My Library/);
    assert.match(html, /Manage subscription/);
    assert.doesNotMatch(html, /data-action="select-plan"/);
    assert.doesNotMatch(view.renderCheckout(new URLSearchParams("plan=ks4&billing=annual")), /id="checkout-form"/);
  }
  view.state.subscription.cancelAtPeriodEnd = true;
  assert.match(view.renderPricing(), /Access until/);
  assert.match(view.renderPricing(), /Renewal is cancelled/);
  view.state.subscription.status = "past_due";
  view.state.subscription.currentPeriodEnd = new Date(Date.now() - 1000).toISOString();
  assert.match(view.renderPricing(), /Your payment needs attention/);
  assert.doesNotMatch(view.renderPricing(), /data-action="select-plan"/);
});

test("Plans permits new and ended customers but hides purchasing while checking, on errors or pending payments", () => {
  const view = plansView();
  assert.match(view.renderPricing(), /Choose KS3 Library/);
  view.state.plansReady = false;
  assert.match(view.renderPricing(), /Checking your access/);
  assert.match(view.renderPricing(), /data-plan="ks3" disabled/);
  assert.doesNotMatch(view.renderCheckout(new URLSearchParams("plan=ks3")), /id="checkout-form"/);
  view.state.plansError = "Check failed";
  assert.match(view.renderPricing(), /Check access again/);
  assert.match(view.renderPricing(), /data-plan="ks3" disabled/);
  view.state.plansReady = true;
  view.state.plansError = "";
  view.state.checkout = { planId: "complete", billing: "annual", status: "open" };
  assert.match(view.renderPricing(), /Continue checkout/);
  assert.match(view.renderPricing(), /Cancel checkout/);
  assert.match(view.renderPricing(), /Checkout already started/);
  view.state.checkout.status = "complete";
  assert.match(view.renderPricing(), /Waiting for payment confirmation/);
  assert.doesNotMatch(view.renderPricing(), /Continue checkout|Cancel checkout/);
  view.state.checkout = null;
  view.state.subscription = { provider: "stripe", status: "cancelled", currentPeriodEnd: new Date(Date.now() - 1000).toISOString() };
  assert.match(view.renderPricing(), /Choose KS3 Library/);
  assert.match(view.renderPricing(), /previous paid period ended/);
  view.state.user = null;
  view.state.plansReady = false;
  assert.match(view.renderPricing(), /Choose KS3 Library/);
});

test("Plans refreshes from the authenticated API and never accepts a previous customer's delayed response", async () => {
  let resolve;
  const view = plansView(() => new Promise((done) => { resolve = done; }));
  const pending = view.refreshPlanStatus();
  view.resetPlanStatus();
  view.state.user = { id: "different_customer", role: "customer" };
  resolve({ ok: true, json: async () => ({ subscription: { planId: "PRIVATE_CUSTOMER_PLAN" }, checkout: null }) });
  await pending;
  assert.equal(view.state.subscription, null);
  assert.equal(view.state.plansReady, false);
  const fresh = plansView(async () => ({ ok: true, json: async () => ({
    subscription: { provider: "stripe", planId: "complete", status: "active", billing: "annual",
      currentPeriodEnd: new Date(Date.now() + 86400000).toISOString() }, checkout: null,
  }) }));
  fresh.state.plansReady = false;
  await fresh.refreshPlanStatus();
  assert.equal(fresh.state.subscription.planId, "complete");
  assert.equal(fresh.state.billing, "annual");
  assert.equal(fresh.state.plansReady, true);
  const failed = plansView(async () => { throw new Error("Network failed"); });
  await failed.refreshPlanStatus();
  assert.equal(failed.state.plansReady, false);
  assert.match(failed.state.plansError, /Refresh before starting a payment/);
});
