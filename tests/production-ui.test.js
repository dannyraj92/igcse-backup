const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const validation = require("../site-validation");
const { defaultWebsitePages, publicWebsitePages } = require("../website-pages");

function fixture() {
  const nodes = new Map(), messages = [], requests = [], events = {};
  let respond = async () => ({});
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8").replace(/\nbootstrap\(\);\s*$/, "");
  const context = {
    module: { exports: {} }, URL, URLSearchParams, setTimeout() {},
    location: { hash: "#/cart" },
    document: {
      querySelector(selector) {
        if (!nodes.has(selector)) nodes.set(selector, {});
        return nodes.get(selector);
      },
      addEventListener(name, handler) { events[name] = handler; },
      createElement() { return { setAttribute() {}, scrollIntoView() {} }; },
    },
    FormData: class { get() { return null; } },
    window: { SiteValidation: validation, addEventListener() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    qaApi: async (route, options) => { requests.push({ route, options }); return respond(route, options); },
    qaToast: (message) => messages.push(message),
  };
  vm.runInNewContext(`${source}
    api = qaApi; showToast = qaToast; render = () => {};
    module.exports = { state, renderFooter, renderAdmin, renderSignIn, renderCheckout,
      renderCart, startChapterCheckout, refreshStagingState,
      setResources(value) { resources = value; } };
  `, context);
  const view = context.module.exports;
  return { ...view, nodes, messages, requests, events, respond(handler) { respond = handler; } };
}

function customer(f) {
  f.state.user = { id: "customer-one", role: "customer", name: "Parent", email: "parent@example.test" };
  f.state.subscriptionsEnabled = true;
  f.state.plansReady = true;
  f.state.cartReviewStatus = "ready";
  f.state.chapterSelected = [1];
  f.state.cartQuotes = { 1: 1000 };
  f.setResources([{
    id: 1, title: "Fractions", stage: "KS3", year: "Year 7", subject: "Mathematics",
    hasPdf: true, published: true, chapterEnabled: true, chapterPrice: 10,
  }]);
}

test("public and administrator copy uses the website identity while preserving customer recovery and the centered account prompt", () => {
  const f = fixture();
  f.renderFooter();
  const html = f.nodes.get("#site-footer").innerHTML + f.renderAdmin();
  assert.doesNotMatch(html.replace(/<[^>]*>/g, ""), /staging|demo/i);
  assert.doesNotMatch(f.renderAdmin(), /href="#\/forgot-password"/);
  const signin = f.renderSignIn(new URLSearchParams());
  assert.match(signin, /href="#\/forgot-password">Forgot password\?/);
  assert.match(signin, /<\/form>\s*<p>New to IGCSE Library\?/);
  const styles = fs.readFileSync(path.join(__dirname, "..", "styles.css"), "utf8");
  assert.match(styles, /\.auth-card #auth-form \+ p\s*\{[^}]*text-align:\s*center/s);
});

test("the UI accepts a production status, keeps integrations disabled by default and ignores demo activation", async () => {
  const f = fixture();
  assert.equal(f.state.staging.stripeConfigured, false);
  assert.equal(f.state.staging.stripeMode, "unconfigured");
  assert.equal(f.state.google.enabled, false);
  f.respond(async (route) => route === "/api/status"
    ? { mode: "production", user: null, stripeConfigured: false, allowStagingActivation: true }
    : { plans: [], resources: [], subjects: [], homepage: {} });
  await f.refreshStagingState();
  assert.equal(f.state.staging.ready, true);
  assert.equal(f.state.staging.stripeConfigured, false);
  assert.equal(f.state.staging.allowStagingActivation, false);
  assert.equal(f.state.google.enabled, false);
  assert.deepEqual(f.requests.map((item) => item.route), ["/api/status", "/api/catalog"]);
});

test("status and catalog failures stay visible to callers without falling back to sample content", async () => {
  const f = fixture();
  f.respond(async () => { throw new Error("The database is unavailable."); });
  await assert.rejects(f.refreshStagingState(), /The database is unavailable/);
  assert.equal(f.state.staging.ready, false);
  f.respond(async () => ({ mode: "unknown" }));
  await assert.rejects(f.refreshStagingState(), /temporarily unavailable/);
  f.respond(async (route) => route === "/api/status" ? { mode: "production", user: null } : {});
  await assert.rejects(f.refreshStagingState(), /library could not be loaded/);
  assert.equal(f.state.staging.ready, false);
});

test("subscription checkout is disabled before Stripe setup without test cards or a demo alternative", async () => {
  const f = fixture();
  customer(f);
  f.state.staging.allowStagingActivation = true;
  const html = f.renderCheckout(new URLSearchParams("plan=complete"));
  assert.match(html, /type="submit" disabled>Payments unavailable/);
  assert.match(html, /Payments are not available yet/);
  assert.doesNotMatch(html, /demo|sandbox|4242|private \.env|Secure Stripe checkout/i);
  const errors = [];
  const form = { id: "checkout-form", dataset: { plan: "complete", billing: "monthly" },
    querySelector: () => null, querySelectorAll: () => [], prepend(node) { errors.push(node.textContent); } };
  await f.events.submit({ target: form, preventDefault() {} });
  assert.equal(f.requests.length, 0);
  assert.match(errors.at(-1), /Payments are not available yet/);
});

test("unconfigured cart checkout is disabled and direct attempts preserve the cart without sending a payment request", async () => {
  const f = fixture();
  customer(f);
  const html = f.renderCart();
  assert.match(html, /data-action="buy-chapters" disabled>Payments unavailable/);
  assert.match(html, /Payments are not available yet/);
  assert.doesNotMatch(html, /sandbox|no real money|Secure payment through Stripe/i);
  await f.startChapterCheckout();
  assert.equal(f.requests.length, 0);
  assert.deepEqual(Array.from(f.state.chapterSelected), [1]);
  assert.match(f.messages.at(-1), /Payments are not available yet/);
});

test("configured Stripe test mode remains explicit and live checkout has no test instructions", () => {
  const f = fixture();
  customer(f);
  f.state.staging.stripeConfigured = true;
  f.state.staging.stripeMode = "test";
  assert.match(f.renderCheckout(new URLSearchParams("plan=complete")), /Stripe sandbox/);
  assert.match(f.renderCart(), /Stripe sandbox: no real money is charged/);
  f.state.staging.stripeMode = "live";
  const html = f.renderCheckout(new URLSearchParams("plan=complete")) + f.renderCart();
  assert.match(html, /Secure Stripe checkout/);
  assert.doesNotMatch(html, /sandbox|4242|no real money/i);
});

test("production page defaults use the intended contact domain and preserve saved owner content", () => {
  const pages = defaultWebsitePages();
  assert.equal(pages.contact.email, "hello@igcselibrary.com");
  assert.doesNotMatch(JSON.stringify(pages), /placeholder|before launch|must be reviewed|approved policy/i);
  assert.match(pages.policies.sections.find((item) => item.heading === "Payments, cancellation and refunds").body, /Contact the team/);
  const saved = structuredClone(pages);
  saved.contact.email = "support@example.test";
  saved.policies.sections[0].body = "Owner-approved privacy details.";
  const published = publicWebsitePages({ websitePages: saved, subscriptionsEnabled: false });
  assert.equal(published.contact.email, "support@example.test");
  assert.equal(published.policies.sections[0].body, "Owner-approved privacy details.");
});
