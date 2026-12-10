const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function fixture() {
  const events = {}, requests = [], routes = [], messages = [], removed = [], replacements = [];
  let next = async () => ({ status: 200, body: {} }), markup = "", renders = 0, reloads = 0;
  const main = { innerHTML: "", querySelector: () => null };
  const feedback = { hidden: true, textContent: "" };
  const modal = {
    querySelectorAll: () => [],
    querySelector: (selector) => ["#account-closure-error", "#permanent-customer-delete-error"].includes(selector) ? feedback : null,
  };
  const location = { hash: "#/profile", pathname: "/", reload() {} };
  const sandbox = {
    module: { exports: {} }, location, URLSearchParams, URL, Intl, Date,
    document: {
      querySelector: (selector) => selector === "#main-content" ? main : selector === "#modal-root" ? modal : null,
      querySelectorAll: () => [],
      addEventListener: (event, listener) => (events[event] ||= []).push(listener),
      body: { classList: { toggle() {}, add() {}, remove() {} } },
    },
    window: {
      addEventListener() {}, scrollTo() {}, GoogleSignIn: { reset() {} },
      history: { replaceState(_state, _title, route) { replacements.push(route); location.hash = route; } },
    },
    localStorage: { getItem: () => null, setItem() {}, removeItem(key) { removed.push(key); } },
    setTimeout() {}, setInterval() {}, clearInterval() {},
    fetch: async (url, options = {}) => {
      requests.push({ url, method: options.method, body: options.body ? JSON.parse(options.body) : undefined });
      const result = await next(url, options);
      return { status: result.status, ok: result.status < 400, json: async () => result.body };
    },
    qaRender() { renders++; }, qaModal(value) { markup = value; }, qaClose() { markup = ""; },
    qaGo(route) { routes.push(route); location.hash = `#/${route}`; },
    qaToast(message) { messages.push(message); }, async qaLoadAdmin() { reloads++; },
  };
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8")
    .replace(/\nbootstrap\(\);\s*$/, "");
  vm.runInNewContext(`${source}
    const renderPage = render;
    render = qaRender; openModal = qaModal; closeModal = qaClose;
    go = qaGo; showToast = qaToast; loadAdminData = qaLoadAdmin;
    renderHeader = () => {}; renderFooter = () => {}; prepareForms = () => {};
    module.exports = {state,api,renderPage,renderAccountControls,renderAccountLifecycle,renderAccountClosed,
      openAccountClosure,submitAccountClosure,reactivateAccount,completeCustomerSignIn,
      customerAccountStatus,inactiveCustomer,clearCustomerAccess,renderAdminCustomers,
      openPermanentCustomerDeletion,permanentlyDeleteCustomer,renderProfile,renderLibrary,
      renderCheckout,renderCart,renderInvoice,startChapterCheckout,materialIsIncluded,
      refreshStagingState};
  `, sandbox);
  const ui = sandbox.module.exports;
  ui.state.user = customer();
  return {
    ...ui, requests, routes, messages, removed, replacements, location, main, feedback,
    markup: () => markup, renders: () => renders, reloads: () => reloads,
    respond(status, body) { next = async () => ({ status, body }); },
    transport(callback) { next = callback; },
    async click(action, extras = {}) {
      const target = { dataset: { action, ...extras }, closest: () => target };
      for (const listener of events.click || []) await listener({ target, preventDefault() {} });
    },
  };
}

function customer(accountStatus = "active", extra = {}) {
  return { id: "parent-one", role: "customer", name: "Parent One", email: "parent@example.test", accountStatus, ...extra };
}

test("Profile offers customer-only deactivation and deletion with clear subscription and 60-day wording", () => {
  const f = fixture(), html = f.renderAccountControls();
  assert.match(html, /Account controls/);
  assert.match(html, /data-action="request-deactivate-account"/);
  assert.match(html, /data-action="request-delete-account"/);
  assert.match(html, /cancel all subscriptions/);
  assert.match(html, /60 days/);
  assert.match(html, /does not restart subscriptions or billing/);
  for (const user of [{ role: "admin" }, { role: "tutor" }, customer("deactivated"), null]) {
    f.state.user = user;
    assert.equal(f.renderAccountControls(), "");
  }
});

test("requesting either account action opens a confirmation without submitting it", async () => {
  const f = fixture();
  await f.click("request-deactivate-account");
  assert.match(f.markup(), /Deactivate your account\?/);
  assert.match(f.markup(), /Keep my account/);
  assert.match(f.markup(), /data-kind="deactivate"/);
  assert.match(f.markup(), /billing will not restart automatically/);
  await f.click("request-delete-account");
  assert.match(f.markup(), /Delete your account\?/);
  assert.match(f.markup(), /cannot be reactivated/);
  assert.match(f.markup(), /Private payment and accounting records are retained separately/);
  assert.equal(f.requests.length, 0);
});

test("confirmed deactivation cancels access locally, signs out and shows the confirmation", async () => {
  const f = fixture();
  f.state.subscription = { status: "active" };
  f.state.chapters = { resourceIds: [7], resources: [{ id: 7 }], orders: [], pending: {} };
  f.state.chapterSelected = [4];
  f.state.invoices = [{ id: "old-invoice" }];
  f.respond(200, { user: null, accountStatus: "deactivated", subscription: null, message: "Account deactivated." });
  await f.click("confirm-account-closure", { kind: "deactivate" });
  assert.deepEqual(f.requests[0], {
    url: "/api/account/deactivate", method: "POST", body: { confirmation: "DEACTIVATE" },
  });
  assert.equal(f.state.user, null);
  assert.equal(f.state.subscription, null);
  assert.equal(f.state.chapters.resourceIds.length, 0);
  assert.equal(f.state.chapterSelected.length, 0);
  assert.equal(f.state.invoices, null);
  assert.equal(f.routes.at(-1), "account-deactivated");
  assert.match(f.renderAccountClosed(), /Sign in to reactivate/);
  assert.ok(f.removed.includes("igcse-pending-plan"));
});

test("confirmed deletion shows the server's removal deadline and does not offer reactivation", async () => {
  const f = fixture(), deleteAfter = new Date(Date.now() + 60 * 86400000).toISOString();
  f.respond(200, { user: null, accountStatus: "pending_deletion", deleteAfter });
  await f.submitAccountClosure("delete");
  assert.deepEqual(f.requests[0].body, { confirmation: "DELETE" });
  assert.equal(f.routes.at(-1), "account-deleted");
  assert.equal(f.state.accountLifecycleNotice.deleteAfter, deleteAfter);
  assert.equal(f.state.user, null);
  const html = f.renderAccountClosed();
  assert.match(html, /register again after removal/);
  assert.doesNotMatch(html, /data-action="reactivate-account"|Sign in to reactivate/);
});

test("billing cancellation still in progress is visibly pending and cannot reactivate", async () => {
  for (const kind of ["deactivate", "delete"]) {
    const f = fixture();
    const status = kind === "delete" ? "deletion_pending_billing" : "deactivating";
    f.respond(202, { user: customer(status, { billingCancellationPending: true }),
      accountStatus: status, billingCancellationPending: true, message: "Waiting for Stripe cancellation." });
    await f.submitAccountClosure(kind);
    assert.equal(f.routes.at(-1), "reactivate-account");
    const html = f.renderAccountLifecycle();
    assert.match(html, /Subscription cancellation is still being confirmed/);
    assert.match(html, /data-action="retry-account-closure"/);
    assert.match(html, new RegExp(`data-kind="${kind}"`));
    assert.doesNotMatch(html, /data-action="reactivate-account"/);
    await f.reactivateAccount();
    assert.equal(f.requests.length, 1);
  }
});

test("deactivated email or Google sign-in leads only to the explicit reactivation question", () => {
  const f = fixture();
  f.state.user = null;
  f.state.chapterSelected = [3];
  f.completeCustomerSignIn({ user: customer("deactivated"), needsAccountReactivation: true, subscription: null });
  assert.equal(f.routes.at(-1), "reactivate-account");
  assert.equal(f.state.chapterSelected.length, 0);
  assert.equal(f.requests.length, 0);
  const html = f.renderAccountLifecycle();
  assert.match(html, /Do you want to reactivate your account\?/);
  assert.match(html, /Yes, reactivate my account/);
  assert.match(html, /No, sign out/);
  assert.match(html, /billing will not restart/);
});

test("reactivation requires confirmation, does not start checkout and leaves old billing cancelled", async () => {
  const f = fixture();
  f.state.user = customer("deactivated");
  f.state.subscription = { status: "active" };
  f.respond(200, { user: customer(), subscription: null });
  await f.click("reactivate-account");
  assert.deepEqual(f.requests, [{ url: "/api/account/reactivate", method: "POST", body: { confirmation: true } }]);
  assert.equal(f.state.user.accountStatus, "active");
  assert.equal(f.state.subscription, null);
  assert.equal(f.routes.at(-1), "library");
  assert.match(f.messages.at(-1), /Subscriptions and billing remain cancelled/);
});

test("duplicate account actions cannot submit in parallel and replies cannot replace another signed-in user", async () => {
  const f = fixture();
  let finish;
  f.transport(() => new Promise((resolve) => { finish = resolve; }));
  const pending = f.submitAccountClosure("deactivate");
  await f.submitAccountClosure("delete");
  assert.equal(f.requests.length, 1);
  f.state.user = customer("active", { id: "another-parent" });
  finish({ status: 200, body: { user: null, accountStatus: "deactivated" } });
  await pending;
  assert.equal(f.state.user.id, "another-parent");
  assert.equal(f.routes.length, 0);
  assert.equal(f.state.accountLifecycleBusy, false);
});

test("inactive customers cannot reach private views, paid material flags or checkout via direct routes", async () => {
  const f = fixture();
  f.state.user = customer("deactivated");
  f.state.chapters.resourceIds = [7];
  f.state.subscription = { status: "active", currentPeriodEnd: new Date(Date.now() + 86400000).toISOString() };
  for (const render of [f.renderProfile, f.renderLibrary, f.renderCart]) {
    assert.match(render(), /Do you want to reactivate your account\?/);
  }
  assert.match(f.renderCheckout(new URLSearchParams()), /Do you want to reactivate your account\?/);
  assert.match(f.renderInvoice(new URLSearchParams()), /Do you want to reactivate your account\?/);
  assert.equal(f.materialIsIncluded({ id: 7, stage: "KS3" }), false);
  f.location.hash = "#/library";
  f.renderPage();
  assert.match(f.main.innerHTML, /Do you want to reactivate your account\?/);
  assert.equal(f.location.hash, "#/reactivate-account");
  await f.startChapterCheckout();
  assert.equal(f.requests.length, 0);
});

test("server inactive and deletion errors remove cached access and route to the proper account screen", async () => {
  const f = fixture();
  f.state.chapters.resourceIds = [7];
  f.respond(403, { code: "ACCOUNT_INACTIVE", error: "Reactivate first.", user: customer("deactivated"), accountStatus: "deactivated" });
  await assert.rejects(f.api("/api/account/chapters"), { code: "ACCOUNT_INACTIVE" });
  assert.equal(f.state.chapters.resourceIds.length, 0);
  assert.equal(f.routes.at(-1), "reactivate-account");
  f.respond(403, { code: "ACCOUNT_PENDING_DELETION", error: "Your account awaits removal.", deleteAfter: "2027-02-08T00:00:00Z" });
  await assert.rejects(f.api("/api/auth/login", { method: "POST", body: "{}" }), { code: "ACCOUNT_PENDING_DELETION" });
  assert.equal(f.state.user, null);
  assert.equal(f.routes.at(-1), "account-deleted");
});

test("Admin Customers separates active, deactivated and past customers and only active rows manage access", () => {
  const f = fixture(), deleteAfter = new Date(Date.now() + 30 * 86400000).toISOString();
  const html = f.renderAdminCustomers({ plans: [], customers: [
    customer("active", { id: "active", name: "Active Parent" }),
    customer("deactivated", { id: "deactivated", name: "Inactive Parent", deactivatedAt: new Date().toISOString() }),
    customer("pending_deletion", { id: "past", name: "<script>Past Parent</script>", deleteAfter }),
    customer("deletion_pending_billing", { id: "pending", name: "Pending Parent", billingCancellationPending: true }),
  ] });
  const active = html.slice(0, html.indexOf('aria-labelledby="deactivated-customers-heading"'));
  const deactivated = html.slice(html.indexOf('aria-labelledby="deactivated-customers-heading"'),
    html.indexOf('aria-labelledby="past-customers-heading"'));
  const past = html.slice(html.indexOf('aria-labelledby="past-customers-heading"'));
  assert.match(active, /Active Parent/);
  assert.match(active, /data-action="edit-access" data-customer="active"/);
  assert.doesNotMatch(active, /Inactive Parent|Past Parent/);
  assert.match(deactivated, /Deactivated Users/);
  assert.match(deactivated, /Inactive Parent/);
  assert.doesNotMatch(deactivated, /edit-access/);
  assert.match(past, /Past Customers/);
  assert.match(past, /30 days remaining/);
  assert.match(past, /&lt;script&gt;Past Parent&lt;\/script&gt;/);
  assert.doesNotMatch(past, /<script>|edit-access/);
  assert.match(past, /data-customer="pending" disabled/);
});

test("manual permanent deletion needs admin confirmation and only removes a past customer", async () => {
  const f = fixture();
  f.state.user = { id: "admin-one", role: "admin" };
  f.state.adminData = { customers: [customer("pending_deletion"), customer("active", { id: "active" })] };
  f.openPermanentCustomerDeletion("active");
  assert.equal(f.markup(), "");
  f.openPermanentCustomerDeletion("parent-one");
  assert.match(f.markup(), /This cannot be undone/);
  assert.match(f.markup(), /Private payment and accounting records/);
  assert.equal(f.requests.length, 0);
  f.respond(200, { deleted: true, customerId: "parent-one" });
  await f.click("confirm-permanent-customer-delete", { customer: "parent-one" });
  assert.deepEqual(f.requests, [{ url: "/api/admin/customers/parent-one", method: "DELETE", body: undefined }]);
  assert.equal(f.reloads(), 1);
  assert.match(f.messages.at(-1), /permanently deleted/);
  f.state.user = customer();
  await f.permanentlyDeleteCustomer("parent-one");
  assert.equal(f.requests.length, 1);
});

test("failed closure keeps the account unchanged and shows safe feedback for retry", async () => {
  const f = fixture();
  f.openAccountClosure("deactivate");
  f.respond(503, { error: "Cancellation could not be confirmed. Please retry." });
  await f.submitAccountClosure("deactivate");
  assert.equal(f.state.user.accountStatus, "active");
  assert.equal(f.routes.length, 0);
  assert.equal(f.feedback.hidden, false);
  assert.match(f.feedback.textContent, /Please retry/);
  assert.equal(f.state.accountLifecycleBusy, false);
});
