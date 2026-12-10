require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Stripe = require("stripe");
const { createAppServer, createStore } = require("../server");
const { purgeCustomer } = require("../account-lifecycle");

// Only disposable accounts and an in-memory payment transport are used.
// Stripe's real signature verifier authenticates every simulated notification.
const env = {
  NODE_ENV: "test",
  STRIPE_SECRET_KEY: "sk_test_fixture123",
  STRIPE_PUBLISHABLE_KEY: "pk_test_fixture123",
  STRIPE_WEBHOOK_SECRET: "whsec_fixture123",
  PUBLIC_BASE_URL: "https://library.example.test",
};
const verifier = new Stripe(env.STRIPE_SECRET_KEY).webhooks;
const closureAt = "2026-12-10T08:00:00.000Z";
const customerId = "cus_accountWebhook";
const oldSubscriptionId = "sub_accountOld";
const newSubscriptionId = "sub_accountNew";

function paidInvoice(id, subscriptionId = oldSubscriptionId) {
  const now = Math.floor(Date.now() / 1000);
  return {
    id, number: `FIXTURE-${id}`, status: "paid", livemode: false,
    customer: customerId, customer_name: "Fixture Parent",
    customer_email: process.env.STAGING_CUSTOMER_EMAIL,
    parent: { subscription_details: {
      subscription: subscriptionId,
      metadata: { userId: "usr_parent", planId: "ks3", billing: "monthly" },
    } },
    currency: "myr", subtotal: 10000, total: 10000, amount_paid: 10000,
    created: now, status_transitions: { paid_at: now },
    lines: { data: [{
      description: "KS3 Library", quantity: 1, amount: 10000,
      period: { start: now, end: now + 30 * 86400 },
    }] },
  };
}

function remoteSubscription(id = oldSubscriptionId, invoiceId = "in_accountOld") {
  const invoice = paidInvoice(invoiceId, id);
  return {
    id, customer: customerId, status: "active",
    metadata: { userId: "usr_parent", planId: "ks3", billing: "monthly" },
    items: { data: [{ current_period_end: invoice.lines.data[0].period.end }] },
    latest_invoice: invoice, cancel_at_period_end: false,
  };
}

function event(id, type, object) {
  return {
    id: `evt_${id}`, type, livemode: false,
    created: Math.floor(Date.now() / 1000), data: { object },
  };
}

function cookie(response) {
  return response.headers.getSetCookie()
    .find((value) => value.startsWith("igcse_session="))?.split(";")[0] || "";
}

async function fixture(context) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-account-webhooks-"));
  const dbPath = path.join(directory, "accounts.json");
  const storagePath = path.join(directory, "materials");
  const store = createStore(dbPath, storagePath);
  const subscriptions = new Map([[oldSubscriptionId, remoteSubscription()]]);
  const checkoutSessions = new Map();
  const calls = { cancel: [], list: [], retrieve: [] };
  const control = { failCancel: false };
  store.update((database) => {
    database.subscriptionsEnabled = true;
    database.users.find((user) => user.id === "usr_parent").stripeCustomerId = customerId;
    database.subscriptions.push({
      id: "local_old", userId: "usr_parent", provider: "stripe",
      stripeSubscriptionId: oldSubscriptionId, planId: "ks3", billing: "monthly",
      status: "cancelled", currentPeriodEnd: closureAt,
      cancelAtPeriodEnd: false, accountClosureCancelledAt: closureAt,
      createdAt: "2026-12-01T00:00:00.000Z",
    });
  });
  const client = {
    webhooks: verifier,
    subscriptions: {
      async retrieve(id) {
        calls.retrieve.push(id);
        if (!subscriptions.has(id)) throw new Error("Unexpected fixture subscription.");
        return structuredClone(subscriptions.get(id));
      },
      list(details) {
        calls.list.push(details);
        return { async *[Symbol.asyncIterator]() {
          for (const subscription of subscriptions.values()) {
            if (subscription.customer === details.customer) yield structuredClone(subscription);
          }
        } };
      },
      async cancel(id, options) {
        calls.cancel.push({ id, options });
        if (control.failCancel) throw new Error("PRIVATE_PROVIDER_FAILURE");
        const subscription = { ...subscriptions.get(id), status: "canceled" };
        subscriptions.set(id, subscription);
        return structuredClone(subscription);
      },
    },
    checkout: { sessions: {
      async retrieve(id) {
        if (!checkoutSessions.has(id)) throw new Error("Unexpected fixture checkout.");
        return structuredClone(checkoutSessions.get(id));
      },
    } },
    invoices: {
      async retrieve(id) {
        for (const subscription of subscriptions.values()) {
          if (subscription.latest_invoice?.id === id) return structuredClone(subscription.latest_invoice);
        }
        throw new Error("Unexpected fixture invoice.");
      },
      list() { return { async *[Symbol.asyncIterator]() {} }; },
    },
  };
  const server = createAppServer({
    dbPath, storagePath, stripeEnv: env, stripeClient: client,
    accountWorker: false, emailWorker: false,
    accountNow: () => Date.parse(closureAt),
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (route, method = "GET", body, session = "") => fetch(base + route, {
    method,
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(session ? { Cookie: session } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const webhook = (notification) => {
    const body = JSON.stringify(notification);
    return fetch(base + "/api/webhooks/stripe", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "stripe-signature": verifier.generateTestHeaderString({
          payload: body, secret: env.STRIPE_WEBHOOK_SECRET,
        }),
      },
      body,
    });
  };
  const login = async () => {
    const response = await request("/api/auth/login", "POST", {
      email: process.env.STAGING_CUSTOMER_EMAIL,
      password: process.env.STAGING_CUSTOMER_PASSWORD,
    });
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
    return cookie(response);
  };
  const markInactive = () => store.update((database) => {
    Object.assign(database.users.find((user) => user.id === "usr_parent"), {
      accountStatus: "deactivated", deactivatedAt: closureAt,
      accountStatusUpdatedAt: closureAt, billingCancellationPending: false,
    });
  });
  const deleteAccount = () => store.update((database) => {
    const previous = database.users.find((user) => user.id === "usr_parent");
    const replacement = structuredClone(previous);
    Object.assign(previous, {
      accountStatus: "pending_deletion", deletionRequestedAt: closureAt,
      deleteAfter: "2027-02-08T08:00:00.000Z", billingCancellationPending: false,
    });
    purgeCustomer(database, previous.id, { now: Date.parse(closureAt) });
    return replacement;
  });
  return {
    store, subscriptions, checkoutSessions, calls, control, request, webhook,
    login, markInactive, deleteAccount,
  };
}

test("a late active subscription webhook cancels remote billing and preserves the inactive entitlement", async (context) => {
  const f = await fixture(context);
  f.markInactive();
  const notification = event("accountInactive", "customer.subscription.updated",
    { id: oldSubscriptionId });
  assert.equal((await f.webhook(notification)).status, 200);
  assert.deepEqual(f.calls.cancel, [{
    id: oldSubscriptionId, options: { invoice_now: false, prorate: false },
  }]);
  const database = f.store.read();
  const user = database.users.find((item) => item.id === "usr_parent");
  const local = database.subscriptions.find((item) => item.stripeSubscriptionId === oldSubscriptionId);
  assert.equal(user.accountStatus, "deactivated");
  assert.equal(user.billingCancellationPending, false);
  assert.equal(local.status, "cancelled");
  assert.equal(local.currentPeriodEnd, closureAt);
  assert.equal(local.accountClosureCancelledAt, closureAt);
  assert.equal(local.lastPaidInvoiceId, "in_accountOld");
  assert.equal(database.invoices[0].userId, "usr_parent");
  assert.ok(database.webhookEvents.some((item) => item.id === notification.id));
  assert.equal(f.subscriptions.get(oldSubscriptionId).status, "canceled");
  // A retried notification must be acknowledged without creating another invoice.
  assert.equal((await f.webhook(notification)).status, 200);
  assert.equal(f.calls.cancel.length, 1);
  assert.equal(f.store.read().invoices.length, 1);
});

test("cancellation failure leaves the signed notification retryable and the account restricted", async (context) => {
  const f = await fixture(context);
  f.markInactive();
  f.control.failCancel = true;
  const notification = event("accountCancellationRetry", "invoice.paid",
    paidInvoice("in_accountOld"));
  const failed = await f.webhook(notification);
  assert.equal(failed.status, 503);
  const response = JSON.stringify(await failed.json());
  assert.ok(!response.includes("PRIVATE_PROVIDER_FAILURE"));
  let database = f.store.read();
  assert.ok(!database.webhookEvents.some((item) => item.id === notification.id));
  assert.equal(database.invoices.length, 0);
  let user = database.users.find((item) => item.id === "usr_parent");
  assert.equal(user.accountStatus, "deactivating");
  assert.equal(user.billingCancellationPending, true);
  assert.equal(database.subscriptions[0].status, "cancelled");
  f.control.failCancel = false;
  assert.equal((await f.webhook(notification)).status, 200);
  database = f.store.read();
  user = database.users.find((item) => item.id === "usr_parent");
  assert.equal(user.accountStatus, "deactivated");
  assert.equal(user.billingCancellationPending, false);
  assert.equal(database.invoices[0].userId, "usr_parent");
  assert.equal(database.webhookEvents.filter((item) => item.id === notification.id).length, 1);
});

test("a reactivated customer keeps the new subscription when an old closed subscription sends a late event", async (context) => {
  const f = await fixture(context);
  const fresh = remoteSubscription(newSubscriptionId, "in_accountNew");
  f.subscriptions.set(newSubscriptionId, fresh);
  f.store.update((database) => {
    Object.assign(database.users.find((item) => item.id === "usr_parent"), {
      accountStatus: "active", reactivatedAt: "2026-12-10T09:00:00.000Z",
    });
    database.subscriptions.push({
      id: "local_new", userId: "usr_parent", provider: "stripe",
      stripeSubscriptionId: newSubscriptionId, planId: "ks3", billing: "monthly",
      status: "active", cancelAtPeriodEnd: false,
      currentPeriodEnd: new Date(fresh.items.data[0].current_period_end * 1000).toISOString(),
    });
  });
  const before = structuredClone(f.store.read().subscriptions.find((item) => item.id === "local_new"));
  assert.equal((await f.webhook(event("accountReactivatedOld", "invoice.paid",
    paidInvoice("in_accountOld")))).status, 200);
  assert.deepEqual(f.calls.cancel.map((item) => item.id), [oldSubscriptionId]);
  assert.equal(f.calls.list.length, 0, "Only the known old subscription should be queried and cancelled.");
  assert.equal(f.subscriptions.get(newSubscriptionId).status, "active");
  const database = f.store.read();
  assert.deepEqual(database.subscriptions.find((item) => item.id === "local_new"), before);
  assert.equal(database.subscriptions.find((item) => item.id === "local_old").status, "cancelled");
  assert.equal(database.users.find((item) => item.id === "usr_parent").accountStatus, "active");
});

test("a deleted account's late subscription event cancels billing without recreating its login", async (context) => {
  const f = await fixture(context);
  f.deleteAccount();
  const before = f.store.read().users.map((item) => item.id);
  assert.equal((await f.webhook(event("accountDeletedOld", "customer.subscription.updated",
    { id: oldSubscriptionId }))).status, 200);
  const database = f.store.read();
  assert.deepEqual(database.users.map((item) => item.id), before);
  assert.equal(database.deletedCustomers[0].userId, "usr_parent");
  assert.equal(database.subscriptions.find((item) => item.id === "local_old").status, "cancelled");
  assert.equal(database.invoices[0].userId, "usr_parent");
  assert.deepEqual(f.calls.cancel.map((item) => item.id), [oldSubscriptionId]);
  assert.equal(f.subscriptions.get(oldSubscriptionId).status, "canceled");
});

test("late chapter and invoice payments retain deleted financial ownership and grant nothing to a same-email signup", async (context) => {
  const f = await fixture(context);
  const resource = f.store.read().resources[0];
  f.store.update((database) => {
    database.chapterOrders.push({
      id: "chapter_accountOld", userId: "usr_parent", status: "expired",
      sessionId: "cs_accountOld", total: 1000, currency: "myr",
      customer: { id: "usr_parent", email: process.env.STAGING_CUSTOMER_EMAIL, stripeCustomerId: customerId },
      items: [{
        id: resource.id, title: resource.title, stage: resource.stage,
        year: resource.year, subject: resource.subject, unitAmount: 1000,
      }],
      accountClosureAt: closureAt, createdAt: closureAt,
    });
  });
  const replacement = f.deleteAccount();
  f.store.update((database) => {
    database.users.push({
      ...replacement, id: "usr_replacement", stripeCustomerId: null,
      accountStatus: "active", createdAt: "2026-12-10T09:00:00.000Z",
    });
  });
  const session = await f.login();
  f.checkoutSessions.set("cs_accountOld", {
    id: "cs_accountOld", mode: "payment", status: "complete", payment_status: "paid",
    livemode: false, customer: customerId, currency: "myr", amount_total: 1000,
    client_reference_id: "usr_parent",
    metadata: { purpose: "chapters", orderId: "chapter_accountOld", userId: "usr_parent" },
    payment_intent: { id: "pi_accountOld", latest_charge: { id: "ch_accountOld", refunded: false } },
    customer_details: { name: "Fixture Parent", email: process.env.STAGING_CUSTOMER_EMAIL },
  });
  assert.equal((await f.webhook(event("deletedChapter", "checkout.session.completed", {
    id: "cs_accountOld", metadata: { purpose: "chapters" },
  }))).status, 200);
  assert.equal((await f.webhook(event("deletedInvoice", "invoice.paid",
    paidInvoice("in_accountOld")))).status, 200);
  const database = f.store.read();
  assert.ok(!database.users.some((user) => user.id === "usr_parent"));
  assert.equal(database.chapterOrders[0].status, "paid");
  assert.equal(database.chapterOrders[0].userId, "usr_parent");
  assert.equal(database.invoices.length, 2);
  assert.ok(database.invoices.every((invoice) => invoice.userId === "usr_parent"));
  const invoices = await f.request("/api/account/invoices", "GET", undefined, session);
  assert.equal(invoices.status, 200);
  assert.deepEqual((await invoices.json()).invoices, []);
  for (const invoice of database.invoices) {
    assert.equal((await f.request(`/api/account/invoices/${invoice.id}`, "GET", undefined, session)).status, 404);
  }
  const chapters = await f.request("/api/account/chapters", "GET", undefined, session);
  assert.equal(chapters.status, 200);
  assert.deepEqual((await chapters.json()).chapters.resourceIds, []);
  const current = f.store.read().users.find((user) => user.id === "usr_replacement");
  assert.equal(current.stripeCustomerId, null);
  assert.equal(current.accountStatus, "active");
});
