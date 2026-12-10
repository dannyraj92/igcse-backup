require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const vm = require("node:vm");
const { createStore, createAppServer } = require("../server");
const validation = require("../site-validation");

async function fixture(context) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-annual-discount-"));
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
    method, headers: { ...(body ? { "Content-Type": "application/json" } : {}),
      ...(cookie ? { Cookie: cookie } : {}), ...(origin ? { Origin: origin } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const login = async (owner) => (await request("/api/auth/login", "POST", {
    email: process.env[owner ? "STAGING_ADMIN_EMAIL" : "STAGING_CUSTOMER_EMAIL"],
    password: process.env[owner ? "STAGING_ADMIN_PASSWORD" : "STAGING_CUSTOMER_PASSWORD"],
  })).headers.get("set-cookie").split(";")[0];
  return { store, dbPath, storagePath, request, owner: await login(true), customer: await login(false) };
}

test("annual prices use exact integer-sen calculation and nearest-sen rounding", () => {
  assert.equal(validation.annualPrice(20, 20), 192);
  assert.equal(validation.annualPrice(100, 10), 1080);
  assert.equal(validation.annualPrice(101, 12.34), 1062.44);
  assert.equal(validation.annualPrice(2, 27.54), 17.39);
  assert.equal(validation.priceInSen(17.39), 1739);
  assert.equal(validation.annualPrice(20, 0), 240);
  assert.equal(validation.annualPrice(20, 100), 0);
  assert.equal(validation.annualPrice(0, 10), 0);
  assert.throws(() => validation.annualPrice(1.5, 10));
  assert.throws(() => validation.annualPrice(Number.MAX_SAFE_INTEGER, 10));
});

test("discount validation rejects malformed, negative, excessive and over-precision percentages", () => {
  for (const percent of [-1, 100.01, 10.001, "20", "", null, {}, [], true, NaN, Infinity]) {
    assert.ok(validation.validate("annualDiscount", { percent }).errors.some((error) => error.field === "percent"));
  }
  for (const percent of [0, 10, 12.34, 99.99, 100]) {
    assert.deepEqual(validation.requireValid("annualDiscount", { percent }), { percent });
  }
  assert.ok(validation.validate("annualDiscount", {}).errors.length);
  assert.equal(validation.formSchemas["admin-annual-discount-form"], "annualDiscount");
  assert.deepEqual(validation.schemaForRequest("/api/admin/annual-discount", "PUT"), { schema: "annualDiscount", partial: false });
});

test("only the owner can save a discount; invalid requests and cross-site requests leave data unchanged", async (context) => {
  const f = await fixture(context), route = "/api/admin/annual-discount";
  const before = f.store.read();
  assert.equal((await f.request(route, "PUT", { percent: 20 })).status, 401);
  assert.equal((await f.request(route, "PUT", { percent: 20 }, f.customer)).status, 403);
  f.store.update((database) => { database.users.find((user) => user.role === "customer").role = "tutor"; });
  assert.equal((await f.request(route, "PUT", { percent: 20 }, f.customer)).status, 403);
  f.store.update((database) => { database.users.find((user) => user.role === "tutor").role = "customer"; });
  assert.equal((await f.request(route, "PUT", { percent: 20 }, f.owner, "https://other.example.test")).status, 403);
  for (const body of [{}, { percent: "20" }, { percent: -1 }, { percent: 101 }, { percent: 12.345 }]) {
    const response = await f.request(route, "PUT", body, f.owner);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).field, "percent");
  }
  assert.deepEqual(f.store.read(), before);
});

test("saving updates all annual plans and the catalog, but leaves monthly prices and private financial records untouched", async (context) => {
  const f = await fixture(context);
  f.store.update((database) => {
    database.plans[0].published = false;
    database.invoices.push({ id: "qa-existing-invoice", total: 108000 });
    database.subscriptions.push({ id: "qa-existing-subscription", amount: 108000 });
    database.checkoutAttempts.push({ id: "qa-existing-quote", plan: { annual: 1080 } });
  });
  const before = f.store.read();
  assert.equal((await f.request("/api/admin/annual-discount", "PUT", { percent: 20 }, f.owner)).status, 200);
  const after = f.store.read();
  for (const plan of after.plans) {
    const old = before.plans.find((item) => item.id === plan.id);
    assert.deepEqual({ ...plan, annual: old.annual }, old);
    assert.equal(plan.annual, validation.annualPrice(plan.monthly, 20));
  }
  for (const key of ["users", "subscriptions", "invoices", "checkoutAttempts", "resources", "commissionSales"]) {
    assert.deepEqual(after[key], before[key], key);
  }
  const catalog = await (await f.request("/api/catalog")).json();
  assert.equal(catalog.annualDiscountPercent, 20);
  assert.ok(catalog.plans.every((plan) => plan.annual === validation.annualPrice(plan.monthly, 20)));
  const ownerData = await (await f.request("/api/admin/data", "GET", undefined, f.owner)).json();
  assert.equal(ownerData.annualDiscountPercent, 20);
  assert.equal(createStore(f.dbPath, f.storagePath).read().annualDiscountPercent, 20);
});

test("creating and editing plans always derives their annual price, ignoring caller-supplied annual totals", async (context) => {
  const f = await fixture(context);
  await f.request("/api/admin/annual-discount", "PUT", { percent: 12.34 }, f.owner);
  const body = { id: "qa-new", name: "QA Plan", years: "Years 7–11", monthly: 101,
    features: [], published: false, featured: false };
  const create = await f.request("/api/admin/plans", "POST", body, f.owner);
  assert.equal(create.status, 201);
  assert.equal((await create.json()).plan.annual, 1062.44);
  const edit = await f.request("/api/admin/plans/qa-new", "PUT", { monthly: 20, annual: 1 }, f.owner);
  assert.equal(edit.status, 200);
  assert.equal((await edit.json()).plan.annual, 210.38);
  const reset = await f.request("/api/admin/plans/qa-new", "PUT", { name: "Renamed", annual: 999 }, f.owner);
  assert.equal((await reset.json()).plan.annual, 210.38);
});

test("older databases gain a default discount without altering accounts, subscriptions or invoice history", async (context) => {
  const f = await fixture(context);
  f.store.update((database) => {
    delete database.annualDiscountPercent;
    database.plans[0].annual = 1000;
    database.invoices.push({ id: "qa-old-invoice", total: 100000 });
  });
  const before = f.store.read();
  const migrated = createStore(f.dbPath, f.storagePath).read();
  assert.equal(migrated.annualDiscountPercent, 10);
  for (const [key, value] of Object.entries(before)) if (key !== "plans") assert.deepEqual(migrated[key], value, key);
  for (const plan of migrated.plans) {
    const old = before.plans.find((item) => item.id === plan.id);
    assert.deepEqual({ ...plan, annual: old.annual }, old);
    assert.equal(plan.annual, validation.annualPrice(plan.monthly, 10));
  }
});

test("discount changes roll back completely when the private database cannot commit", async (context) => {
  const f = await fixture(context), before = f.store.read();
  const original = fs.renameSync;
  fs.renameSync = (source, target) => {
    if (target === f.dbPath) throw new Error("Simulated annual discount write failure");
    return original(source, target);
  };
  try {
    assert.equal((await f.request("/api/admin/annual-discount", "PUT", { percent: 20 }, f.owner)).status, 500);
  } finally { fs.renameSync = original; }
  assert.deepEqual(f.store.read(), before);
});

test("the dashboard, homepage, pricing and automatic plan preview share the selected percentage", async () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8").replace(/\nbootstrap\(\);\s*$/, "");
  const handlers = {};
  const sandbox = { document: { querySelector: () => ({}), addEventListener(name, handler) { (handlers[name] ||= []).push(handler); } },
    window: { SiteValidation: validation, addEventListener() {} }, URLSearchParams, module: { exports: {} } };
  vm.runInNewContext(`${source}; module.exports = { state, loadCatalog, renderHome, renderPricing, renderAdminSection, setApi(fn) { api = fn; } };`, sandbox);
  const view = sandbox.module.exports;
  view.setApi(async () => ({ plans: [], resources: [], subjects: [], homepage: {}, annualDiscountPercent: 20, subscriptionsEnabled: true }));
  await view.loadCatalog();
  assert.match(view.renderHome(), /Subscribe annually and save 20%/);
  assert.match(view.renderPricing(), /Annual · save 20%/);
  view.state.adminData = { annualDiscountPercent: 20, plans: [] };
  assert.match(view.renderAdminSection("plans"), /Annual discount \(%\).*value="20"/s);
  assert.match(view.renderAdminSection("plans"), /Save annual discount/);
  let preview;
  for (const handler of handlers.input) await handler({ target: { value: "20", name: "monthly", form: {
    id: { name: "id" }, getAttribute: (name) => name === "id" ? "admin-plan-form" : null,
    querySelector: (selector) => {
      assert.doesNotMatch(selector, /\[object Object\]/);
      return selector === "#plan-annual" ? { set value(value) { preview = value; } } : null;
    },
    querySelectorAll: () => [],
  }, matches: () => false, removeAttribute() {}, getAttribute: () => "" } });
  assert.equal(preview, "192.00");
  view.setApi(async () => ({ plans: [], resources: [], subjects: [], homepage: {}, annualDiscountPercent: 0, subscriptionsEnabled: true }));
  await view.loadCatalog();
  assert.doesNotMatch(view.renderHome(), /save 0%/);
  assert.doesNotMatch(view.renderPricing(), /Annual · save/);
});
