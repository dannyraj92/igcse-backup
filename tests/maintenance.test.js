require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const Stripe = require("stripe");
const { createStore, createAppServer } = require("../server");
const { defaultMaintenance, maintenanceSettings, maintenanceEnd } = require("../maintenance");
const { pdfFixture } = require("./helpers/pdf-fixture");

const env = { NODE_ENV: "test", STRIPE_SECRET_KEY: "sk_test_maintenancefixture",
  STRIPE_PUBLISHABLE_KEY: "pk_test_maintenancefixture", STRIPE_WEBHOOK_SECRET: "whsec_maintenancefixture",
  PUBLIC_BASE_URL: "http://localhost:4173" };
const verifier = new Stripe(env.STRIPE_SECRET_KEY).webhooks;
const input = (settings = {}) => {
  const { startedAt, endsAt, serverNow, ...body } = { ...defaultMaintenance(), ...settings };
  return body;
};

async function fixture(context) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-maintenance-"));
  const dbPath = path.join(directory, "db.json"), storagePath = path.join(directory, "materials");
  const store = createStore(dbPath, storagePath);
  let now = Date.parse("2027-01-31T12:00:00Z");
  const sessions = [];
  const sdk = { webhooks: verifier, checkout: { sessions: {
    async create(details) {
      const session = { id: "cs_test_maintenancefixture", url: "https://checkout.stripe.com/c/pay/cs_test_maintenancefixture",
        mode: details.mode, status: "open", payment_status: "unpaid", metadata: details.metadata,
        client_reference_id: details.client_reference_id, expires_at: Math.floor(Date.now() / 1000) + 86400,
        currency: "myr", amount_total: details.line_items.reduce((sum, item) => sum + item.price_data.unit_amount, 0), livemode: false };
      sessions.push(session);
      return session;
    },
    async retrieve(id) { return sessions.find((session) => session.id === id); },
  } } };
  let server, base;
  const start = async () => {
    server = createAppServer({ dbPath, storagePath, maintenanceNow: () => now,
      stripeEnv: env, stripeClient: sdk, emailWorker: false });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  };
  await start();
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const request = (route, method = "GET", body, cookie = "", origin) => fetch(base + route, {
    method, headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(cookie ? { Cookie: cookie } : {}), ...(origin ? { Origin: origin } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const login = async (role = "admin") => request("/api/auth/login", "POST", {
    email: process.env[role === "admin" ? "STAGING_ADMIN_EMAIL" : "STAGING_CUSTOMER_EMAIL"],
    password: process.env[role === "admin" ? "STAGING_ADMIN_PASSWORD" : "STAGING_CUSTOMER_PASSWORD"],
  });
  const cookie = (response) => response.headers.get("set-cookie").split(";")[0];
  const owner = cookie(await login()), customer = cookie(await login("customer"));
  return { store, dbPath, storagePath, request, owner, customer, login, cookie, sessions,
    setNow(value) { now = Date.parse(value); },
    async restart() { await new Promise((resolve) => server.close(resolve)); await start(); },
    save(settings = {}) { return request("/api/admin/maintenance", "PUT",
      input({ enabled: true, ...settings }), owner); } };
}

test("maintenance migration adds disabled defaults without replacing existing records or saved choices", async (context) => {
  const f = await fixture(context), before = f.store.read();
  assert.equal(before.maintenance.enabled, false);
  const legacy = structuredClone(before);
  delete legacy.maintenance;
  fs.writeFileSync(f.dbPath, JSON.stringify(legacy));
  const migrated = createStore(f.dbPath, f.storagePath).read();
  assert.deepEqual(migrated, before);
  await f.save({ timerEnabled: true });
  const saved = f.store.read();
  assert.deepEqual(createStore(f.dbPath, f.storagePath).read(), saved);
  for (const key of ["users", "resources", "plans", "subscriptions", "invoices", "chapterOrders", "tutors"]) {
    assert.deepEqual(saved[key], before[key], key);
  }
});

test("only admins may edit settings or preview the page; cross-site saves are rejected", async (context) => {
  const f = await fixture(context), body = defaultMaintenance(), before = f.store.read();
  assert.equal((await f.request("/api/admin/maintenance", "PUT", body)).status, 401);
  assert.equal((await f.request("/api/admin/maintenance", "PUT", body, f.customer)).status, 403);
  assert.equal((await f.request("/api/admin/maintenance", "PUT", body, f.owner, "https://other.example.test")).status, 403);
  assert.equal((await f.request("/api/admin/maintenance/preview")).status, 401);
  assert.equal((await f.request("/api/admin/maintenance/preview", "GET", undefined, f.customer)).status, 403);
  assert.deepEqual(f.store.read(), before);
  const preview = await f.request("/api/admin/maintenance/preview", "GET", undefined, f.owner);
  assert.equal(preview.status, 200);
  assert.match(await preview.text(), /data-preview="true"/);
  assert.equal(f.store.read().maintenance.enabled, false);
});

test("settings reject invalid flags, timer units, zero active timers, injected dates and invalid text", async (context) => {
  const f = await fixture(context), before = f.store.read();
  const valid = input({ enabled: true, timerEnabled: true });
  const invalid = [null, [], {}, { ...valid, enabled: "true" }, { ...valid, timerEnabled: 1 },
    { ...valid, endAction: "guess" }, { ...valid, endsAt: "2099-01-01" },
    { ...valid, restartTimer: "true" }, { ...valid, content: {} },
    { ...valid, content: { ...valid.content, headline: " " } },
    { ...valid, content: { ...valid.content, description: "x".repeat(1001) } },
    { ...valid, duration: { months: 0, days: 0, hours: 0, minutes: 0 } }];
  for (const unit of ["months", "days", "hours", "minutes"]) {
    for (const value of [-1, 1.5, "1", 999999]) invalid.push({ ...valid, duration: { ...valid.duration, [unit]: value } });
  }
  for (const body of invalid) {
    assert.equal((await f.request("/api/admin/maintenance", "PUT", body, f.owner)).status, 400, JSON.stringify(body));
  }
  assert.deepEqual(f.store.read(), before);
});

test("calendar month durations clamp month ends and then add days, hours and minutes", () => {
  assert.equal(maintenanceEnd(Date.parse("2027-01-31T12:00:00Z"), { months: 1, days: 1, hours: 2, minutes: 3 }), "2027-03-01T14:03:00.000Z");
  assert.equal(maintenanceEnd(Date.parse("2028-01-31T12:00:00Z"), { months: 1, days: 0, hours: 0, minutes: 0 }), "2028-02-29T12:00:00.000Z");
  const initial = maintenanceSettings(input({ enabled: true, timerEnabled: true }), undefined, 0);
  const edited = maintenanceSettings(input({ ...initial, content: { ...initial.content, headline: "Updated" } }), initial, 60000);
  assert.equal(edited.endsAt, initial.endsAt);
  assert.equal(maintenanceSettings(input({ ...initial, restartTimer: true }), initial, 60000).endsAt, "1970-01-01T00:31:00.000Z");
});

test("maintenance blocks public pages and customer APIs, including existing sessions and bypass attempts", async (context) => {
  const f = await fixture(context);
  await f.save();
  for (const route of ["/", "/index.html", "/materials", "/unknown"]) {
    for (const cookie of ["", f.customer]) {
      const response = await f.request(route, "GET", undefined, cookie);
      assert.equal(response.status, 503, route);
      assert.match(await response.text(), /Back to learning/);
      assert.equal(response.headers.get("retry-after"), "60");
      assert.match(response.headers.get("cache-control"), /no-store/);
    }
  }
  for (const route of ["/api/catalog", "/api/account/chapters", "/api/materials/1/viewer",
    "/api/materials/1/pages/1", "/api/account/invoices", "/api/account/profile"]) {
    const response = await f.request(route, "GET", undefined, f.customer);
    assert.equal(response.status, 503, route);
    assert.equal((await response.json()).code, "MAINTENANCE");
  }
  assert.equal((await f.request("/api/auth/signup", "POST", {})).status, 503);
  assert.equal((await f.request("/api/payments/chapters/checkout", "POST", {}, f.customer)).status, 503);
  assert.equal((await f.login("customer")).status, 503);
  for (const route of ["/admin", "/admin/", "/app.js", "/maintenance.css", "/maintenance-page.js", "/assets/igcse-logo.png"]) {
    assert.equal((await f.request(route)).status, 200, route);
  }
  assert.equal((await f.request("/api/catalog", "GET", undefined, f.owner)).status, 200);
  assert.equal((await f.request("/", "GET", undefined, f.owner)).status, 200);
  assert.equal((await f.login()).status, 200);
  const publicStatus = await (await f.request("/api/maintenance")).json();
  assert.equal(publicStatus.bypass, false);
  assert.equal((await (await f.request("/api/maintenance", "GET", undefined, f.owner)).json()).bypass, true);
  const account = await (await f.request("/api/status", "GET", undefined, f.customer)).json();
  assert.equal(account.maintenance.enabled, true);
  assert.equal(account.chapters, null);
  assert.equal((await f.request("/api/auth/logout", "POST", {}, f.customer)).status, 200);
});

test("saved text is escaped on the maintenance page and preview, with all editable text reflected", async (context) => {
  const f = await fixture(context);
  const content = { ...defaultMaintenance().content, headline: '<script>alert("bad")</script>',
    description: "Updating Mathematics & Science", bookTitle: "Back next week" };
  await f.save({ content, timerEnabled: true, endAction: "manual" });
  const html = await (await f.request("/")).text();
  assert.match(html, /&lt;script&gt;alert\(&quot;bad&quot;\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /Updating Mathematics &amp; Science/);
  assert.match(html, /Back next week/);
  assert.match(html, /data-end-action="manual"/);
  assert.match(html, /href="\/admin#\/admin"/);
});

test("automatic timers persist across restarts and reopen on the first request after expiry", async (context) => {
  const f = await fixture(context);
  await f.save({ timerEnabled: true, duration: { months: 0, days: 0, hours: 0, minutes: 1 } });
  const end = f.store.read().maintenance.endsAt;
  await f.restart();
  assert.equal(f.store.read().maintenance.endsAt, end);
  f.setNow("2027-01-31T12:00:59Z");
  assert.equal((await f.request("/")).status, 503);
  f.setNow("2027-01-31T12:01:00Z");
  assert.equal((await f.request("/")).status, 200);
  assert.equal(f.store.read().maintenance.enabled, false);
  await f.request("/api/maintenance");
  assert.equal(f.store.read().activity.filter((item) => item.message === "Maintenance ended automatically").length, 1);
});

test("manual expiry stays closed until admin disables it; a timer can also be turned off early", async (context) => {
  const f = await fixture(context);
  await f.save({ timerEnabled: true, endAction: "manual" });
  f.setNow("2027-03-02T00:00:00Z");
  assert.equal((await f.request("/")).status, 503);
  assert.equal(f.store.read().maintenance.enabled, true);
  await f.save({ timerEnabled: false });
  assert.equal(f.store.read().maintenance.endsAt, null);
  assert.equal((await f.request("/")).status, 503);
  await f.save({ enabled: false });
  assert.equal((await f.request("/")).status, 200);
});

test("verified Stripe payment confirmations still unlock purchases and create invoices during maintenance", async (context) => {
  const f = await fixture(context);
  fs.writeFileSync(path.join(f.storagePath, "material.pdf"), pdfFixture(3));
  f.store.update((database) => {
    Object.assign(database.resources[0], { storedFile: "material.pdf", fileName: "material.pdf",
      pageCount: 3, chapterEnabled: true, chapterPrice: 10 });
  });
  const checkout = await f.request("/api/payments/chapters/checkout", "POST",
    { resourceIds: [1], quote: [{ id: 1, unitAmount: 1000 }] }, f.customer);
  assert.equal(checkout.status, 200);
  const session = f.sessions[0];
  await f.save();
  Object.assign(session, { status: "complete", payment_status: "paid",
    customer: "cus_maintenancefixture", payment_intent: "pi_maintenancefixture" });
  const payload = JSON.stringify({ id: "evt_maintenancefixture", type: "checkout.session.completed",
    livemode: false, created: Math.floor(Date.now() / 1000), data: { object: session } });
  const server = await f.request("/api/maintenance");
  const base = new URL(server.url).origin;
  const send = (signature) => fetch(base + "/api/webhooks/stripe", { method: "POST", body: payload,
    headers: { "Content-Type": "application/json", ...(signature ? { "stripe-signature": signature } : {}) } });
  assert.equal((await send()).status, 400);
  assert.equal((await send("invalid")).status, 400);
  const signature = verifier.generateTestHeaderString({ payload, secret: env.STRIPE_WEBHOOK_SECRET });
  assert.equal((await send(signature)).status, 200);
  assert.equal(f.store.read().chapterOrders[0].status, "paid");
  assert.equal(f.store.read().invoices.length, 1);
  assert.equal((await send(signature)).status, 200);
  assert.equal(f.store.read().invoices.length, 1);
});

test("dashboard UI uses Admin Dashboard and includes editable maintenance controls with all timer units", () => {
  const events = {}, source = fs.readFileSync(path.join(__dirname, "../app.js"), "utf8").replace(/\nbootstrap\(\);\s*$/, "");
  const sandbox = { module: { exports: {} }, URLSearchParams, location: { hash: "#/admin" },
    setTimeout() {}, document: { querySelector: () => ({}), addEventListener: (name, fn) => { events[name] = fn; } },
    window: { addEventListener() {} }, localStorage: { getItem: () => null } };
  vm.runInNewContext(`${source}; module.exports={state,renderAdmin,renderMaintenanceSettings};`, sandbox);
  const view = sandbox.module.exports;
  view.state.user = { id: "usr_admin", role: "admin" };
  view.state.adminSection = "maintenance";
  view.state.adminData = { maintenance: defaultMaintenance() };
  const html = view.renderAdmin();
  assert.match(html, /<h1>Admin Dashboard<\/h1>/);
  assert.doesNotMatch(html, /Owner [Dd]ashboard/);
  assert.match(html, /data-section="pages">Website Pages/);
  assert.match(html, /data-action="website-page" data-page="maintenance"/);
  assert.match(html, /Enable timer/);
  for (const key of ["months", "days", "hours", "minutes", "endAction", "enabled", "timerEnabled", "headline", "description"]) {
    assert.match(html, new RegExp(`name="${key}"`));
  }
  assert.match(html, /Save maintenance settings/);
  assert.match(html, /Preview saved page/);
});
