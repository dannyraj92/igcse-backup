require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { createAppServer, createStore } = require("../server");
const validation = require("../site-validation");

async function fixture(context) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-sales-mode-"));
  const dbPath = path.join(directory, "db.json"), storagePath = path.join(directory, "pdfs");
  const store = createStore(dbPath, storagePath);
  const server = createAppServer({ dbPath, storagePath, emailWorker: false });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (route, method = "GET", body, cookie = "", origin) => fetch(base + route, {
    method, headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(cookie ? { Cookie: cookie } : {}), ...(origin ? { Origin: origin } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const login = async (owner) => (await request("/api/auth/login", "POST", {
    email: process.env[owner ? "STAGING_ADMIN_EMAIL" : "STAGING_CUSTOMER_EMAIL"],
    password: process.env[owner ? "STAGING_ADMIN_PASSWORD" : "STAGING_CUSTOMER_PASSWORD"],
  })).headers.get("set-cookie").split(";")[0];
  return { store, dbPath, storagePath, request, owner: await login(true), customer: await login(false) };
}

test("individual sales are the default; migration adds only the sales flag and keeps an explicit owner choice", async (context) => {
  const f = await fixture(context);
  assert.equal(f.store.read().subscriptionsEnabled, false);
  const older = f.store.read();
  delete older.subscriptionsEnabled;
  fs.writeFileSync(f.dbPath, JSON.stringify(older));
  const migrated = createStore(f.dbPath, f.storagePath).read();
  assert.equal(migrated.subscriptionsEnabled, false);
  delete migrated.subscriptionsEnabled;
  assert.deepEqual(migrated, older);
  f.store.update((database) => { database.subscriptionsEnabled = true; });
  assert.equal(createStore(f.dbPath, f.storagePath).read().subscriptionsEnabled, true);
  f.store.update((database) => { database.subscriptionsEnabled = "true"; });
  assert.equal(createStore(f.dbPath, f.storagePath).read().subscriptionsEnabled, false);
});

test("only owners can save a boolean sales mode; invalid or cross-site requests cannot change it", async (context) => {
  const f = await fixture(context), route = "/api/admin/subscription-sales";
  const before = f.store.read();
  assert.equal((await f.request(route, "PUT", { enabled: true })).status, 401);
  assert.equal((await f.request(route, "PUT", { enabled: true }, f.customer)).status, 403);
  f.store.update((database) => { database.users.find((user) => user.role === "customer").role = "tutor"; });
  assert.equal((await f.request(route, "PUT", { enabled: true }, f.customer)).status, 403);
  f.store.update((database) => { database.users.find((user) => user.role === "tutor").role = "customer"; });
  assert.equal((await f.request(route, "PUT", { enabled: true }, f.owner, "https://other.example.test")).status, 403);
  for (const body of [null, [], {}, { enabled: "true" }, { enabled: 1 }, { enabled: false, price: 1 }]) {
    assert.equal((await f.request(route, "PUT", body, f.owner)).status, 400);
  }
  assert.deepEqual(f.store.read(), before);
});

test("saving the mode persists, updates public state and preserves accounts, financial records and prices", async (context) => {
  const f = await fixture(context), before = f.store.read();
  for (const enabled of [true, false]) {
    const response = await f.request("/api/admin/subscription-sales", "PUT", { enabled }, f.owner);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).subscriptionsEnabled, enabled);
    for (const [route, cookie] of [
      ["/api/status", ""], ["/api/catalog", ""], ["/api/account/subscription", f.customer], ["/api/admin/data", f.owner],
    ]) {
      assert.equal((await (await f.request(route, "GET", undefined, cookie)).json()).subscriptionsEnabled, enabled);
    }
    const after = createStore(f.dbPath, f.storagePath).read();
    for (const key of ["users", "plans", "subscriptions", "resources", "chapterOrders", "invoices", "checkoutAttempts", "commissionSales", "tutors"]) {
      assert.deepEqual(after[key], before[key], key);
    }
    assert.equal(after.annualDiscountPercent, before.annualDiscountPercent);
  }
  assert.equal(f.store.read().activity.length, before.activity.length + 2);
});

test("a failed save rolls back the mode and audit entry atomically", async (context) => {
  const f = await fixture(context), before = f.store.read();
  const original = fs.renameSync;
  fs.renameSync = (source, target) => {
    if (target === f.dbPath) throw new Error("Simulated sales mode save failure");
    return original(source, target);
  };
  try {
    assert.equal((await f.request("/api/admin/subscription-sales", "PUT", { enabled: true }, f.owner)).status, 500);
  } finally { fs.renameSync = original; }
  assert.deepEqual(f.store.read(), before);
});

test("disabled mode blocks direct subscription and staging activation requests, but owner can re-enable", async (context) => {
  const f = await fixture(context), payload = { planId: "ks3", billing: "monthly" };
  for (const route of ["/api/payments/create-checkout-session", "/api/staging/activate-subscription"]) {
    const response = await f.request(route, "POST", payload, f.customer);
    assert.equal(response.status, 403);
    assert.equal((await response.json()).code, "SUBSCRIPTIONS_DISABLED");
  }
  assert.equal(f.store.read().subscriptions.length, 0);
  assert.equal(f.store.read().checkoutAttempts.length, 0);
  await f.request("/api/admin/subscription-sales", "PUT", { enabled: true }, f.owner);
  assert.equal((await f.request("/api/staging/activate-subscription", "POST", payload, f.customer)).status, 201);
  const paidAccess = f.store.read().subscriptions;
  await f.request("/api/admin/subscription-sales", "PUT", { enabled: false }, f.owner);
  assert.deepEqual(f.store.read().subscriptions, paidAccess);
  assert.equal((await f.request("/api/materials/1/content", "GET", undefined, f.customer)).status, 200);
  assert.equal((await f.request("/api/account/cancel", "POST", {}, f.customer)).status, 200);
});

function ui(hash = "#/pricing") {
  const elements = new Map(), events = {}, calls = [];
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8").replace(/\nbootstrap\(\);\s*$/, "");
  const location = { hash }, sandbox = {
    module: { exports: {} }, URLSearchParams, location, setTimeout() {},
    document: { querySelector(selector) { if (!elements.has(selector)) elements.set(selector, {}); return elements.get(selector); },
      addEventListener(name, listener) { (events[name] ||= []).push(listener); } },
    window: { SiteValidation: validation, addEventListener() {} },
    history: { state: null, replaceState(state, title, url) { location.hash = url; } },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    FormData: class { constructor(form) { this.form = form; } has(key) { return Boolean(this.form.values[key]); } },
  };
  vm.runInNewContext(`${source}; render = () => {}; showToast = () => {};
    module.exports = { state, loadCatalog, renderHeader, renderFooter, renderHome, renderPricing, renderMaterials,
      renderTrials, renderSampleMaterials, renderCheckout, renderLibrary, renderAdminSection, syncMaterialFilters,
      setApi(fn) { api = fn; }, setResources(value) { resources = value; } };`, sandbox);
  return { view: sandbox.module.exports, location, elements, events, calls };
}
const chapter = { id: 1, title: "Chapter 5 — Fractions", topic: "Fractions", description: "Guided practice",
  subject: "Mathematics", stage: "KS3", year: "Year 7", type: "Worksheet", hasPdf: true, chapterEnabled: true, chapterPrice: 15 };

test("purchase-first pages omit subscription offers and discounts, show year groups and use purchase copy", () => {
  const f = ui(), view = f.view;
  view.setResources([chapter]);
  view.renderHeader();
  view.renderFooter();
  assert.match(f.elements.get("#site-header").innerHTML, />Buy materials<\/a>/);
  assert.match(f.elements.get("#site-footer").innerHTML, />Buy materials<\/a>/);
  assert.doesNotMatch(view.renderHome(), /promo-strip|Subscribe annually|View plans/);
  const pricing = view.renderPricing(new URLSearchParams());
  assert.match(pricing, /Buy the materials you need/);
  assert.match(pricing, /Year 7<span>1 chapter/);
  assert.match(pricing, /RM\s*15\.00/);
  assert.match(pricing, /no recurring charge/);
  assert.doesNotMatch(pricing, /plan-card|billing-switch|Subscribe|per month|choose a subscription/i);
  const materials = view.renderMaterials(new URLSearchParams("stage=KS3&subject=Mathematics"));
  assert.match(materials, /Buy individual materials/);
  assert.match(materials, /RM\s*15\.00/);
  assert.match(materials, /data-action="add-to-cart" data-resource="1"/);
  assert.doesNotMatch(materials, /Access the full library|data-action="select-plan"/);
  assert.doesNotMatch(view.renderSampleMaterials(), /Subscribe/);
  assert.doesNotMatch(view.renderTrials(), /Included in KS4|Compare plans/);
  assert.doesNotMatch(view.renderCheckout(new URLSearchParams("plan=ks3")), /checkout-form|4242/);
  view.state.user = { id: "parent", role: "customer", name: "Parent", email: "parent@fixture.example.test" };
  view.state.plansReady = true;
  view.state.invoices = [];
  assert.doesNotMatch(view.renderLibrary(), /No active subscription|Compare plans|Choose a plan/);
  assert.match(view.renderLibrary(), /Buy materials/);
});

test("the purchase-first page supports filters, focused material links and clears focus when filters change", () => {
  const f = ui("#/pricing?material=1"), view = f.view;
  view.setResources([chapter, { ...chapter, id: 2, year: "Year 10", stage: "KS4", title: "Quadratics" }]);
  assert.doesNotMatch(view.renderPricing(new URLSearchParams("material=1")), /data-chapter-material="2"/);
  view.state.filters = { stage: "KS4", year: "Year 10", subject: "Mathematics", query: "" };
  view.syncMaterialFilters();
  assert.equal(f.location.hash.includes("material="), false);
  assert.equal(new URLSearchParams(f.location.hash.split("?")[1]).get("year"), "Year 10");
  const html = view.renderPricing(new URLSearchParams(f.location.hash.split("?")[1]));
  assert.match(html, /data-chapter-material="2"/);
  assert.doesNotMatch(html, /data-chapter-material="1"/);
});

test("re-enabling subscriptions restores plan cards and annual promotions without hiding one-time purchases", () => {
  const { view } = ui();
  view.state.subscriptionsEnabled = true;
  assert.equal((view.renderPricing().match(/class="plan-card /g) || []).length, 3);
  assert.match(view.renderPricing(), /Buy individual chapters/);
  assert.match(view.renderHome(), /Subscribe annually and save 10%/);
});

test("existing subscribers keep access and management while off; pending subscription checkouts cannot resume", () => {
  const { view } = ui();
  view.setResources([chapter]);
  view.state.user = { id: "parent", role: "customer", name: "Parent", email: "parent@fixture.example.test", stripeCustomerId: "cus_fixture" };
  view.state.plansReady = true;
  view.state.invoices = [];
  view.state.subscription = { provider: "stripe", planId: "ks3", billing: "monthly", status: "active",
    currentPeriodEnd: new Date(Date.now() + 86400000).toISOString() };
  const html = view.renderPricing();
  assert.match(html, /Manage subscription/);
  assert.match(html, /Included in your subscription/);
  assert.doesNotMatch(html, /data-action="select-plan"/);
  const library = view.renderLibrary();
  assert.match(library, /data-action="cancel-subscription"/);
  assert.match(library, /data-access="full"/);
  view.state.subscription = null;
  view.state.checkout = { planId: "ks3", status: "open", billing: "monthly" };
  assert.match(view.renderPricing(), /cancel this earlier checkout/);
  assert.doesNotMatch(view.renderPricing(), /data-action="resume-checkout"/);
});

test("owner has a saved sales switch and missing catalog flags fail closed", async () => {
  const { view } = ui();
  view.state.adminData = { subscriptionsEnabled: false, plans: [], resources: [] };
  assert.match(view.renderAdminSection("plans"), /id="admin-subscription-sales-form"/);
  assert.doesNotMatch(view.renderAdminSection("plans"), /role="switch" checked/);
  assert.match(view.renderAdminSection("plans"), /Save sales options/);
  view.state.adminData.subscriptionsEnabled = true;
  assert.match(view.renderAdminSection("plans"), /role="switch" checked/);
  view.setApi(async () => ({ plans: [], resources: [], subjects: [], homepage: {} }));
  await view.loadCatalog();
  assert.equal(view.state.subscriptionsEnabled, false);
});
