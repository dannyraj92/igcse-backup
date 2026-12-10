require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const vm = require("node:vm");
const Stripe = require("stripe");
const { createStore, createAppServer } = require("../server");
const { pdfFixture } = require("./helpers/pdf-fixture");
const validation = require("../site-validation");
const { chapterSettings, chapterCart, ownsChapter } = require("../chapter-purchases");

// Synthetic credentials and mocked Stripe only. Tests never read the real .env.
const env = {
  NODE_ENV: "test", STRIPE_SECRET_KEY: "sk_test_chapterfixture",
  STRIPE_PUBLISHABLE_KEY: "pk_test_chapterfixture", STRIPE_WEBHOOK_SECRET: "whsec_chapterfixture",
  PUBLIC_BASE_URL: "http://localhost:4173",
};
const verifier = new Stripe(env.STRIPE_SECRET_KEY).webhooks;
const cart = (ids = [1], price = 1000) => ({ resourceIds: ids, quote: ids.map((id) => ({ id, unitAmount: price })) });

async function fixture(context) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-chapters-"));
  const dbPath = path.join(directory, "db.json"), storagePath = path.join(directory, "materials");
  const store = createStore(dbPath, storagePath);
  const bytes = pdfFixture(3);
  fs.writeFileSync(path.join(storagePath, "chapter.pdf"), bytes);
  store.update((database) => {
    for (const id of [1, 2]) Object.assign(database.resources.find((item) => item.id === id), {
      storedFile: "chapter.pdf", fileName: "chapter.pdf", pageCount: 3, chapterEnabled: true, chapterPrice: 10,
    });
    database.users.push({ ...database.users[1], id: "usr_other", name: "Another Parent", email: "other@fixture.example.test" });
    database.users.push({ ...database.users[1], id: "usr_tutor", role: "tutor", email: "tutor@fixture.example.test" });
  });
  const sessions = new Map(), keys = new Map(), calls = [];
  let waitCreate, creationError, readError, afterCreate;
  const sdk = {
    webhooks: verifier,
    checkout: { sessions: {
      async create(details, options) {
        calls.push({ details, options });
        if (waitCreate) await waitCreate;
        let session = keys.get(options.idempotencyKey);
        if (!session) {
          const id = `cs_test_chapter${sessions.size + 1}`;
          session = { id, mode: details.mode, status: "open", payment_status: "unpaid", metadata: details.metadata,
            client_reference_id: details.client_reference_id, url: `https://checkout.stripe.com/c/pay/${id}`,
            expires_at: Math.floor(Date.now() / 1000) + 86400, livemode: false,
            currency: "myr", amount_total: details.line_items.reduce((sum, item) => sum + item.price_data.unit_amount, 0) };
          sessions.set(id, session);
          keys.set(options.idempotencyKey, session);
        }
        if (afterCreate) await afterCreate(session);
        if (creationError) throw creationError;
        return session;
      },
      async retrieve(id) { if (readError) throw readError; return sessions.get(id); },
      async expire(id) {
        const session = sessions.get(id);
        if (session.status !== "open") throw new Error("Not open.");
        session.status = "expired"; session.url = null;
        return session;
      },
    } },
  };
  const server = createAppServer({ dbPath, storagePath, stripeEnv: env, stripeClient: sdk, emailWorker: false });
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
  async function login(email, password = process.env.STAGING_CUSTOMER_PASSWORD) {
    const response = await request("/api/auth/login", "POST", { email, password });
    assert.equal(response.status, 200);
    return response.headers.get("set-cookie").split(";")[0];
  }
  const customer = await login(process.env.STAGING_CUSTOMER_EMAIL);
  const owner = await login(process.env.STAGING_ADMIN_EMAIL, process.env.STAGING_ADMIN_PASSWORD);
  const other = await login("other@fixture.example.test");
  const tutor = await login("tutor@fixture.example.test");
  const webhook = async (session, type = "checkout.session.completed", overrides = {}, signature) => {
    const event = { id: `evt_chapter${Math.random().toString(36).slice(2)}`, type, livemode: false,
      created: Math.floor(Date.now() / 1000), data: { object: session }, ...overrides };
    const payload = JSON.stringify(event);
    return fetch(base + "/api/webhooks/stripe", { method: "POST", body: payload, headers: {
      "Content-Type": "application/json",
      ...(signature === null ? {} : { "stripe-signature": signature || verifier.generateTestHeaderString({ payload, secret: env.STRIPE_WEBHOOK_SECRET }) }),
    } });
  };
  const start = (body = cart(), cookie = customer) => request("/api/payments/chapters/checkout", "POST", body, cookie);
  const complete = (id = [...sessions.keys()].at(-1), extra = {}) => {
    const session = sessions.get(id);
    Object.assign(session, { status: "complete", payment_status: "paid", customer: "cus_chapterfixture",
      payment_intent: "pi_chapterfixture", customer_details: { name: "Test Parent", email: process.env.STAGING_CUSTOMER_EMAIL } }, extra);
    return session;
  };
  return { store, storagePath, bytes, dbPath, server, request, customer, owner, other, tutor, sessions, calls, start, complete, webhook,
    setWait: (value) => { waitCreate = value; }, setError: (value) => { creationError = value; },
    setReadError: (value) => { readError = value; }, setAfterCreate: (value) => { afterCreate = value; } };
}

test("chapter prices and carts reject malformed input, spoofed fields, duplicates and invalid amounts", () => {
  assert.deepEqual(chapterSettings({ enabled: true, price: 12.55 }), { chapterEnabled: true, chapterPrice: 12.55 });
  for (const price of [-1, 0, 1.99, 12.555, "10", NaN, Infinity, 1000000]) assert.throws(() => chapterSettings({ enabled: true, price }));
  for (const body of [null, [], {}, { enabled: "true", price: 10 }, { enabled: true, price: 10, userId: "fake" }]) assert.throws(() => chapterSettings(body));
  assert.deepEqual(chapterCart(cart([2, 1])).ids, [1, 2]);
  for (const body of [null, [], {}, cart([]), cart([1, 1]), cart(["1"]), { ...cart(), total: 1 },
    { ...cart(), quote: [] }, { ...cart(), quote: [{ id: 2, unitAmount: 1 }] }, cart(Array.from({ length: 51 }, (_, i) => i + 1))]) {
    assert.throws(() => chapterCart(body));
  }
});

test("only owners can enable chapters and edit prices; CSRF, invalid input and unknown chapters cannot change data", async (context) => {
  const f = await fixture(context), route = "/api/admin/chapters/1", body = { enabled: true, price: 17.55 };
  const before = f.store.read();
  assert.equal((await f.request(route, "PUT", body)).status, 401);
  for (const cookie of [f.customer, f.tutor]) assert.equal((await f.request(route, "PUT", body, cookie)).status, 403);
  assert.equal((await f.request(route, "PUT", body, f.owner, "https://evil.example")).status, 403);
  for (const bad of [{ ...body, price: 1.5 }, { ...body, enabled: "true" }, { ...body, extra: "invalid" }]) {
    assert.equal((await f.request(route, "PUT", bad, f.owner)).status, 400);
  }
  assert.equal((await f.request("/api/admin/chapters/999", "PUT", body, f.owner)).status, 404);
  assert.deepEqual(f.store.read(), before);
  assert.equal((await f.request(route, "PUT", body, f.owner)).status, 200);
  const after = f.store.read();
  assert.equal(after.resources[0].chapterPrice, 17.55);
  assert.equal(after.resources[0].storedFile, "chapter.pdf");
  assert.deepEqual(after.users, before.users);
  assert.deepEqual(after.subscriptions, before.subscriptions);
  assert.deepEqual(after.plans, before.plans);
  assert.deepEqual(after.invoices, before.invoices);
  assert.deepEqual(fs.readFileSync(path.join(f.storagePath, "chapter.pdf")), f.bytes);
});

test("owners can upload or replace a chapter PDF with its price; leaving the optional upload blank preserves it", async (context) => {
  const f = await fixture(context);
  const bytes = pdfFixture(2);
  const response = await f.request("/api/admin/chapters/1", "PUT", {
    enabled: true, price: 15.50, fileName: "chapter-replacement.pdf",
    fileData: `data:application/pdf;base64,${bytes.toString("base64")}`,
  }, f.owner);
  assert.equal(response.status, 200);
  const chapter = (await response.json()).resource;
  assert.equal(chapter.chapterPrice, 15.50);
  assert.equal(chapter.chapterEnabled, true);
  assert.equal(chapter.pageCount, 2);
  assert.equal(chapter.fileName, "chapter-replacement.pdf");
  assert.notEqual(chapter.storedFile, "chapter.pdf");
  assert.deepEqual(fs.readFileSync(path.join(f.storagePath, chapter.storedFile)), bytes);
  assert.deepEqual(fs.readFileSync(path.join(f.storagePath, "chapter.pdf")), f.bytes);
  assert.equal(fs.statSync(path.join(f.storagePath, chapter.storedFile)).mode & 0o777, 0o600);
  assert.equal((await f.request("/api/admin/chapters/1", "PUT", { enabled: true, price: 17.50 }, f.owner)).status, 200);
  const after = f.store.read().resources[0];
  assert.equal(after.storedFile, chapter.storedFile);
  assert.equal(after.fileName, chapter.fileName);
  assert.equal(after.pageCount, 2);
  assert.equal(after.chapterPrice, 17.50);
  const catalog = await (await f.request("/api/catalog")).json();
  assert.equal(catalog.resources[0].hasPdf, true);
  assert.equal(catalog.resources[0].storedFile, undefined);
  assert.equal((await f.request("/api/materials/1/content", "GET", undefined, f.other)).status, 403);
});

test("chapter settings can be saved with sales enabled and no PDF, but customers cannot buy until a PDF is uploaded", async (context) => {
  const f = await fixture(context);
  const route = "/api/admin/chapters/3";
  assert.equal((await f.request(route, "PUT", { enabled: false, price: 18 }, f.owner)).status, 200);
  let chapter = f.store.read().resources.find((item) => item.id === 3);
  assert.equal(chapter.chapterEnabled, false);
  assert.ok(!chapter.storedFile);
  assert.equal((await f.request(route, "PUT", { enabled: true, price: 18 }, f.owner)).status, 200);
  chapter = f.store.read().resources.find((item) => item.id === 3);
  assert.equal(chapter.chapterEnabled, true);
  assert.equal(chapter.chapterPrice, 18);
  assert.ok(!chapter.storedFile);
  assert.equal((await f.start(cart([3], 1800))).status, 409);
  assert.equal(f.store.read().chapterOrders.length, 0);
  assert.equal(f.store.read().invoices.length, 0);
  const catalog = await (await f.request("/api/catalog")).json();
  assert.equal(catalog.resources.find((item) => item.id === 3).hasPdf, false);
  assert.equal((await f.request(route, "PUT", {
    enabled: true, price: 18, fileName: "new-chapter.pdf",
    fileData: `data:application/pdf;base64,${f.bytes.toString("base64")}`,
  }, f.owner)).status, 200);
  chapter = f.store.read().resources.find((item) => item.id === 3);
  assert.equal(chapter.chapterEnabled, true);
  assert.equal(chapter.pageCount, 3);
  assert.ok(chapter.storedFile);
});

test("owners can remove a chapter PDF without deleting saved prices, purchases or invoices, then save without a replacement", async (context) => {
  const f = await fixture(context);
  fs.writeFileSync(path.join(f.storagePath, "chapter-one.pdf"), f.bytes);
  f.store.update((database) => { database.resources[0].storedFile = "chapter-one.pdf"; });
  assert.equal((await f.start()).status, 200);
  assert.equal((await f.webhook(f.complete())).status, 200);
  const before = f.store.read(), route = "/api/admin/materials/1/pdf";
  assert.equal((await f.request(route, "DELETE")).status, 401);
  for (const cookie of [f.customer, f.tutor]) {
    assert.equal((await f.request(route, "DELETE", undefined, cookie)).status, 403);
  }
  assert.equal((await f.request(route, "DELETE", undefined, f.owner, "https://evil.example")).status, 403);
  assert.deepEqual(f.store.read(), before);
  assert.equal((await f.request(route, "DELETE", undefined, f.owner)).status, 200);
  const after = f.store.read(), chapter = after.resources[0];
  assert.deepEqual(chapter, { ...before.resources[0], storedFile: "", fileName: "", pageCount: 0 });
  for (const key of ["users", "chapterOrders", "invoices", "subscriptions", "plans"]) {
    assert.deepEqual(after[key], before[key]);
  }
  assert.equal(fs.existsSync(path.join(f.storagePath, "chapter-one.pdf")), false);
  const archivePath = path.join(f.storagePath, ".removed"), archived = fs.readdirSync(archivePath);
  assert.equal(archived.length, 1);
  assert.deepEqual(fs.readFileSync(path.join(archivePath, archived[0])), f.bytes);
  assert.equal((await f.request("/api/materials/1/viewer", "GET", undefined, f.customer)).status, 404);
  const catalog = await (await f.request("/api/catalog")).json();
  assert.equal(catalog.resources[0].hasPdf, false);
  assert.equal(catalog.resources[0].storedFile, undefined);
  assert.equal((await f.request(route, "DELETE", undefined, f.owner)).status, 200);
  assert.equal(fs.readdirSync(archivePath).length, 1);
  assert.equal((await f.request("/api/admin/chapters/1", "PUT", { enabled: true, price: 17.50 }, f.owner)).status, 200);
  assert.equal(f.store.read().resources[0].chapterEnabled, true);
  assert.equal(f.store.read().resources[0].chapterPrice, 17.50);
  assert.equal((await f.start(cart([1], 1750), f.other)).status, 409);
  assert.equal((await f.request("/api/admin/chapters/1", "PUT", {
    enabled: true, price: 17.50, fileName: "replacement.pdf",
    fileData: `data:application/pdf;base64,${f.bytes.toString("base64")}`,
  }, f.owner)).status, 200);
  assert.equal((await f.request("/api/materials/1/viewer", "GET", undefined, f.customer)).status, 200);
  assert.deepEqual(f.store.read().chapterOrders, before.chapterOrders);
  assert.deepEqual(f.store.read().invoices, before.invoices);
});

test("invalid or unauthorized chapter uploads leave prices, PDF files and access unchanged", async (context) => {
  const f = await fixture(context), route = "/api/admin/chapters/1";
  const before = f.store.read(), files = fs.readdirSync(f.storagePath);
  const body = { enabled: true, price: 22, fileName: "chapter.pdf",
    fileData: `data:application/pdf;base64,${f.bytes.toString("base64")}` };
  assert.equal((await f.request(route, "PUT", body)).status, 401);
  for (const cookie of [f.customer, f.tutor]) assert.equal((await f.request(route, "PUT", body, cookie)).status, 403);
  assert.equal((await f.request(route, "PUT", body, f.owner, "https://evil.example")).status, 403);
  for (const changes of [
    { fileData: "" }, { fileData: null }, { fileData: false }, { fileData: "not a PDF" },
    { fileData: `data:application/pdf;base64,${Buffer.from("Not PDF bytes").toString("base64")}` },
    { fileName: "chapter.docx" }, { fileName: "" }, { fileName: 123 }, { storedFile: "../../other.pdf" },
  ]) assert.equal((await f.request(route, "PUT", { ...body, ...changes }, f.owner)).status, 400);
  const oversized = Buffer.alloc(8 * 1024 * 1024 + 1);
  assert.equal((await f.request(route, "PUT", { ...body, fileData: `data:application/pdf;base64,${oversized.toString("base64")}` }, f.owner)).status, 413);
  assert.deepEqual(f.store.read(), before);
  assert.deepEqual(fs.readdirSync(f.storagePath), files);
  assert.deepEqual(fs.readFileSync(path.join(f.storagePath, "chapter.pdf")), f.bytes);
});

test("a failed chapter save removes only its new PDF and preserves the previous PDF, price and purchases", async (context) => {
  const f = await fixture(context);
  await f.start();
  await f.webhook(f.complete());
  const before = f.store.read(), files = fs.readdirSync(f.storagePath);
  const original = fs.renameSync;
  fs.renameSync = (source, target) => {
    if (target === f.dbPath) throw new Error("Simulated chapter save failure");
    return original(source, target);
  };
  try {
    assert.equal((await f.request("/api/admin/chapters/1", "PUT", {
      enabled: true, price: 22, fileName: "replacement.pdf",
      fileData: `data:application/pdf;base64,${pdfFixture(2).toString("base64")}`,
    }, f.owner)).status, 500);
  } finally { fs.renameSync = original; }
  assert.deepEqual(f.store.read(), before);
  assert.deepEqual(fs.readdirSync(f.storagePath), files);
  assert.deepEqual(fs.readFileSync(path.join(f.storagePath, "chapter.pdf")), f.bytes);
  assert.equal((await f.request("/api/materials/1/content", "GET", undefined, f.customer)).status, 200);
});

test("one-time Checkout uses saved server prices and creates no access, subscription or invoice before verified payment", async (context) => {
  const f = await fixture(context);
  assert.equal((await f.start(cart(), "")).status, 401);
  assert.equal((await f.start(cart(), f.tutor)).status, 403);
  assert.equal((await f.start(cart([1], 1))).status, 409);
  assert.equal((await f.start({ ...cart(), amount: 1 })).status, 400);
  assert.equal((await f.start(cart([999]))).status, 409);
  const response = await f.start(cart([1, 2]));
  assert.equal(response.status, 200);
  assert.match((await response.json()).url, /^https:\/\/checkout.stripe.com\//);
  const { details, options } = f.calls[0];
  assert.equal(details.mode, "payment");
  assert.equal(details.customer_creation, "always");
  assert.equal(details.subscription_data, undefined);
  assert.deepEqual(details.line_items.map((item) => item.price_data.unit_amount), [1000, 1000]);
  assert.equal(details.line_items[0].price_data.recurring, undefined);
  assert.equal(details.line_items[0].quantity, 1);
  assert.equal(details.metadata.purpose, "chapters");
  assert.equal(details.metadata.userId, "usr_parent");
  assert.match(options.idempotencyKey, /^chapters-chapter_/);
  assert.match(details.success_url, /#\/chapter-success\?order=/);
  assert.equal(f.store.read().subscriptions.length, 0);
  assert.equal(f.store.read().invoices.length, 0);
  assert.equal(ownsChapter(f.store.read(), "usr_parent", 1), false);
  assert.equal((await f.request("/api/materials/1/content", "GET", undefined, f.customer)).status, 403);
  f.complete();
  assert.equal((await f.request("/api/account/chapters", "GET", undefined, f.customer)).status, 200);
  assert.equal(ownsChapter(f.store.read(), "usr_parent", 1), false);
});

test("verified paid webhooks grant only purchased PDFs, archive a private invoice once and preserve access after subscription expiry", async (context) => {
  const f = await fixture(context);
  await f.start();
  const session = f.complete();
  assert.equal((await f.webhook(session)).status, 200);
  assert.equal((await f.webhook(session)).status, 200);
  const saved = f.store.read();
  assert.equal(saved.chapterOrders[0].status, "paid");
  assert.equal(saved.invoices.length, 1);
  assert.equal(saved.subscriptions.length, 0);
  assert.equal(saved.invoices[0].billing, "one_time");
  assert.equal(saved.invoices[0].amountPaid, 1000);
  assert.equal((await f.request("/api/materials/1/content", "GET", undefined, f.customer)).status, 200);
  assert.equal((await f.request("/api/materials/2/content", "GET", undefined, f.customer)).status, 403);
  f.store.update((database) => {
    database.subscriptions.push({ userId: "usr_parent", planId: "ks3", status: "active", currentPeriodEnd: "2020-01-01T00:00:00Z" });
    database.resources[0].published = false;
    database.resources[0].chapterEnabled = false;
    database.resources[0].chapterPrice = 25;
    database.materialSubjects[0].enabledYears["Year 7"] = false;
  });
  const viewer = await f.request("/api/materials/1/viewer", "GET", undefined, f.customer);
  assert.equal(viewer.status, 200);
  const metadata = await viewer.json();
  assert.equal(metadata.accessMode, "full");
  assert.equal(metadata.currentPeriodEnd, null);
  assert.equal(metadata.printPageCount, 3);
  assert.equal(metadata.purchased, true);
  const account = (await (await f.request("/api/account/chapters", "GET", undefined, f.customer)).json()).chapters;
  assert.deepEqual(account.resourceIds, [1]);
  assert.equal(account.resources[0].storedFile, undefined);
  assert.equal(account.orders[0].total, 1000);
  assert.equal(account.orders[0].customer, undefined);
  assert.equal(f.store.read().invoices[0].amountPaid, 1000);
  const raw = await f.request("/storage/materials/chapter.pdf");
  assert.doesNotMatch(raw.headers.get("content-type") || "", /application\/pdf/);
  assert.equal(Buffer.from(await raw.arrayBuffer()).equals(f.bytes), false);
});

test("a mixed-price cart charges RM45 once, unlocks every item only after a verified webhook and saves one private itemized invoice", async (context) => {
  const f = await fixture(context);
  f.store.update((database) => {
    database.resources[1].chapterPrice = 15;
    Object.assign(database.resources[2], {
      subject: "Science", storedFile: "chapter.pdf", fileName: "chapter.pdf",
      pageCount: 3, chapterEnabled: true, chapterPrice: 20,
    });
  });
  const body = { resourceIds: [1, 2, 3], quote: [
    { id: 1, unitAmount: 1000 }, { id: 2, unitAmount: 1500 }, { id: 3, unitAmount: 2000 },
  ] };
  assert.equal((await f.start(body)).status, 200);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].details.mode, "payment");
  assert.deepEqual(f.calls[0].details.line_items.map((line) => [line.quantity, line.price_data.unit_amount]), [[1, 1000], [1, 1500], [1, 2000]]);
  assert.match(f.calls[0].details.cancel_url, /#\/cart$/);
  assert.equal(f.store.read().chapterOrders[0].total, 4500);
  assert.equal(f.store.read().invoices.length, 0);
  assert.deepEqual((await (await f.request("/api/account/chapters", "GET", undefined, f.customer)).json()).chapters.resourceIds, []);
  const paid = f.complete();
  assert.equal((await f.webhook(paid, "checkout.session.completed", {}, null)).status, 400);
  assert.equal(f.store.read().invoices.length, 0);
  assert.equal((await f.webhook(paid)).status, 200);
  assert.equal((await f.webhook(paid)).status, 200);
  const saved = f.store.read(), invoice = saved.invoices[0];
  assert.equal(saved.chapterOrders.length, 1);
  assert.equal(saved.invoices.length, 1);
  assert.equal(saved.subscriptions.length, 0);
  assert.equal(invoice.amountPaid, 4500);
  assert.equal(invoice.total, 4500);
  assert.equal(invoice.billing, "one_time");
  assert.deepEqual(invoice.lines.map((line) => [line.quantity, line.amount]), [[1, 1000], [1, 1500], [1, 2000]]);
  for (const id of [1, 2, 3]) {
    assert.equal(ownsChapter(saved, "usr_parent", id), true);
    assert.equal(ownsChapter(saved, "usr_other", id), false);
  }
  assert.equal((await f.request(`/api/account/invoices/${invoice.id}`, "GET", undefined, f.customer)).status, 200);
  assert.equal((await f.request(`/api/account/invoices/${invoice.id}?userId=usr_parent`, "GET", undefined, f.other)).status, 404);
  assert.equal((await f.start(body)).status, 409);
});

test("unsigned, wrong-mode, mismatched-amount and wrong-owner webhook data never unlock chapters", async (context) => {
  const f = await fixture(context);
  await f.start();
  const session = f.complete();
  const before = f.store.read();
  assert.equal((await f.webhook(session, "checkout.session.completed", {}, null)).status, 400);
  assert.equal((await f.webhook(session, "checkout.session.completed", { livemode: true })).status, 400);
  for (const bad of [{ amount_total: 1 }, { currency: "usd" }, { client_reference_id: "usr_other" },
    { metadata: { ...session.metadata, userId: "usr_other" } }, { customer: null }, { payment_intent: null }]) {
    const original = { ...session };
    Object.assign(session, bad);
    assert.equal((await f.webhook(session)).status, 400);
    Object.assign(session, original);
  }
  assert.deepEqual(f.store.read(), before);
});

test("customers cannot view another customer's purchases, invoice or PDF by editing identifiers", async (context) => {
  const f = await fixture(context);
  await f.start();
  await f.webhook(f.complete());
  const invoice = f.store.read().invoices[0];
  assert.equal((await f.request("/api/account/chapters")).status, 401);
  assert.equal((await f.request("/api/account/chapters", "GET", undefined, f.owner)).status, 403);
  const account = await (await f.request("/api/account/chapters?userId=usr_parent", "GET", undefined, f.other)).json();
  assert.deepEqual(account.chapters.resourceIds, []);
  assert.deepEqual(account.chapters.orders, []);
  assert.equal((await f.request(`/api/account/invoices/${invoice.id}?userId=usr_parent`, "GET", undefined, f.other)).status, 404);
  assert.equal((await f.request(`/api/account/invoices/${invoice.id}`, "GET", undefined, f.customer)).status, 200);
  assert.equal((await f.request("/api/materials/1/content?userId=usr_parent", "GET", undefined, f.other)).status, 403);
  assert.equal((await f.request("/api/payments/chapters/cancel", "POST", { userId: "usr_parent" }, f.other)).status, 400);
});

test("price edits affect only new checkouts; retries preserve the original quote and recorded invoices", async (context) => {
  const f = await fixture(context);
  await f.start();
  await f.request("/api/admin/chapters/1", "PUT", { enabled: true, price: 25 }, f.owner);
  assert.equal((await f.start()).status, 200);
  assert.equal(f.calls.length, 1);
  assert.equal(f.store.read().chapterOrders[0].total, 1000);
  assert.equal((await f.start(cart([2]))).status, 409);
  assert.equal((await f.request("/api/payments/chapters/cancel", "POST", {}, f.customer)).status, 200);
  assert.equal((await f.start()).status, 409);
  assert.equal((await f.start(cart([1], 2500))).status, 200);
  assert.equal(f.calls[1].details.line_items[0].price_data.unit_amount, 2500);
  await f.webhook(f.complete());
  await f.request("/api/admin/chapters/1", "PUT", { enabled: true, price: 30 }, f.owner);
  assert.equal(f.store.read().invoices[0].amountPaid, 2500);
  assert.equal((await f.start(cart([1], 3000))).status, 409);
});

test("hidden, unpublished, unpriced, missing-PDF and subscription-included chapters cannot be purchased", async (context) => {
  const f = await fixture(context);
  const original = f.store.read();
  for (const change of [
    (db) => { db.resources[0].published = false; },
    (db) => { db.resources[0].chapterEnabled = false; },
    (db) => { db.resources[0].storedFile = ""; },
    (db) => { db.materialSubjects[0].enabledYears["Year 7"] = false; },
    (db) => { db.subscriptions.push({ userId: "usr_parent", status: "active", planId: "ks3", currentPeriodEnd: "2099-01-01T00:00:00Z" }); },
  ]) {
    f.store.update((db) => { Object.assign(db, JSON.parse(JSON.stringify(original))); change(db); });
    assert.equal((await f.start()).status, 409);
    assert.equal(f.store.read().chapterOrders.length, 0);
  }
});

test("concurrent clicks and lost create responses reuse one stored idempotent checkout and price", async (context) => {
  const f = await fixture(context);
  let release;
  f.setWait(new Promise((resolve) => { release = resolve; }));
  const first = f.start();
  while (!f.calls.length) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal((await f.start()).status, 409);
  f.setError(new Error("Synthetic timeout."));
  release();
  assert.equal((await first).status, 502);
  f.setError(null);
  f.setWait(null);
  f.store.update((db) => { db.resources[0].chapterPrice = 22; });
  assert.equal((await f.start(cart([1], 2200))).status, 200);
  assert.equal(f.sessions.size, 1);
  assert.equal(f.calls[0].options.idempotencyKey, f.calls[1].options.idempotencyKey);
  assert.equal(f.calls[1].details.line_items[0].price_data.unit_amount, 1000);
});

test("completed unpaid sessions stay locked and block repurchase until a paid verified notification", async (context) => {
  const f = await fixture(context);
  await f.start();
  const session = f.complete(undefined, { payment_status: "unpaid" });
  await f.webhook(session);
  assert.equal(f.store.read().chapterOrders[0].status, "processing");
  assert.equal(f.store.read().invoices.length, 0);
  assert.equal((await f.start()).status, 409);
  assert.equal((await f.request("/api/payments/chapters/cancel", "POST", {}, f.customer)).status, 409);
  session.payment_status = "paid";
  assert.equal((await f.webhook(session, "checkout.session.async_payment_succeeded")).status, 200);
  assert.equal(f.store.read().chapterOrders[0].status, "paid");
});

test("a paid notification during Checkout creation cannot reopen the fulfilled order", async (context) => {
  const f = await fixture(context);
  f.setAfterCreate(async (session) => { f.complete(session.id); assert.equal((await f.webhook(session)).status, 200); });
  assert.equal((await f.start()).status, 200);
  assert.equal(f.store.read().chapterOrders[0].status, "paid");
  assert.equal(f.store.read().invoices.length, 1);
});

test("full refunds revoke purchased access without deleting invoices; older paid events cannot restore refunded access", async (context) => {
  const f = await fixture(context);
  await f.start();
  const session = f.complete();
  await f.webhook(session);
  const invoice = f.store.read().invoices[0];
  const refund = { id: "ch_fixture", payment_intent: "pi_chapterfixture", customer: "cus_chapterfixture",
    refunded: true, amount: 1000, amount_refunded: 1000, currency: "myr" };
  assert.equal((await f.webhook(refund, "charge.refunded")).status, 200);
  assert.equal(f.store.read().chapterOrders[0].status, "refunded");
  assert.equal((await f.request("/api/materials/1/content", "GET", undefined, f.customer)).status, 403);
  await f.webhook(session);
  assert.equal(f.store.read().chapterOrders[0].status, "refunded");
  assert.deepEqual(f.store.read().invoices[0], invoice);
});

test("material edits preserve owner chapter prices and clients cannot inject a selling price", async (context) => {
  const f = await fixture(context);
  assert.equal((await f.request("/api/admin/materials/1", "PUT", { title: "Updated chapter", chapterPrice: 1, chapterEnabled: false }, f.owner)).status, 200);
  const item = f.store.read().resources[0];
  assert.equal(item.chapterPrice, 10);
  assert.equal(item.chapterEnabled, true);
  assert.equal(item.title, "Updated chapter");
});

function ui() {
  const handlers = {}, calls = [];
  let markup = "";
  const sandbox = { module: { exports: {} }, URL, URLSearchParams,
    document: { querySelector: () => ({}), querySelectorAll: () => [], addEventListener: (name, fn) => { handlers[name] = fn; } },
    window: { SiteValidation: validation, addEventListener() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, setTimeout() {},
  };
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8").replace(/\nbootstrap\(\);\s*$/, "");
  vm.runInNewContext(`${source}; openModal = (html) => { qaMarkup(html); };
    module.exports = { state, renderPricing, renderChapters, renderMaterials, renderLibrary, materialIsIncluded,
      renderChapterPriceSettings, openChapterPriceEditor, openPdfRemovalConfirmation, renderChapterSuccess, renderInvoice,
      setCatalog(value) { resources = value; }, setPlans(value) { plans = value; },
      setMaterialSubjects(value) { materialSubjects = value; } };`, {
    ...sandbox, qaMarkup: (html) => { markup = html; },
  });
  return { view: sandbox.module.exports, handlers, calls, markup: () => markup };
}

test("Plans keeps three subscription cards and adds a compact chapter section; subject pages show both purchase options", () => {
  const f = ui();
  f.view.state.subscriptionsEnabled = true;
  const pricing = f.view.renderPricing();
  assert.equal((pricing.match(/class="plan-card /g) || []).length, 3);
  assert.match(pricing, /Only need a chapter or two/);
  assert.match(pricing, /href="#\/chapters"/);
  f.view.setCatalog([{ id: 5, title: "Chapter 5", stage: "KS3", year: "Year 7", subject: "Mathematics", hasPdf: true, chapterEnabled: true, chapterPrice: 12.55 }]);
  const subject = f.view.renderMaterials(new URLSearchParams("stage=KS3&year=Year+7&subject=Mathematics"));
  assert.match(subject, /Access the full library/);
  assert.match(subject, /Buy individual chapters/);
  assert.match(subject, /RM\s*12\.55/);
  assert.match(subject, /per month/);
  assert.match(subject, /data-chapter-material="5"/);
  assert.match(subject, /data-action="add-to-cart"/);
  assert.doesNotMatch(subject, /all 16 chapters/i);
});

test("individual chapters are grouped by year in school order on chapter and subject pages without changing the basket", () => {
  const f = ui();
  const items = [11, 7, 10, 9, 8, 7].map((year, index) => ({
    id: index + 1, title: `Chapter ${index + 1}`, stage: year < 10 ? "KS3" : "KS4",
    year: `Year ${year}`, subject: "Mathematics", hasPdf: true, chapterEnabled: true, chapterPrice: 10 + index,
  }));
  f.view.setCatalog(items);
  f.view.state.chapterSelected = [1, 2];
  for (const html of [
    f.view.renderChapters(new URLSearchParams("subject=Mathematics")),
    f.view.renderMaterials(new URLSearchParams("subject=Mathematics")),
  ]) {
    const groups = [...html.matchAll(/<section class="chapter-year-group"[^>]*>([\s\S]*?)<\/section>/g)].map((match) => match[1]);
    assert.equal(groups.length, 5);
    for (const [index, group] of groups.entries()) {
      const year = `Year ${index + 7}`;
      assert.match(group, new RegExp(`<h3[^>]*>${year}<span>`));
      const ids = [...group.matchAll(/data-chapter-material="(\d+)"/g)].map((match) => Number(match[1]));
      assert.deepEqual(ids, items.filter((item) => item.year === year).map((item) => item.id));
    }
    assert.match(groups[0], /2 chapters/);
    assert.match(groups[4], /1 chapter/);
    assert.equal((groups.join("").match(/>In cart /g) || []).length, 2);
    assert.match(html, /2 materials in cart/);
    assert.match(html, /RM\s*21\.00/);
    assert.match(html, /View cart · 2/);
  }
});

test("year groups respect filters and omit disabled chapters, missing PDFs, hidden subjects and empty years", () => {
  const f = ui();
  f.view.setMaterialSubjects(validation.defaultMaterialSubjects());
  const item = (id, year, extra = {}) => ({
    id, title: `Chapter ${id}`, stage: year < 10 ? "KS3" : "KS4", year: `Year ${year}`,
    subject: "Mathematics", hasPdf: true, chapterEnabled: true, chapterPrice: 10, ...extra,
  });
  f.view.setCatalog([
    item(1, 7), item(2, 8, { chapterEnabled: false }), item(3, 9, { hasPdf: false }),
    item(4, 10), item(5, 11, { subject: "Unlisted subject" }),
  ]);
  let html = f.view.renderChapters(new URLSearchParams());
  let groups = [...html.matchAll(/<h3 id="chapter-year-\d+">([^<]+)/g)].map((match) => match[1]);
  assert.deepEqual(groups, ["Year 7", "Year 10"]);
  html = f.view.renderChapters(new URLSearchParams("year=Year+10"));
  groups = [...html.matchAll(/<h3 id="chapter-year-\d+">([^<]+)/g)].map((match) => match[1]);
  assert.deepEqual(groups, ["Year 10"]);
  assert.doesNotMatch(html, /data-chapter-material="1"/);
  html = f.view.renderChapters(new URLSearchParams("year=Year+8"));
  assert.doesNotMatch(html, /class="chapter-year-group"/);
  assert.match(html, /Individual chapters are not available for this selection yet/);
});

test("purchased chapters remain in inactive dashboards, use the full viewer and are not offered for duplicate purchase", () => {
  const f = ui();
  const item = { id: 5, title: "Chapter 5", stage: "KS3", year: "Year 7", subject: "Mathematics", hasPdf: true, chapterEnabled: true, chapterPrice: 10 };
  f.view.setCatalog([item]);
  f.view.state.user = { id: "usr_parent", name: "Parent", email: "parent@fixture.example.test", role: "customer" };
  f.view.state.plansReady = true;
  f.view.state.invoices = [];
  f.view.state.chapters = { resourceIds: [5], resources: [item], orders: [], pending: null };
  const library = f.view.renderLibrary();
  assert.match(library, /Purchased chapters/);
  assert.match(library, /data-resource="5" data-access="full"/);
  assert.equal(f.view.materialIsIncluded(item), true);
  const shop = f.view.renderChapters(new URLSearchParams());
  assert.match(shop, /Purchased/);
  assert.match(shop, /disabled>Purchased<\/button>/);
  assert.match(shop, /0 materials in cart/);
});

test("owner chapter controls allow confirmed PDF removal and optional uploads even with sales enabled", () => {
  const f = ui();
  const item = { id: 5, title: "Chapter <script>", year: "Year 7", subject: "Mathematics", storedFile: "chapter.pdf", chapterEnabled: true, chapterPrice: 15.50 };
  f.view.state.user = { role: "admin" };
  f.view.state.adminData = { resources: [item] };
  const table = f.view.renderChapterPriceSettings(f.view.state.adminData);
  assert.match(table, /Individual chapter prices/);
  assert.match(table, /type="button" data-action="remove-chapter-pdf" data-resource="5"/);
  f.view.openChapterPriceEditor(5);
  assert.match(f.markup(), /step="0\.01" value="15\.5"/);
  assert.match(f.markup(), /Save chapter/);
  assert.match(f.markup(), /Chapter PDF <span>\(optional\)<\/span>/);
  assert.match(f.markup(), /id="chapter-file"[^>]*type="file"[^>]*accept="application\/pdf,\.pdf"/);
  assert.doesNotMatch(f.markup(), /id="chapter-file"[^>]*required/);
  assert.match(f.markup(), /Leave this blank to keep it/);
  assert.match(f.markup(), /name="enabled" checked/);
  assert.match(f.markup(), /Chapter &lt;script&gt;/);
  assert.match(f.markup(), /type="button" data-action="remove-chapter-pdf" data-resource="5"/);
  f.view.openPdfRemovalConfirmation(5, { chapter: true });
  assert.match(f.markup(), /data-action="confirm-remove-material-pdf"/);
  assert.match(f.markup(), /data-return-chapter="true"/);
  assert.match(f.markup(), /data-action="edit-chapter-price" data-resource="5"/);
  assert.match(f.markup(), /Saved prices, purchases and invoices stay/);
  assert.match(f.markup(), /private copy is kept for recovery/);
  item.storedFile = "";
  const pending = f.view.renderChapterPriceSettings(f.view.state.adminData);
  assert.match(pending, /PDF not uploaded/);
  assert.match(pending, /Waiting for PDF/);
  assert.doesNotMatch(pending, /data-action="remove-chapter-pdf"/);
  f.view.openChapterPriceEditor(5);
  assert.match(f.markup(), /You can save all chapter settings without choosing a file/);
  assert.match(f.markup(), /name="enabled" checked/);
  assert.match(f.markup(), /Save chapter/);
  assert.doesNotMatch(f.markup(), /id="chapter-file"[^>]*required/);
  assert.doesNotMatch(f.markup(), /data-action="remove-chapter-pdf"/);
});

test("chapter return page never trusts an order ID or redirect alone to unlock paid access", () => {
  const f = ui();
  f.view.state.user = { id: "usr_parent", role: "customer" };
  f.view.state.chapters = { resourceIds: [], resources: [], orders: [], pending: null };
  const html = f.view.renderChapterSuccess(new URLSearchParams("order=chapter_fake&paid=true"));
  assert.match(html, /Checking your chapter payment/);
  assert.doesNotMatch(html, /Your chapters are ready/);
  assert.deepEqual(Array.from(f.view.state.chapters.resourceIds), []);
});
