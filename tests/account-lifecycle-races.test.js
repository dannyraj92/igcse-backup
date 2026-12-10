require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createAppServer, createStore } = require("../server");

const stripeEnv = {
  NODE_ENV: "test", STRIPE_SECRET_KEY: "sk_test_fixture123",
  STRIPE_PUBLISHABLE_KEY: "pk_test_fixture123", STRIPE_WEBHOOK_SECRET: "whsec_fixture123",
  PUBLIC_BASE_URL: "https://library.example.test",
};
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};
const cookie = (response) => response.headers.getSetCookie()
  .find((value) => value.startsWith("igcse_session="))?.split(";")[0];

async function setup(context, options = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-account-races-"));
  const dbPath = path.join(directory, "accounts.json"), storagePath = path.join(directory, "pdfs");
  const store = createStore(dbPath, storagePath);
  const sessions = new Map(), subscriptions = new Map();
  const calls = { expire: [], cancel: [] };
  const entered = deferred(), release = deferred();
  const sdk = {
    checkout: { sessions: {
      async create(details) {
        entered.resolve();
        if (options.pauseCheckout) await release.promise;
        const session = { id: "cs_raceFixture", status: "open", mode: details.mode,
          client_reference_id: details.client_reference_id, metadata: details.metadata,
          url: "https://checkout.stripe.com/c/pay/cs_raceFixture" };
        sessions.set(session.id, session);
        return session;
      },
      async retrieve(id) { return structuredClone(sessions.get(id)); },
      async expire(id) {
        calls.expire.push(id);
        const session = sessions.get(id);
        session.status = "expired"; session.url = null;
        return structuredClone(session);
      },
    } },
    subscriptions: {
      async retrieve(id) { return structuredClone(subscriptions.get(id)); },
      list({ customer }) { return { async *[Symbol.asyncIterator]() {
        for (const subscription of subscriptions.values()) {
          if (subscription.customer === customer) yield structuredClone(subscription);
        }
      } }; },
      async cancel(id) {
        calls.cancel.push(id);
        const subscription = subscriptions.get(id);
        subscription.status = "canceled";
        return structuredClone(subscription);
      },
    },
  };
  store.update((database) => {
    database.subscriptionsEnabled = true;
    const resource = database.resources[0];
    Object.assign(resource, { chapterEnabled: true, chapterPrice: 10, published: true, storedFile: "fixture.pdf" });
  });
  const server = createAppServer({
    dbPath, storagePath, stripeEnv, stripeClient: sdk, googleEnv: {},
    emailWorker: false, accountWorker: false, ...options.server,
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    release.resolve();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (route, body, session) => fetch(base + route, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", ...(session ? { Cookie: session } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const login = await request("/api/auth/login", {
    email: process.env.STAGING_CUSTOMER_EMAIL, password: process.env.STAGING_CUSTOMER_PASSWORD,
  });
  assert.equal(login.status, 200);
  const session = cookie(login);
  return { store, sessions, subscriptions, calls, entered, release, server,
    request: (route, body) => request(route, body, session) };
}

for (const kind of ["subscription", "chapter"]) {
  test(`deactivation during ${kind} checkout creation withholds the URL and expires the new session`, async (context) => {
    const f = await setup(context, { pauseCheckout: true });
    const resource = f.store.read().resources[0];
    const buying = kind === "subscription"
      ? f.request("/api/payments/create-checkout-session", { planId: "ks3", billing: "monthly" })
      : f.request("/api/payments/chapters/checkout", {
        resourceIds: [resource.id], quote: [{ id: resource.id, unitAmount: 1000 }],
      });
    await f.entered.promise;
    const closure = await f.request("/api/account/deactivate", { confirmation: "DEACTIVATE" });
    assert.equal(closure.status, 202);
    assert.equal((await closure.json()).billingCancellationPending, true);
    f.release.resolve();
    const checkout = await buying;
    assert.ok([401, 403].includes(checkout.status));
    assert.equal((await checkout.json()).url, undefined);
    for (let attempt = 0; attempt < 100; attempt++) {
      if (!f.store.read().users.find((user) => user.id === "usr_parent").billingCancellationPending) break;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal(f.store.read().users.find((user) => user.id === "usr_parent").accountStatus, "deactivated");
    assert.deepEqual(f.calls.expire, ["cs_raceFixture"]);
  });
}

test("closure discovers and cancels a completed subscription before its first webhook", async (context) => {
  const f = await setup(context);
  const response = await f.request("/api/payments/create-checkout-session", { planId: "ks3", billing: "monthly" });
  assert.equal(response.status, 200);
  Object.assign(f.sessions.get("cs_raceFixture"), {
    status: "complete", customer: "cus_lateFixture", subscription: "sub_lateFixture",
  });
  f.subscriptions.set("sub_lateFixture", {
    id: "sub_lateFixture", customer: "cus_lateFixture", status: "active",
    metadata: { userId: "usr_parent", planId: "ks3", billing: "monthly" },
  });
  assert.equal(f.store.read().users.find((user) => user.id === "usr_parent").stripeCustomerId, null);
  const closed = await f.request("/api/account/deactivate", { confirmation: "DEACTIVATE" });
  assert.equal(closed.status, 200);
  assert.deepEqual(f.calls.cancel, ["sub_lateFixture"]);
  const database = f.store.read();
  const account = database.users.find((user) => user.id === "usr_parent");
  assert.equal(account.accountStatus, "deactivated");
  assert.equal(account.stripeCustomerId, "cus_lateFixture");
  assert.equal(database.checkoutAttempts[0].stripeSubscriptionId, "sub_lateFixture");
  assert.ok(database.checkoutAttempts[0].accountClosureAt);
});

test("a completed checkout with unverifiable subscription bindings cannot finish account closure", async (context) => {
  const f = await setup(context);
  await f.request("/api/payments/create-checkout-session", { planId: "ks3", billing: "monthly" });
  Object.assign(f.sessions.get("cs_raceFixture"), { status: "complete", customer: null, subscription: null });
  const response = await f.request("/api/account/delete", { confirmation: "DELETE" });
  assert.equal(response.status, 202);
  const account = f.store.read().users.find((user) => user.id === "usr_parent");
  assert.equal(account.accountStatus, "deletion_pending_billing");
  assert.equal(account.billingCancellationPending, true);
  assert.deepEqual(f.calls.cancel, []);
});

test("full PDF content is withheld if deactivation happens during rendering", async (context) => {
  const rendering = deferred(), release = deferred();
  const f = await setup(context, { server: { renderPdfPage: async () => {
    rendering.resolve();
    await release.promise;
    return { image: "PRIVATE_FULL_PAGE", pageNumber: 3 };
  } } });
  context.after(() => release.resolve());
  const resource = f.store.update((database) => {
    const item = database.resources[0];
    item.storedFile = "fixture.pdf";
    database.chapterOrders.push({
      id: "order_pdfFixture", userId: "usr_parent", status: "paid", items: [{ id: item.id }],
    });
    return item;
  });
  const pending = f.request(`/api/materials/${resource.id}/pages/3`);
  await rendering.promise;
  assert.equal((await f.request("/api/account/deactivate", { confirmation: "DEACTIVATE" })).status, 200);
  release.resolve();
  const response = await pending;
  assert.equal(response.status, 409);
  assert.ok(!JSON.stringify(await response.json()).includes("PRIVATE_FULL_PAGE"));
});
