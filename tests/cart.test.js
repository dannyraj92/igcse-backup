const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const validation = require("../site-validation");

const materials = [
  { id: 1, title: "Chapter 5 — Fractions", stage: "KS3", year: "Year 7", subject: "Mathematics", chapterPrice: 10 },
  { id: 2, title: "Chapter 3 — Cells", stage: "KS3", year: "Year 8", subject: "Science", chapterPrice: 15 },
  { id: 3, title: "Chapter 2 — Algebra", stage: "KS3", year: "Year 9", subject: "Mathematics", chapterPrice: 20 },
].map((item) => ({ ...item, hasPdf: true, published: true, chapterEnabled: true, topic: "Practice", description: "A PDF material", type: "Worksheet" }));
const parent = (id = "parent-a") => ({ id, role: "customer", name: "Demo Parent", email: `${id}@fixture.example.test` });
const emptyAccess = () => ({ resourceIds: [], resources: [], orders: [], pending: null });
const plain = (value) => JSON.parse(JSON.stringify(value));

function fixture(storage = new Map()) {
  const events = {}, elements = new Map(), toasts = [], calls = [], redirects = [];
  const location = { hash: "#/cart", assign: (url) => redirects.push(url) };
  let catalog = structuredClone(materials), access = emptyAccess(), failCatalog = false, catalogWait;
  const sandbox = {
    module: { exports: {} }, URL, URLSearchParams, location, setTimeout() {},
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
    document: {
      querySelector(selector) {
        if (!elements.has(selector)) elements.set(selector, { focus() {} });
        return elements.get(selector);
      },
      addEventListener: (name, fn) => { events[name] = fn; },
    },
    window: { SiteValidation: validation, addEventListener() {}, location },
    qaToast: (message) => toasts.push(message),
    async qaApi(route, options = {}) {
      calls.push({ route, ...(options.body ? { body: JSON.parse(options.body) } : {}) });
      if (route === "/api/catalog") {
        if (catalogWait) await catalogWait;
        if (failCatalog) throw new Error("Synthetic network failure");
        return { plans: [], resources: structuredClone(catalog), subjects: [], homepage: {} };
      }
      if (route === "/api/account/subscription") return { subscription: null, chapters: structuredClone(access) };
      if (route === "/api/account/chapters") return { chapters: structuredClone(access) };
      if (route === "/api/payments/chapters/checkout") return { url: "https://checkout.stripe.com/c/pay/cs_test_cartfixture" };
      throw new Error(`Unexpected request ${route}`);
    },
  };
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8").replace(/\nbootstrap\(\);\s*$/, "");
  vm.runInNewContext(`${source}
    api = qaApi; showToast = qaToast; render = () => {}; closeModal = () => {};
    module.exports = { state, addMaterialToCart, materialCartRows, materialCartButton, renderCart, renderHeader,
      renderChapters, resourceCard, saveMaterialCart, restoreMaterialCart, pruneIncludedCart,
      acceptCartPrices, refreshCartReview, startChapterCheckout, completeCustomerSignIn, refreshChapters,
      setResources(items) { resources = items; } };
  `, sandbox);
  const view = sandbox.module.exports;
  view.state.staging.stripeConfigured = true;
  view.state.staging.stripeMode = "test";
  view.setResources(structuredClone(materials));
  const click = async (action, resource) => {
    const target = {
      dataset: { action, resource: String(resource) },
      closest: (selector) => selector === "[data-action]" ? target : null,
    };
    await events.click({ target });
  };
  return { view, storage, toasts, calls, redirects, location, elements, click,
    catalog: (items) => { catalog = structuredClone(items); },
    access: (value) => { access = structuredClone(value); },
    failCatalog: (value) => { failCatalog = value; },
    waitCatalog: (value) => { catalogWait = value; },
  };
}

test("Add to cart collects different years once each, shows RM45 and preserves the cart across filters", async () => {
  const f = fixture(), v = f.view;
  for (const item of materials) await f.click("add-to-cart", item.id);
  await f.click("add-to-cart", 1);
  assert.deepEqual(plain(v.state.chapterSelected), [1, 2, 3]);
  assert.deepEqual(plain(v.state.cartQuotes), { 1: 1000, 2: 1500, 3: 2000 });
  assert.match(v.renderCart(), /RM\s*45\.00/);
  for (const item of materials) assert.match(v.renderCart(), new RegExp(item.title));
  assert.equal((v.renderCart().match(/data-action="remove-cart-item"/g) || []).length, 3);
  const filtered = v.renderChapters(new URLSearchParams("year=Year+7"));
  assert.match(filtered, /3 materials in cart/);
  assert.match(filtered, /View cart · 3/);
  v.renderHeader();
  assert.match(f.elements.get("#site-header").innerHTML, /aria-label="Cart, 3 materials"/);
  assert.match(v.resourceCard(materials[0]), /href="#\/cart"[^>]*>In cart/);
  assert.equal(f.calls.length, 0);
});

test("Remove updates the total and stored cart; Clear cart removes all remaining items", async () => {
  const f = fixture(), v = f.view;
  materials.forEach((item) => v.addMaterialToCart(item.id));
  await f.click("remove-cart-item", 2);
  assert.deepEqual(plain(v.state.chapterSelected), [1, 3]);
  assert.match(v.renderCart(), /RM\s*30\.00/);
  assert.deepEqual(JSON.parse(f.storage.get("igcse-material-cart:guest")).items.map((item) => item.id), [1, 3]);
  await f.click("clear-chapter-selection");
  assert.deepEqual(plain(v.state.cartQuotes), {});
  assert.match(v.renderCart(), /Your cart is empty/);
  assert.deepEqual(JSON.parse(f.storage.get("igcse-material-cart:guest")).items, []);
});

test("guest carts survive refresh and sign-in, merge with that customer's cart and return to review", async () => {
  const f = fixture(), v = f.view;
  v.addMaterialToCart(1);
  v.addMaterialToCart(2);
  const restored = fixture(f.storage).view;
  restored.restoreMaterialCart();
  assert.deepEqual(plain(restored.state.chapterSelected), [1, 2]);
  assert.deepEqual(plain(restored.state.cartQuotes), { 1: 1000, 2: 1500 });
  await v.startChapterCheckout();
  assert.equal(f.location.hash, "#/signin");
  assert.equal(f.calls.length, 0);
  f.storage.set("igcse-material-cart:parent-a", JSON.stringify({ version: 1, items: [{ id: 3, unitAmount: 2000 }] }));
  v.completeCustomerSignIn({ user: parent(), subscription: null });
  assert.equal(f.location.hash, "#/cart");
  assert.deepEqual(plain(v.state.chapterSelected), [3, 1, 2]);
  assert.deepEqual(plain(v.state.cartQuotes), { 1: 1000, 2: 1500, 3: 2000 });
  assert.equal(f.storage.has("igcse-material-cart:guest"), false);
  assert.equal(f.storage.has("igcse-pending-chapters"), false);
  const again = fixture(f.storage).view;
  again.state.user = parent();
  again.restoreMaterialCart();
  assert.deepEqual(plain(again.state.chapterSelected), [3, 1, 2]);
});

test("another signed-in customer or staff account does not inherit a customer's cart", () => {
  const f = fixture(), v = f.view;
  v.state.user = parent();
  v.state.plansReady = true;
  v.addMaterialToCart(1);
  v.state.user = parent("parent-b");
  v.restoreMaterialCart();
  assert.deepEqual(plain(v.state.chapterSelected), []);
  v.state.user = { id: "owner", role: "admin" };
  v.restoreMaterialCart();
  assert.deepEqual(plain(v.state.chapterSelected), []);
  assert.equal(v.addMaterialToCart(2), false);
  assert.match(v.renderCart(), /Sign in with a customer account/);
  v.state.user = parent();
  v.restoreMaterialCart();
  assert.deepEqual(plain(v.state.chapterSelected), [1]);
});

test("a blocked browser storage still permits adding items and carrying them through sign-in in memory", () => {
  const blockedStorage = { get() { throw new Error("Storage blocked"); }, set() { throw new Error("Storage blocked"); }, delete() { throw new Error("Storage blocked"); } };
  const f = fixture(blockedStorage), v = f.view;
  assert.equal(v.addMaterialToCart(1), true);
  v.completeCustomerSignIn({ user: parent(), subscription: null });
  assert.equal(f.location.hash, "#/cart");
  assert.deepEqual(plain(v.state.chapterSelected), [1]);
  assert.equal(v.state.cartQuotes[1], 1000);
});

test("price changes require explicit review and acceptance before the combined checkout can start", async () => {
  const f = fixture(), v = f.view;
  v.state.user = parent();
  v.state.plansReady = true;
  v.addMaterialToCart(1);
  v.addMaterialToCart(2);
  f.catalog(materials.map((item) => ({ ...item, chapterPrice: item.id === 1 ? 12 : item.chapterPrice })));
  await v.startChapterCheckout();
  assert.equal(f.redirects.length, 0);
  assert.equal(f.calls.filter((call) => call.route.endsWith("/checkout")).length, 0);
  assert.equal(v.state.cartQuotes[1], 1000);
  assert.match(v.renderCart(), /Price changed from RM\s*10\.00 to RM\s*12\.00/);
  assert.match(v.renderCart(), /Accept updated prices/);
  assert.match(v.renderCart(), /RM\s*27\.00/);
  await f.click("accept-cart-prices");
  assert.equal(v.state.cartQuotes[1], 1200);
  await v.startChapterCheckout();
  const checkout = f.calls.filter((call) => call.route.endsWith("/checkout"));
  assert.equal(checkout.length, 1);
  assert.deepEqual(checkout[0].body, { resourceIds: [1, 2], quote: [{ id: 1, unitAmount: 1200 }, { id: 2, unitAmount: 1500 }] });
  assert.equal(f.redirects.length, 1);
});

test("unavailable materials stay visible for removal and cannot silently disappear into a partial order", async () => {
  const f = fixture(), v = f.view;
  v.state.user = parent();
  v.state.plansReady = true;
  v.addMaterialToCart(1);
  v.addMaterialToCart(2);
  f.catalog([materials[0]]);
  await v.startChapterCheckout();
  assert.deepEqual(plain(v.state.chapterSelected), [1, 2]);
  assert.match(v.renderCart(), /Material no longer available/);
  assert.match(v.renderCart(), /Remove unavailable materials before checking out/);
  assert.match(v.renderCart(), /RM\s*10\.00/);
  assert.equal(f.redirects.length, 0);
  await f.click("remove-cart-item", 2);
  await v.startChapterCheckout();
  assert.equal(f.redirects.length, 1);
});

test("already purchased or subscription-included materials cannot be added; verified ownership removes them from the cart", async () => {
  const f = fixture(), v = f.view;
  v.state.user = parent();
  v.state.plansReady = true;
  materials.forEach((item) => v.addMaterialToCart(item.id));
  f.access({ ...emptyAccess(), resourceIds: [1, 2], resources: materials.slice(0, 2) });
  await v.refreshChapters();
  assert.deepEqual(plain(v.state.chapterSelected), [3]);
  assert.equal(v.addMaterialToCart(1), false);
  assert.match(v.materialCartButton(materials[0]), /disabled>Purchased/);
  v.state.subscription = { status: "active", planId: "ks3", currentPeriodEnd: "2099-01-01T00:00:00Z" };
  assert.equal(v.addMaterialToCart(2), false);
  assert.match(v.materialCartButton(materials[2]), /disabled>Included in your subscription/);
  v.pruneIncludedCart();
  assert.deepEqual(plain(v.state.chapterSelected), []);
});

test("pending checkout locks cart edits; Continue uses its original item prices", async () => {
  const f = fixture(), v = f.view;
  v.state.user = parent();
  v.state.plansReady = true;
  v.addMaterialToCart(1);
  const pending = { status: "open", items: [{ id: 1, title: materials[0].title, unitAmount: 900 }], total: 900 };
  v.state.chapters.pending = pending;
  f.access({ ...emptyAccess(), pending });
  await f.click("remove-cart-item", 1);
  await f.click("clear-chapter-selection");
  assert.deepEqual(plain(v.state.chapterSelected), [1]);
  assert.equal(v.addMaterialToCart(2), false);
  assert.match(v.renderCart(), /Quoted total: RM\s*9\.00/);
  await v.startChapterCheckout(true);
  const checkout = f.calls.find((call) => call.route.endsWith("/checkout"));
  assert.deepEqual(checkout.body, { resourceIds: [1], quote: [{ id: 1, unitAmount: 900 }] });
});

test("network failure blocks checkout and a second click cannot create a concurrent payment", async () => {
  const f = fixture(), v = f.view;
  v.state.user = parent();
  v.state.plansReady = true;
  v.addMaterialToCart(1);
  f.failCatalog(true);
  await v.startChapterCheckout();
  assert.match(v.renderCart(), /We could not check the latest prices/);
  assert.equal(f.redirects.length, 0);
  f.failCatalog(false);
  let release;
  f.waitCatalog(new Promise((resolve) => { release = resolve; }));
  const checkout = v.startChapterCheckout();
  await v.startChapterCheckout();
  assert.equal(f.calls.filter((call) => call.route.endsWith("/checkout")).length, 0);
  release();
  await checkout;
  assert.equal(f.calls.filter((call) => call.route.endsWith("/checkout")).length, 1);
});

test("restored cart data is bounded, deduplicated and invalid prices require review", async () => {
  const f = fixture(), v = f.view;
  f.storage.set("igcse-material-cart:guest", JSON.stringify({ version: 1, items: [
    { id: 1, unitAmount: 1 }, { id: 1, unitAmount: 1000 }, { id: "2", unitAmount: 1500 }, null,
    { id: -1, unitAmount: 1000 }, { id: 2, unitAmount: 1500 },
  ] }));
  v.restoreMaterialCart();
  assert.deepEqual(plain(v.state.chapterSelected), [1, 2]);
  await v.refreshCartReview();
  assert.equal(v.materialCartRows()[0].changed, true);
  assert.match(v.renderCart(), /Confirm current price/);
  f.storage.set("igcse-material-cart:guest", JSON.stringify({ version: 1, items: Array.from({ length: 80 }, (_, n) => ({ id: n + 1, unitAmount: 1000 })) }));
  v.restoreMaterialCart();
  assert.equal(v.state.chapterSelected.length, 50);
  v.setResources([...materials, { ...materials[0], id: 81 }]);
  assert.equal(v.addMaterialToCart(81), false);
  assert.match(f.toasts.at(-1), /up to 50 materials/);
});
