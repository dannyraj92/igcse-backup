const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const tabs = ["subscription", "individual"];
const decode = (value) => String(value).replace(/&(amp|lt|gt|quot|#039);/g,
  (_, entity) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#039": "'" })[entity]);

function attributes(markup) {
  return Object.fromEntries([...markup.matchAll(/([\w-]+)(?:="([^"]*)")?/g)]
    .map((match) => [match[1], decode(match[2] || "")]));
}

function ui({ enabled = false, user = { id: "fixture-admin", role: "admin" } } = {}) {
  const events = {}, nodes = new Map(), calls = [], toasts = [];
  let renders = 0, refreshes = 0, markup = "";
  let document;
  const matches = (node, selector) => {
    if (selector.startsWith("#")) return node.id === selector.slice(1);
    const attr = selector.match(/^\[([\w-]+)(?:=["']([^"']*)["'])?\]$/);
    if (attr) return node.getAttribute(attr[1]) !== null &&
      (attr[2] === undefined || node.getAttribute(attr[1]) === attr[2]);
    return false;
  };
  const node = (attrs = {}) => {
    const saved = { ...attrs };
    const value = {
      id: attrs.id, value: attrs.value || "", checked: Object.hasOwn(attrs, "checked"),
      dataset: {}, disabled: false,
      getAttribute: (name) => saved[name] ?? null,
      setAttribute(name, content) { saved[name] = String(content); },
      removeAttribute(name) { delete saved[name]; },
      matches(selector) { return matches(this, selector); },
      closest(selector) { return this.matches(selector) ? this : null; },
      focus() { document.activeElement = this; },
      querySelector: () => null,
      querySelectorAll: () => [],
      classList: { add() {}, remove() {}, toggle() {} },
    };
    Object.defineProperties(value, {
      hidden: { get: () => Object.hasOwn(saved, "hidden"), set(content) {
        if (content) saved.hidden = ""; else delete saved.hidden;
      } },
      tabIndex: { get: () => Number(saved.tabindex ?? -1), set(content) { saved.tabindex = String(content); } },
    });
    for (const [name, content] of Object.entries(attrs)) {
      if (name.startsWith("data-")) value.dataset[name.slice(5)
        .replace(/-([a-z])/g, (_, char) => char.toUpperCase())] = content;
    }
    return value;
  };
  const modal = node({ id: "modal-root" });
  document = {
    activeElement: null,
    contains: () => true,
    querySelector: (selector) => selector === "#modal-root" ? modal :
      [...nodes.values()].find((item) => matches(item, selector)) || null,
    querySelectorAll: (selector) => [...nodes.values()].filter((item) => matches(item, selector)),
    addEventListener: (name, callback) => (events[name] ||= []).push(callback),
  };
  const sandbox = {
    module: { exports: {} }, document, URLSearchParams, location: { hash: "#/admin" },
    window: { addEventListener() {} },
    qaApi: async (route, options) => {
      calls.push({ route, method: options.method, body: JSON.parse(options.body) });
      return {};
    },
    qaRender: () => { renders++; },
    qaRefresh: async () => { refreshes++; },
    qaToast: (message) => toasts.push(message),
    FormData: class {
      constructor(form) { this.form = form; }
      has(name) { return Boolean(this.form.values[name]); }
      get(name) { return this.form.values[name] ?? null; }
    },
  };
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8")
    .replace(/\nbootstrap\(\);\s*$/, "");
  vm.runInNewContext(`${source}
    api = qaApi; render = qaRender; showToast = qaToast;
    loadAdminData = qaRefresh; loadCatalog = qaRefresh;
    module.exports = { state, renderAdmin, renderAdminSection, selectAdminPricingTab };
  `, sandbox);
  const view = sandbox.module.exports;
  view.state.user = user;
  view.state.adminSection = "plans";
  view.state.adminData = {
    subscriptionsEnabled: enabled, annualDiscountPercent: 10,
    plans: [{
      id: "ks3", name: "KS3 <script>Library</script>", years: "Years 7–9",
      monthly: 15.5, annual: 167.4, published: true,
    }],
    resources: [{
      id: 5, title: 'Chapter <img src=x onerror="bad()">', year: "Year 7", subject: "Mathematics",
      storedFile: "fixture.pdf", chapterEnabled: true, chapterPrice: 12.35,
    }],
  };
  function mount() {
    markup = view.renderAdminSection("plans");
    nodes.clear();
    for (const match of markup.matchAll(/<[^/!][^>]*\bid="[^"]+"[^>]*>/g)) {
      const attrs = attributes(match[0].slice(1, -1));
      nodes.set(attrs.id, node(attrs));
    }
    return markup;
  }
  return {
    view, document, calls, toasts, node, nodes, mount, markup: () => markup,
    renders: () => renders, refreshes: () => refreshes,
    tab: (id) => nodes.get(`admin-pricing-tab-${id}`),
    panel: (id) => nodes.get(`admin-pricing-panel-${id}`),
    async click(target) {
      for (const callback of events.click || []) await callback({ target, preventDefault() {} });
    },
    async key(target, key) {
      let prevented = false;
      for (const callback of events.keydown || []) await callback({
        target, key, preventDefault() { prevented = true; },
      });
      return prevented;
    },
    async submit(id, values) {
      const submit = node();
      const form = {
        id, values, dataset: {}, getAttribute: (name) => name === "id" ? id : null,
        matches: () => false, querySelector: (selector) => selector === 'button[type="submit"]' ? submit : null,
        querySelectorAll: () => [],
      };
      for (const callback of events.submit || []) await callback({ target: form, preventDefault() {} });
    },
  };
}

function assertSelected(f, selected) {
  assert.equal(f.view.state.adminPricingTab, selected);
  for (const id of tabs) {
    assert.equal(f.tab(id).getAttribute("aria-selected"), String(id === selected));
    assert.equal(f.tab(id).tabIndex, id === selected ? 0 : -1);
    assert.equal(f.panel(id).hidden, id !== selected);
    assert.equal(f.tab(id).getAttribute("aria-controls"), `admin-pricing-panel-${id}`);
    assert.equal(f.panel(id).getAttribute("aria-labelledby"), `admin-pricing-tab-${id}`);
  }
}

test("Plans and Pricing opens Subscription with the sales, monthly and annual controls clearly available", () => {
  const f = ui();
  const html = f.mount();
  assert.match(f.view.renderAdmin(), /data-section="plans"[^>]*>Plans (?:&amp;|&) Pricing<\/button>/);
  assert.match(html, /role="tablist"[^>]*aria-label="Plans and pricing"/);
  assert.equal((html.match(/role="tab"/g) || []).length, 2);
  assert.equal((html.match(/role="tabpanel"/g) || []).length, 2);
  assertSelected(f, "subscription");
  const subscription = html.slice(html.indexOf('id="admin-pricing-panel-subscription"'),
    html.indexOf('id="admin-pricing-panel-individual"'));
  assert.match(subscription, /id="admin-subscription-sales-form"/);
  assert.match(subscription, /id="admin-annual-discount-form"/);
  assert.match(subscription, /id="annual-discount-percent"/);
  assert.match(subscription, /data-action="edit-plan"/);
  assert.match(subscription, /Save sales options/);
  assert.match(subscription, /Save annual discount/);
  assert.doesNotMatch(subscription, /<details|<summary|data-action="edit-chapter-price"/);
  assert.match(html.slice(html.indexOf('id="admin-pricing-panel-individual"')),
    /data-action="edit-chapter-price" data-resource="5"/);
});

test("sales disabled still leaves pricing editable and renders escaped values and precise RM amounts", () => {
  const f = ui({ enabled: false }), html = f.mount();
  assert.equal(f.nodes.get("subscription-sales-enabled").checked, false);
  assert.equal(f.nodes.get("annual-discount-percent").value, "10");
  assert.match(html, /KS3 &lt;script&gt;Library&lt;\/script&gt;/);
  assert.match(html, /Chapter &lt;img src=x onerror=&quot;bad\(\)&quot;&gt;/);
  assert.doesNotMatch(html, /<script>|<img src=x/);
  for (const amount of ["15.50", "167.40", "12.35"]) {
    assert.match(html, new RegExp(`RM\\s*${amount.replace(".", "\\.")}`));
  }
  assert.equal(f.panel("subscription").hidden, false);
  assert.equal(f.nodes.get("annual-discount-percent").disabled, false);
});

test("tab clicks preserve unsaved fields and existing nodes without rendering or making API requests", async () => {
  const f = ui(); f.mount();
  const annual = f.nodes.get("annual-discount-percent");
  const sales = f.nodes.get("subscription-sales-enabled");
  annual.value = "17.25"; sales.checked = true;
  await f.click(f.tab("individual"));
  assertSelected(f, "individual");
  await f.click(f.tab("subscription"));
  assertSelected(f, "subscription");
  assert.equal(f.nodes.get("annual-discount-percent"), annual);
  assert.equal(annual.value, "17.25");
  assert.equal(sales.checked, true);
  assert.equal(f.renders(), 0);
  assert.deepEqual(f.calls, []);
});

test("pricing tabs support arrow, Home and End keys with one focusable selected tab", async () => {
  const f = ui(); f.mount();
  for (const [from, key, expected] of [
    ["subscription", "ArrowRight", "individual"],
    ["individual", "ArrowRight", "subscription"],
    ["subscription", "ArrowLeft", "individual"],
    ["individual", "Home", "subscription"],
    ["subscription", "End", "individual"],
  ]) {
    assert.equal(await f.key(f.tab(from), key), true);
    assertSelected(f, expected);
    assert.equal(f.document.activeElement, f.tab(expected));
  }
  assert.equal(await f.key(f.tab("individual"), "a"), false);
  assertSelected(f, "individual");
  assert.equal(f.renders(), 0);
  assert.deepEqual(f.calls, []);
});

test("invalid tabs and non-admin attempts cannot change the selected pricing section", async () => {
  const f = ui(); f.mount();
  for (const tab of ["annual", "", "<script>", undefined]) f.view.selectAdminPricingTab(tab);
  assertSelected(f, "subscription");
  for (const user of [null, { id: "customer", role: "customer" }, { id: "tutor", role: "tutor" }]) {
    f.view.state.user = user;
    f.view.selectAdminPricingTab("individual", { focus: true });
    await f.click(f.tab("individual"));
    assert.equal(await f.key(f.tab("subscription"), "ArrowRight"), false);
    assertSelected(f, "subscription");
  }
  assert.deepEqual(f.calls, []);
});

test("returning to Plans and Pricing selects Subscription first", async () => {
  const f = ui(); f.mount();
  f.view.selectAdminPricingTab("individual");
  assertSelected(f, "individual");
  f.view.state.adminSection = "materials";
  await f.click(f.node({ "data-action": "admin-section", "data-section": "plans" }));
  assert.equal(f.view.state.adminSection, "plans");
  assert.equal(f.view.state.adminPricingTab, "subscription");
  assert.equal(f.renders(), 1);
  assert.deepEqual(f.calls, []);
});

test("stale pricing controls cannot switch sections outside Plans or without admin data", () => {
  const f = ui(); f.mount();
  f.view.state.adminSection = "materials";
  f.view.selectAdminPricingTab("individual", { focus: true });
  assertSelected(f, "subscription");
  assert.equal(f.document.activeElement, null);
  f.view.state.adminSection = "plans";
  f.view.state.adminData = null;
  f.view.selectAdminPricingTab("individual", { focus: true });
  assertSelected(f, "subscription");
  assert.equal(f.document.activeElement, null);
  assert.deepEqual(f.calls, []);
});

test("reorganized sales and annual forms keep their existing server endpoints and exact payloads", async () => {
  const f = ui(); f.mount();
  await f.submit("admin-subscription-sales-form", { enabled: true });
  await f.submit("admin-annual-discount-form", { percent: "17.25" });
  assert.deepEqual(f.calls, [
    { route: "/api/admin/subscription-sales", method: "PUT", body: { enabled: true } },
    { route: "/api/admin/annual-discount", method: "PUT", body: { percent: 17.25 } },
  ]);
  assert.equal(f.refreshes(), 4);
});
