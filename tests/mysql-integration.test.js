// Preserve only this explicit non-secret opt-in before the shared helper clears
// all MYSQL_* settings. Load the helper before importing application modules.
const socketPath = process.env.MYSQL_TEST_SOCKET;
require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createMysqlStore } = require("../mysql-store");
const { createAppServer, createProductionDatabase, normaliseDatabase } = require("../server");
const { pdfFixture } = require("./helpers/pdf-fixture");

// Opt in only against a disposable local engine. No .env, hosting credentials,
// network database connection, real mail, Google or Stripe service is used.
// MYSQL_TEST_SOCKET=/absolute/path/mysql.sock node --test tests/mysql-integration.test.js
const enabled = {
  skip: !socketPath && "Set MYSQL_TEST_SOCKET to a disposable local MySQL Unix socket.",
  timeout: 30000,
};
const admin = { ADMIN_EMAIL: "sql-owner@example.test", ADMIN_PASSWORD: "DisposableSqlOwner!2026" };
const seed = () => createProductionDatabase(admin);
const cookie = (response) => response.headers.getSetCookie().map((value) => value.split(";")[0])
  .filter((value) => !value.endsWith("=")).join("; ");

async function closeServer(server) {
  if (server?.listening) await new Promise((resolve, reject) =>
    server.close((error) => error ? reject(error) : resolve()));
}

async function fixture(context) {
  assert.ok(path.isAbsolute(socketPath), "Use an absolute private Unix socket path.");
  assert.ok((await fs.stat(socketPath)).isSocket(), "The test engine must already be running.");
  const mysql = require("mysql2/promise");
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "igcse-real-sql-"));
  await fs.chmod(directory, 0o700);
  const uploadsDirectory = path.join(directory, "uploads");
  const storagePath = path.join(uploadsDirectory, "materials");
  for (const child of ["materials", "profile-photos", "tutor-applications"]) {
    await fs.mkdir(path.join(uploadsDirectory, child), { recursive: true, mode: 0o700 });
  }
  const database = `igcse_integration_${process.pid}_${crypto.randomBytes(6).toString("hex")}`;
  const connectionSettings = { socketPath, user: "root", password: "", charset: "utf8mb4" };
  const connection = await mysql.createConnection(connectionSettings);
  const pools = [], servers = [];
  context.after(async () => {
    for (const server of servers) await closeServer(server);
    for (const pool of pools) await pool.end();
    try { await connection.query(`DROP DATABASE IF EXISTS \`${database}\``); }
    finally {
      await connection.end();
      await fs.rm(directory, { recursive: true, force: true });
    }
  });
  // The generated identifier cannot refer to an existing hosting database.
  await connection.query(`CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin`);
  function newPool() {
    const pool = mysql.createPool({ ...connectionSettings, database, connectionLimit: 8 });
    pools.push(pool);
    return pool;
  }
  const pool = newPool();
  const store = await createMysqlStore({
    pool, databaseFactory: seed, normalise: normaliseDatabase, storagePath, closePool: false,
  });
  async function reopen(options = {}) {
    return createMysqlStore({
      pool: newPool(), existingOnly: true, normalise: normaliseDatabase,
      storagePath, closePool: false, ...options,
    });
  }
  async function start(options = {}) {
    const server = createAppServer({
      store, storagePath, emailWorker: false, accountWorker: false,
      stripeEnv: {}, googleEnv: {}, verificationEnv: {},
      mailer: { configured: false, async send() { assert.fail("Integration tests never send email."); } },
      ...options,
    });
    servers.push(server);
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    const request = (route, method = "GET", body, session = "", headers = {}) => fetch(base + route, {
      method, headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(session ? { Cookie: session } : {}), ...headers,
      },
      ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
    });
    return { server, base, request };
  }
  return { directory, uploadsDirectory, storagePath, connection, pool, store, reopen, start, newPool };
}

test("real MySQL initializes InnoDB, round-trips ordered JSON collections and reopens without reseeding", enabled, async (context) => {
  const f = await fixture(context);
  const initial = await f.store.read();
  assert.equal(initial.users.length, 1);
  assert.equal(initial.users[0].email, admin.ADMIN_EMAIL);
  assert.equal(initial.users[0].password, undefined);
  assert.deepEqual(initial.resources, []);
  assert.deepEqual(initial.invoices, []);
  const [tables] = await f.pool.query("SHOW TABLE STATUS");
  assert.equal(tables.length, 2);
  assert.ok(tables.every((table) => table.Engine === "InnoDB" && table.Collation === "utf8mb4_bin"));
  await f.store.update((database) => {
    database.integrationRecords = Array.from({ length: 241 }, (_, index) => ({
      id: index, title: `Chapter ${index} 📚 光`, nested: { empty: null, enabled: index % 2 === 0 },
    }));
    database.integrationSettings = { nested: { empty: [], number: 12.55, enabled: false } };
  });
  const saved = await f.store.read();
  assert.equal(saved.integrationRecords[240].id, 240);
  saved.integrationRecords.length = 0;
  assert.equal((await f.store.read()).integrationRecords.length, 241);
  const reopened = await f.reopen({
    databaseFactory() { assert.fail("Existing production data must never be seeded again."); },
  });
  assert.deepEqual(await reopened.read(), await f.store.read());
  assert.equal((await reopened.health()).initialised, true);
});

test("real MySQL serializes independent pools and keeps multi-query reads on one consistent snapshot", enabled, async (context) => {
  const f = await fixture(context), second = await f.reopen();
  await f.store.update((database) => { database.integrationCounter = 0; });
  await Promise.all(Array.from({ length: 40 }, (_, index) =>
    (index % 2 ? f.store : second).update((database) => {
      database.integrationCounter++;
      database.invoices.push({ id: `invoice-${index}`, total: index * 100 });
    })));
  const before = await f.store.read();
  assert.equal(before.integrationCounter, 40);
  assert.equal(new Set(before.invoices.map((invoice) => invoice.id)).size, 40);

  // Pause a real transaction after its first consistent SELECT. A concurrent
  // committed write must not mix a new collection with the old metadata.
  const readPool = f.newPool();
  let paused = false, entered, release;
  const waiting = new Promise((resolve) => { entered = resolve; });
  const resume = new Promise((resolve) => { release = resolve; });
  const wrappedPool = {
    execute: readPool.execute.bind(readPool),
    async getConnection() {
      const connection = await readPool.getConnection();
      return new Proxy(connection, { get(target, property) {
        if (property === "execute") return async (sql, parameters) => {
          const result = await target.execute(sql, parameters);
          if (paused && sql.startsWith("SELECT root_json")) { entered(); await resume; }
          return result;
        };
        const value = target[property];
        return typeof value === "function" ? value.bind(target) : value;
      } });
    },
  };
  const reader = await f.reopen({ pool: wrappedPool });
  paused = true;
  const reading = reader.read();
  try {
    await waiting;
    await second.update((database) => {
      database.integrationCounter++;
      database.invoices.push({ id: "after-snapshot", total: 999 });
    });
  } finally { release(); }
  assert.deepEqual(await reading, before);
  assert.equal((await second.read()).integrationCounter, 41);
});

test("real MySQL rolls back mutator errors and partial SQL writes and rejects stale restores", enabled, async (context) => {
  const f = await fixture(context), before = await f.store.read(), health = await f.store.health();
  await assert.rejects(f.store.update((database) => {
    database.users = [];
    throw new Error("Disposable validation failure");
  }), /Disposable validation failure/);
  await f.pool.query(`CREATE TRIGGER integration_reject BEFORE INSERT ON igcse_storage_records
    FOR EACH ROW BEGIN
      IF NEW.collection_name = 'integrationFailure' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Disposable SQL write failure';
      END IF;
    END`);
  await assert.rejects(f.store.update((database) => {
    database.users = [];
    database.integrationFailure = [{ id: "reject-after-delete" }];
  }), { code: "STORAGE_DATABASE", statusCode: 503 });
  assert.deepEqual(await f.store.read(), before);
  assert.equal((await f.store.health()).revision, health.revision);
  await f.pool.query("DROP TRIGGER integration_reject");
  await assert.rejects(f.store.update(async (database) => { database.users = []; }),
    { code: "STORAGE_ASYNC_MUTATOR" });
  assert.deepEqual(await f.store.read(), before);
  await f.store.update((database) => { database.integrationMarker = "newer"; });
  await assert.rejects(f.store.replaceSnapshot(before, { expectedRevision: health.revision }),
    { code: "STORAGE_CONFLICT" });
  const latest = await f.store.health();
  await f.store.replaceSnapshot(before, { expectedRevision: latest.revision });
  assert.deepEqual(await f.store.read(), before);
});

test("real MySQL email claims prevent duplicate sends and preserve uncertain provider acceptance", enabled, async (context) => {
  const f = await fixture(context), second = await f.reopen();
  const { createOutboxWorker } = require("../email-service");
  let sends = 0;
  const mailer = { configured: true, async send() { sends++; return "synthetic-provider-acceptance"; } };
  const job = (id) => ({
    id, kind: "fixture", to: "recipient@example.test", subject: "Disposable email",
    text: "Never sent outside the fixture.", status: "pending", attempts: 0,
    createdAt: new Date().toISOString(), nextAttemptAt: new Date().toISOString(),
  });
  await f.store.update((database) => { database.mailOutbox = [job("concurrent")]; });
  await Promise.all([
    createOutboxWorker(f.store, mailer).flush(undefined, true),
    createOutboxWorker(second, mailer).flush(undefined, true),
  ]);
  assert.equal(sends, 1);
  assert.equal((await f.store.read()).mailOutbox[0].status, "sent");
  await f.store.update((database) => { database.mailOutbox = [job("uncertain")]; });
  // SMTP acceptance followed by an actual database failure must leave the
  // durable claim intact, because automatically resending could duplicate mail.
  await f.pool.query(`CREATE TRIGGER integration_mail_reject BEFORE INSERT ON igcse_storage_records
    FOR EACH ROW BEGIN
      IF NEW.collection_name = 'mailOutbox' AND JSON_UNQUOTE(JSON_EXTRACT(NEW.payload, '$.status')) = 'sent' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Disposable post-provider commit failure';
      END IF;
    END`);
  await assert.rejects(createOutboxWorker(f.store, mailer).flush(undefined, true),
    { code: "STORAGE_DATABASE", statusCode: 503 });
  assert.equal(sends, 2);
  assert.equal((await f.store.read()).mailOutbox[0].status, "sending");
  await f.pool.query("DROP TRIGGER integration_mail_reject");
  const reopened = await f.reopen();
  await createOutboxWorker(reopened, mailer).flush(undefined, true);
  assert.equal(sends, 2, "An interrupted sending claim needs manual provider review before retry.");
});

test("real MySQL runs signup, Google sign-in, PDF upload, checkout webhook and private invoice access across restart", enabled, async (context) => {
  const f = await fixture(context);
  const Stripe = require("stripe");
  const stripeEnv = {
    NODE_ENV: "test", STRIPE_SECRET_KEY: "sk_test_sqlfixture", STRIPE_PUBLISHABLE_KEY: "pk_test_sqlfixture",
    STRIPE_WEBHOOK_SECRET: "whsec_sqlfixture", PUBLIC_BASE_URL: "http://localhost:4173",
  };
  const webhooks = new Stripe(stripeEnv.STRIPE_SECRET_KEY).webhooks, sessions = new Map();
  const sdk = { webhooks, checkout: { sessions: {
    async create(details) {
      const session = {
        id: "cs_test_sqlfixture", mode: details.mode, status: "open", payment_status: "unpaid",
        metadata: details.metadata, client_reference_id: details.client_reference_id,
        url: "https://checkout.stripe.com/c/pay/cs_test_sqlfixture",
        expires_at: Math.floor(Date.now() / 1000) + 3600, livemode: false, currency: "myr",
        amount_total: details.line_items.reduce((sum, item) => sum + item.price_data.unit_amount * item.quantity, 0),
      };
      sessions.set(session.id, session);
      return session;
    },
    async retrieve(id) { return sessions.get(id); },
  } } };
  const clientId = "123456789-sqlfixture.apps.googleusercontent.com";
  const googleClient = { async verifyIdToken({ idToken }) {
    return { getPayload: () => JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString()) };
  } };
  const options = { stripeEnv, stripeClient: sdk, googleEnv: { GOOGLE_CLIENT_ID: clientId }, googleClient };
  let app = await f.start(options);
  const checked = async (response, status) => {
    const data = await response.json();
    assert.equal(response.status, status, JSON.stringify(data));
    return data;
  };
  const ownerResponse = await app.request("/api/auth/login", "POST",
    { email: admin.ADMIN_EMAIL, password: admin.ADMIN_PASSWORD });
  await checked(ownerResponse, 200);
  const owner = cookie(ownerResponse);
  const signupResponse = await app.request("/api/auth/signup", "POST", {
    name: "SQL Parent", email: "sql-parent@example.test", password: "DisposableParent!2026",
  });
  const signup = await checked(signupResponse, 201), parent = cookie(signupResponse);
  assert.equal(signup.user.role, "customer");
  const challenge = await app.request("/api/auth/google/challenge", "POST", { intent: "signin" }, "", { Origin: app.base });
  const challengeData = await checked(challenge, 200), now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const credential = `${encode({ alg: "RS256" })}.${encode({
    aud: clientId, iss: "https://accounts.google.com", iat: now, exp: now + 3600,
    nonce: challengeData.nonce, sub: "sql_google_customer", name: "SQL Google Parent",
    email: "sql-fixture@gmail.com", email_verified: true,
  })}.testsignature`;
  const googleResponse = await app.request("/api/auth/google/credential", "POST", { credential },
    cookie(challenge), { Origin: app.base });
  const google = await checked(googleResponse, 201), buyer = cookie(googleResponse);
  assert.equal(google.user.emailVerified, true);
  const materialResponse = await app.request("/api/admin/materials", "POST", {
    title: "SQL Chapter Five", stage: "KS3", year: "Year 7", subject: "Mathematics",
    type: "Worksheet", topic: "Integers", description: "Original disposable SQL fixture.",
    published: true, answers: false, fileName: "fixture.pdf",
    fileData: `data:application/pdf;base64,${pdfFixture(3).toString("base64")}`,
  }, owner);
  const material = (await checked(materialResponse, 201)).resource;
  assert.equal(material.pageCount, 3);
  assert.equal((await fs.stat(path.join(f.storagePath, material.storedFile))).mode & 0o777, 0o600);
  await checked(await app.request(`/api/admin/chapters/${material.id}`, "PUT", { enabled: true, price: 12.55 }, owner), 200);
  const preview = await checked(await app.request(`/api/materials/${material.id}/viewer`), 200);
  assert.equal(preview.accessMode, "sample");
  const checkout = await checked(await app.request("/api/payments/chapters/checkout", "POST", {
    resourceIds: [material.id], quote: [{ id: material.id, unitAmount: 1255 }],
  }, buyer), 200);
  assert.ok(checkout.url.startsWith("https://checkout.stripe.com/"));
  assert.deepEqual((await f.store.read()).invoices, [], "The redirect does not fulfil an unpaid checkout.");
  const session = sessions.get("cs_test_sqlfixture");
  Object.assign(session, { status: "complete", payment_status: "paid", customer: "cus_sqlfixture",
    payment_intent: "pi_sqlfixture", customer_details: { name: "SQL Google Parent", email: "sql-fixture@gmail.com" } });
  const payload = JSON.stringify({
    id: "evt_sqlfixture", type: "checkout.session.completed", livemode: false,
    created: now, data: { object: session },
  });
  assert.equal((await app.request("/api/webhooks/stripe", "POST", payload)).status, 400);
  await checked(await app.request("/api/webhooks/stripe", "POST", payload, "", {
    "stripe-signature": webhooks.generateTestHeaderString({ payload, secret: stripeEnv.STRIPE_WEBHOOK_SECRET }),
  }), 200);
  const invoices = await checked(await app.request("/api/account/invoices", "GET", undefined, buyer), 200);
  assert.equal(invoices.invoices.length, 1);
  const invoice = invoices.invoices[0];
  assert.equal(invoice.amountPaid, 1255);
  assert.equal((await app.request(`/api/account/invoices/${invoice.id}`, "GET", undefined, parent)).status, 404);
  const viewer = await checked(await app.request(`/api/materials/${material.id}/viewer`, "GET", undefined, buyer), 200);
  assert.equal(viewer.accessMode, "full");
  assert.equal(viewer.totalPageCount, 3);
  await checked(await app.request("/api/account/profile", "PUT", {
    name: "SQL Parent Updated", dateOfBirth: "1980-01-01", address: "Test billing address", mobileNumber: "+60123456789",
  }, parent), 200);
  await checked(await app.request("/api/enquiries", "POST", {
    name: "SQL Parent Updated", email: "sql-parent@example.test", phone: "+60123456789",
    year: "Year 7", subject: "Mathematics", time: "Saturday morning", notes: "Please discuss algebra.",
  }), 201);
  await checked(await app.request("/api/admin/data", "GET", undefined, owner), 200);
  await closeServer(app.server);
  const reopened = await f.reopen();
  app = await f.start({ ...options, store: reopened });
  assert.equal((await checked(await app.request("/api/status", "GET", undefined, buyer), 200)).user.id, google.user.id);
  assert.equal((await checked(await app.request("/api/account/profile", "GET", undefined, parent), 200)).user.name,
    "SQL Parent Updated");
  assert.equal((await checked(await app.request("/api/account/invoices", "GET", undefined, buyer), 200)).invoices.length, 1);
  assert.equal((await f.store.read()).users.length, 3);
});

test("real MySQL backup restores records and private files together without resurrecting session tokens", enabled, async (context) => {
  const f = await fixture(context), { createBackup, restoreBackup } = require("../storage-backups");
  await fs.writeFile(path.join(f.storagePath, "fixture.pdf"), pdfFixture(2), { mode: 0o600 });
  await f.store.update((database) => {
    database.resources.push({ id: 1, storedFile: "fixture.pdf", fileName: "fixture.pdf" });
    database.invoices.push({ id: "in_restorefixture", userId: "usr_admin", total: 1255 });
    database.sessions = [{ tokenHash: "must-not-return", userId: "usr_admin", expiresAt: Date.now() + 3600000 }];
  });
  const original = await fs.readFile(path.join(f.storagePath, "fixture.pdf"));
  const settings = {
    store: f.store, uploadsDirectory: f.uploadsDirectory,
    backupDirectory: path.join(f.directory, "backups"), offline: true,
  };
  const backup = await createBackup(settings);
  await f.store.update((database) => { database.resources = []; database.invoices = []; database.sessions = []; });
  await fs.writeFile(path.join(f.storagePath, "fixture.pdf"), "changed-after-backup");
  await restoreBackup({ ...settings, backupPath: backup.backupPath });
  const restored = await f.store.read();
  assert.equal(restored.resources[0].storedFile, "fixture.pdf");
  assert.equal(restored.invoices[0].total, 1255);
  assert.deepEqual(restored.sessions, []);
  assert.deepEqual(await fs.readFile(path.join(f.storagePath, "fixture.pdf")), original);
  const reopened = await f.reopen();
  assert.deepEqual(await reopened.read(), restored);
});
