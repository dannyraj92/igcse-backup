const test = require("node:test");
const assert = require("node:assert/strict");
const { createMysqlStore } = require("../mysql-store");

const clone = (value) => structuredClone(value);

// Models the driver's transaction boundaries and row lock. Tests intentionally
// use two independent store instances, partial write failures and stale reads.
class TransactionPool {
  constructor() {
    this.state = { root: null, revision: 0, records: [] };
    this.waiting = Promise.resolve();
    this.rollbacks = 0;
    this.destroys = 0;
    this.ends = 0;
    this.failure = null;
    this.failureError = null;
    this.readBarrier = null;
  }
  check(sql) {
    if (this.failure?.test(sql)) {
      this.failure = null;
      throw this.failureError || new Error("Simulated database write failure");
    }
  }
  async execute(sql, parameters = []) {
    this.check(sql);
    if (sql.startsWith("CREATE TABLE")) return [[], []];
    if (sql.startsWith("INSERT IGNORE")) {
      if (this.state.root === null) this.state.root = parameters[0];
      return [{ affectedRows: 1 }, []];
    }
    throw new Error(`Unexpected pool SQL: ${sql}`);
  }
  async lock() {
    const previous = this.waiting;
    let release;
    this.waiting = new Promise((resolve) => { release = resolve; });
    await previous;
    return release;
  }
  async getConnection() {
    this.check("GET_CONNECTION");
    const pool = this;
    let snapshot, releaseLock, inTransaction = false;
    return {
      async query(sql) {
        pool.check(sql);
        assert.equal(sql, "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      },
      async beginTransaction() { pool.check("BEGIN"); inTransaction = true; },
      async execute(sql, parameters = []) {
        pool.check(sql);
        assert.ok(inTransaction);
        if (sql.startsWith("SELECT root_json")) {
          if (sql.endsWith("FOR UPDATE")) releaseLock = await pool.lock();
          snapshot ||= clone(pool.state);
          const result = snapshot.root === null ? [] : [{ root_json: snapshot.root, revision: snapshot.revision }];
          if (!releaseLock && pool.readBarrier) await pool.readBarrier();
          return [result, []];
        }
        if (sql.startsWith("SELECT collection_name")) {
          assert.ok(snapshot);
          return [clone(snapshot.records).sort((a, b) =>
            a.collection_name < b.collection_name ? -1 :
              a.collection_name > b.collection_name ? 1 : a.item_index - b.item_index), []];
        }
        assert.ok(releaseLock, "All mutations must hold the singleton writer lock");
        if (sql.startsWith("DELETE FROM")) {
          snapshot.records = [];
          return [{ affectedRows: 1 }, []];
        }
        if (sql.startsWith("INSERT INTO")) {
          for (let index = 0; index < parameters.length; index += 3) {
            snapshot.records.push({
              collection_name: parameters[index], item_index: parameters[index + 1], payload: parameters[index + 2],
            });
          }
          return [{ affectedRows: parameters.length / 3 }, []];
        }
        if (sql.startsWith("UPDATE ")) {
          snapshot.root = parameters[0];
          snapshot.revision++;
          return [{ affectedRows: 1 }, []];
        }
        throw new Error(`Unexpected transaction SQL: ${sql}`);
      },
      async commit() {
        pool.check("COMMIT");
        if (releaseLock) pool.state = clone(snapshot);
        inTransaction = false;
      },
      async rollback() {
        pool.rollbacks++;
        pool.check("ROLLBACK");
        inTransaction = false;
      },
      destroy() {
        pool.destroys++;
        inTransaction = false;
        releaseLock?.();
        releaseLock = null;
      },
      release() {
        assert.equal(inTransaction, false, "The transaction must finish before releasing its connection");
        releaseLock?.();
        releaseLock = null;
        pool.check("RELEASE");
      },
    };
  }
  async end() { this.ends++; this.check("END"); }
}

function seed() {
  return {
    version: 6, subscriptionsEnabled: false, annualDiscountPercent: 10,
    homepage: { headline: "Your library 📚", intro: "Maths & science" },
    users: [{ id: "owner", email: "owner@example.test", hash: "existing-password-hash" }],
    resources: [{ id: 7, title: "Chapter 5", nested: { pages: [1, 2] } }],
    invoices: [], topics: ["Algebra", "光"], sessions: [],
  };
}

async function fixture(options = {}) {
  const pool = options.pool || new TransactionPool();
  const store = await createMysqlStore({ pool, storagePath: "/private/disposable-pdfs", databaseFactory: seed, closePool: false, ...options });
  return { pool, store };
}

test("MySQL stores ordered collections and settings without losing types or exposing mutable snapshots", async () => {
  const { pool, store } = await fixture();
  assert.deepEqual(await store.read(), seed());
  assert.equal(store.storagePath, "/private/disposable-pdfs");
  const root = JSON.parse(pool.state.root);
  assert.equal(Object.hasOwn(root.values, "users"), false);
  assert.deepEqual(root.collections, ["users", "resources", "invoices", "topics", "sessions"]);
  assert.ok(pool.state.records.some((row) => row.collection_name === "users"));
  const first = await store.read();
  first.users[0].email = "changed-outside-update@example.test";
  assert.deepEqual(await store.read(), seed());
});

test("restarting with existing data never recreates accounts and applies settings migrations once", async () => {
  const { pool, store } = await fixture();
  await store.update((database) => { database.users.push({ id: "customer", email: "parent@example.test" }); });
  const restarted = await createMysqlStore({
    pool, closePool: false,
    databaseFactory() { assert.fail("Existing accounts must never be reseeded"); },
    normalise(database) {
      if (Object.hasOwn(database, "backupSettings")) return false;
      database.backupSettings = { retention: 7 };
      return true;
    },
  });
  const saved = await restarted.read();
  assert.equal(saved.users.length, 2);
  assert.deepEqual(saved.backupSettings, { retention: 7 });
  const health = await restarted.health();
  assert.equal(health.driver, "mysql");
  assert.equal(health.initialised, true);
  assert.equal(health.revision, 3);
  await createMysqlStore({ pool, closePool: false, normalise: () => false });
  assert.equal((await restarted.health()).revision, 3);
});

test("independent application processes serialize concurrent updates without losing purchases", async () => {
  const { pool, store } = await fixture();
  const second = await createMysqlStore({ pool, closePool: false });
  await Promise.all(Array.from({ length: 40 }, (_, index) =>
    (index % 2 ? store : second).update((database) => {
      database.invoices.push({ id: `invoice-${index}`, amount: index + 1 });
      database.annualDiscountPercent++;
    })));
  const saved = await store.read();
  assert.equal(saved.invoices.length, 40);
  assert.equal(new Set(saved.invoices.map((invoice) => invoice.id)).size, 40);
  assert.equal(saved.annualDiscountPercent, 50);
});

test("mutator exceptions and partial SQL writes roll back the entire database", async () => {
  const { pool, store } = await fixture();
  const previous = await store.read();
  await assert.rejects(store.update((database) => {
    database.users = [];
    throw new Error("Validation failed");
  }), /Validation failed/);
  pool.failure = /^INSERT INTO/;
  await assert.rejects(store.update((database) => {
    database.users = [{ id: "replacement" }];
    database.invoices.push({ id: "partial" });
  }), { code: "STORAGE_DATABASE" });
  assert.deepEqual(await store.read(), previous);
  assert.equal(pool.rollbacks, 2);
});

test("a failed commit does not acknowledge or retain the update", async () => {
  const { pool, store } = await fixture();
  pool.failure = /^COMMIT$/;
  await assert.rejects(store.update((database) => {
    database.invoices.push({ id: "uncommitted" });
    return "paid";
  }), { code: "STORAGE_DATABASE" });
  assert.deepEqual(await store.read(), seed());
  assert.equal(pool.rollbacks, 1);
});

const PRIVATE_SENTINEL = "PRIVATE_CUSTOMER_AND_DATABASE_PASSWORD_FIXTURE";
const privateDriverFailure = () => Object.assign(new Error(`SQL failed: ${PRIVATE_SENTINEL}`), {
  code: "ER_ACCESS_DENIED_ERROR", sql: `INSERT ${PRIVATE_SENTINEL}`,
  sqlMessage: PRIVATE_SENTINEL, parameters: [PRIVATE_SENTINEL],
  cause: new Error(PRIVATE_SENTINEL),
});
function sanitizedDriverFailure(error) {
  assert.equal(error.code, "STORAGE_DATABASE");
  assert.equal(error.statusCode, 503);
  assert.equal(error.message, "The database request could not be completed. Please try again.");
  assert.equal(require("node:util").inspect(error).includes(PRIVATE_SENTINEL), false);
  assert.deepEqual(Object.keys(error).sort(), ["code", "statusCode"]);
  return true;
}

test("driver failures are sanitized at every transaction boundary without committing or resetting data", async () => {
  for (const failure of [
    /^GET_CONNECTION$/, /^SET TRANSACTION/, /^BEGIN$/, /^SELECT root_json/,
    /^SELECT collection_name/, /^DELETE FROM/, /^INSERT INTO/, /^UPDATE /, /^COMMIT$/,
  ]) {
    const { pool, store } = await fixture();
    const before = clone(pool.state);
    pool.failureError = privateDriverFailure();
    pool.failure = failure;
    await assert.rejects(store.update((database) => {
      database.invoices.push({ id: "must-not-commit" });
    }), sanitizedDriverFailure);
    assert.deepEqual(pool.state, before);
    assert.deepEqual(await store.read(), seed());
  }
});

test("setup, release and close failures cannot expose driver details or create replacement accounts", async () => {
  for (const failure of [/^CREATE TABLE/, /^INSERT IGNORE/]) {
    const pool = new TransactionPool();
    pool.failure = failure;
    pool.failureError = privateDriverFailure();
    let seeded = 0;
    await assert.rejects(createMysqlStore({
      pool, databaseFactory() { seeded++; return seed(); },
    }), sanitizedDriverFailure);
    assert.equal(seeded, 0);
    assert.equal(pool.state.root, null);
    assert.deepEqual(pool.state.records, []);
    assert.equal(pool.ends, 1);
  }
  const { pool, store } = await fixture({ closePool: true });
  pool.failureError = privateDriverFailure();
  pool.failure = /^RELEASE$/;
  await assert.rejects(store.read(), sanitizedDriverFailure);
  assert.deepEqual(await store.read(), seed());
  pool.failure = /^END$/;
  await assert.rejects(store.close(), sanitizedDriverFailure);
});

test("logical validation errors survive failed rollback and damaged connections are discarded", async () => {
  const { pool, store } = await fixture();
  const before = clone(pool.state);
  const validation = Object.assign(new Error("Enter a valid profile name."), {
    statusCode: 422, code: "INVALID_PROFILE",
  });
  pool.failure = /^ROLLBACK$/;
  pool.failureError = privateDriverFailure();
  await assert.rejects(store.update((database) => {
    database.users = [];
    throw validation;
  }), (error) => error === validation);
  assert.equal(pool.destroys, 1);
  assert.deepEqual(pool.state, before);
  const storageValidation = Object.assign(new Error("A safe format validation failed."), { code: "STORAGE_INVALID" });
  await assert.rejects(store.update(() => { throw storageValidation; }), (error) => error === storageValidation);
  assert.deepEqual(await store.read(), seed());
});

test("async mutators are rejected instead of committing partially awaited changes", async () => {
  const { pool, store } = await fixture();
  await assert.rejects(store.update(async (database) => {
    database.users = [];
    await Promise.resolve();
    throw new Error("Delayed callback failure");
  }), { code: "STORAGE_ASYNC_MUTATOR" });
  assert.deepEqual(await store.read(), seed());
  assert.equal(pool.rollbacks, 1);
});

test("readers keep a consistent database snapshot while another writer commits", async () => {
  const { pool, store } = await fixture();
  const writer = await createMysqlStore({ pool, closePool: false });
  let entered, resume;
  const started = new Promise((resolve) => { entered = resolve; });
  const paused = new Promise((resolve) => { resume = resolve; });
  pool.readBarrier = async () => { pool.readBarrier = null; entered(); await paused; };
  const reading = store.exportSnapshot();
  await started;
  await writer.update((database) => {
    database.homepage.headline = "After";
    database.resources.push({ id: 8, title: "New material" });
  });
  resume();
  assert.deepEqual(await reading, seed());
  assert.equal((await store.read()).resources.length, 2);
});

test("snapshot restoration is transactional and rejects a stale expected revision", async () => {
  const { pool, store } = await fixture();
  const backup = await store.exportSnapshot();
  const version = (await store.health()).revision;
  await store.update((database) => { database.invoices.push({ id: "later" }); });
  await assert.rejects(store.replaceSnapshot(backup, { expectedRevision: version }), { code: "STORAGE_CONFLICT" });
  assert.equal((await store.read()).invoices.length, 1);
  pool.failure = /^INSERT INTO/;
  await assert.rejects(store.replaceSnapshot(backup), { code: "STORAGE_DATABASE" });
  assert.equal((await store.read()).invoices.length, 1);
  const restored = await store.replaceSnapshot(backup);
  assert.equal(restored.revision, 3);
  assert.deepEqual(await store.read(), backup);
});

test("malformed saved data fails closed without calling the seed factory or replacing records", async () => {
  const { pool } = await fixture();
  pool.state.records[0].item_index = 4;
  const before = clone(pool.state);
  await assert.rejects(createMysqlStore({
    pool, closePool: false,
    databaseFactory() { assert.fail("Corrupt data must not trigger a reset"); },
  }), /collection is incomplete/);
  assert.deepEqual(pool.state, before);
});

test("invalid metadata keys fail closed without affecting object prototypes or reseeding", async () => {
  const { pool } = await fixture();
  const root = JSON.parse(pool.state.root);
  root.values = JSON.parse('{"__proto__":{"polluted":true},"version":6}');
  pool.state.root = JSON.stringify(root);
  const before = clone(pool.state);
  await assert.rejects(createMysqlStore({
    pool, closePool: false,
    databaseFactory() { assert.fail("Invalid metadata must not trigger a reset"); },
  }), /format is not supported/);
  assert.deepEqual(pool.state, before);
  assert.equal({}.polluted, undefined);
});

test("unsupported metadata and missing administrator configuration cannot silently create a fresh database", async () => {
  const pool = new TransactionPool();
  await assert.rejects(createMysqlStore({ pool, closePool: false }), { code: "STORAGE_CONFIGURATION" });
  pool.state.root = JSON.stringify({ format: 99, initialised: true, values: {}, collections: [] });
  await assert.rejects(createMysqlStore({ pool, closePool: false, databaseFactory: seed }), /format is not supported/);
  assert.equal(JSON.parse(pool.state.root).format, 99);
});

test("backup and restore tools cannot seed an empty production database", async () => {
  const pool = new TransactionPool();
  await assert.rejects(createMysqlStore({
    pool, closePool: false, existingOnly: true,
    databaseFactory() { assert.fail("Read-only opening must never create accounts"); },
  }), { code: "STORAGE_NOT_INITIALISED" });
  assert.equal(JSON.parse(pool.state.root).initialised, false);
  assert.deepEqual(pool.state.records, []);
});

test("update returns its callback result and batches large collections without changing order", async () => {
  const { store } = await fixture();
  const result = await store.update((database) => {
    database.resources = Array.from({ length: 230 }, (_, id) => ({ id, title: `Material ${id}` }));
    return database.resources[129];
  });
  assert.deepEqual(result, { id: 129, title: "Material 129" });
  assert.deepEqual((await store.read()).resources.map((item) => item.id), Array.from({ length: 230 }, (_, id) => id));
});

test("closing ends an owned pool once and prevents later reads", async () => {
  const pool = new TransactionPool();
  const store = await createMysqlStore({ pool, databaseFactory: seed });
  await store.close();
  await store.close();
  assert.equal(pool.ends, 1);
  await assert.rejects(store.read(), { code: "STORAGE_CLOSED" });
});
