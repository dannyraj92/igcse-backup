require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { startRuntime } = require("../runtime");
const { createProductionDatabase, normaliseDatabase } = require("../server");

const credentials = {
  ADMIN_EMAIL: "admin@production-fixture.example.test",
  ADMIN_PASSWORD: "ProductionFixtureOnly!2026",
};
async function fixture(context) {
  const directory = await fs.mkdtemp("/private/tmp/igcse-runtime-");
  const cleanup = [];
  context.after(async () => {
    for (const task of cleanup.reverse()) await task();
    await fs.rm(directory, { recursive: true, force: true });
  });
  const env = {
    ...credentials, NODE_ENV: "production", DATABASE_DRIVER: "mysql",
    HOST: "127.0.0.1", PORT: "0", MYSQL_HOST: "127.0.0.1",
    MYSQL_DATABASE: "fixture_db", MYSQL_USER: "fixture_user", MYSQL_PASSWORD: "fixture-password",
    APP_DATA_DIR: path.join(directory, "private"),
  };
  const { readConfig } = require("../production-storage");
  const settings = readConfig(env);
  const database = createProductionDatabase(env);
  normaliseDatabase(database);
  let saved = database, closed = 0;
  const store = {
    storagePath: settings.storagePath,
    async read() { return structuredClone(saved); },
    async update(change) {
      const next = structuredClone(saved);
      const result = change(next);
      assert.equal(result instanceof Promise, false);
      saved = next;
      return structuredClone(result);
    },
  };
  const options = {
    env,
    appOptions: { accountWorker: false, emailWorker: false },
    async openStorage() {
      return {
        store, settings, ...settings,
        async close() { closed++; },
      };
    },
    createScheduler() {
      return { async start() {}, async stop() {} };
    },
  };
  return { directory, env, settings, store, options, cleanup: (task) => cleanup.push(task), closed: () => closed };
}
const baseOf = (server) => `http://127.0.0.1:${server.address().port}`;
const cookieOf = (response) => response.headers.get("set-cookie")?.split(";")[0] || "";

test("fresh production accounts contain only the configured administrator and no demo data", () => {
  const database = createProductionDatabase(credentials);
  assert.equal(database.users.length, 1);
  assert.equal(database.users[0].email, credentials.ADMIN_EMAIL);
  assert.equal(database.users[0].role, "admin");
  assert.equal(database.users[0].password, undefined);
  for (const key of ["resources", "enquiries", "subscriptions", "invoices", "tutors"]) {
    assert.equal(database[key].length, 0, key);
  }
  assert.equal(database.subscriptionsEnabled, false);
  assert.throws(() => createProductionDatabase({ ...credentials, ADMIN_PASSWORD: "short" }), /ADMIN_PASSWORD/);
});

test("an unspecified deployment mode defaults to production MySQL and reaches the application", async (context) => {
  const f = await fixture(context);
  const env = { ...f.env };
  delete env.NODE_ENV;
  delete env.DATABASE_DRIVER;
  let applicationEnv;
  const running = await startRuntime({
    ...f.options, env,
    appOptions: { ...f.options.appOptions, env: { NODE_ENV: "development" } },
    createApplication(options) {
      applicationEnv = options.env;
      return require("../server").createAppServer(options);
    },
  });
  f.cleanup(() => running.shutdown());
  assert.equal(applicationEnv.NODE_ENV, "production");
  assert.equal(applicationEnv.DATABASE_DRIVER, "mysql");
  assert.equal(applicationEnv.ADMIN_EMAIL, credentials.ADMIN_EMAIL);
  assert.notEqual(applicationEnv, env);
  assert.equal(env.NODE_ENV, undefined);
  assert.equal(env.DATABASE_DRIVER, undefined);
  assert.equal((await fetch(baseOf(running.server) + "/api/status")).status, 200);
  await running.shutdown();
  await assert.rejects(startRuntime({
    ...f.options, env: { ...env, DATABASE_DRIVER: "json" },
  }), { code: "STORAGE_CONFIGURATION" });
});

test("invalid port text and misspelled deployment modes fail before listening", async (context) => {
  const f = await fixture(context);
  for (const port of [" ", "4173.0", "1e3", "0x1050", "-1", "65536", "NaN", 4173, null]) {
    await assert.rejects(startRuntime({
      ...f.options, env: { ...f.env, PORT: port },
      onListening() { assert.fail("Invalid settings must not open a listener"); },
      openStorage() { assert.fail("Invalid settings must not open storage"); },
    }), {
      code: "RUNTIME_CONFIGURATION",
      message: "PORT must be a whole number between 0 and 65535.",
    });
  }
  await assert.rejects(startRuntime({
    ...f.options, env: { ...f.env, NODE_ENV: "prod" },
  }), {
    code: "RUNTIME_CONFIGURATION",
    message: "NODE_ENV must be production, development or test.",
  });
  assert.equal(await fs.stat(f.env.APP_DATA_DIR).catch(() => null), null);
});

test("Hostinger listens during slow database startup and serves the app only when storage is ready", async (context) => {
  const f = await fixture(context);
  let unlock, resolveListening;
  const wait = new Promise((resolve) => { unlock = resolve; });
  const listening = new Promise((resolve) => { resolveListening = resolve; });
  const pending = startRuntime({
    ...f.options, onListening: resolveListening,
    async openStorage(...args) { await wait; return f.options.openStorage(...args); },
  });
  const server = await listening;
  const waiting = await fetch(baseOf(server) + "/api/status");
  assert.equal(waiting.status, 503);
  assert.equal(waiting.headers.get("retry-after"), "5");
  assert.equal((await waiting.json()).code, "STARTING");
  unlock();
  const running = await pending;
  f.cleanup(() => running.shutdown());
  assert.equal((await fetch(baseOf(server) + "/api/status")).status, 200);
  await running.shutdown();
  assert.equal(f.closed(), 1);
  assert.equal(await fs.stat(path.join(f.env.APP_DATA_DIR, ".app.lock")).catch(() => null), null);
});

test("startup remains unavailable until the backup scheduler has started", async (context) => {
  const f = await fixture(context);
  let unlock, resolveListening, resolveSchedulerStarted;
  const wait = new Promise((resolve) => { unlock = resolve; });
  const listening = new Promise((resolve) => { resolveListening = resolve; });
  const schedulerStarted = new Promise((resolve) => { resolveSchedulerStarted = resolve; });
  const pending = startRuntime({
    ...f.options, onListening: resolveListening,
    createScheduler() {
      return {
        async start() { resolveSchedulerStarted(); await wait; },
        async stop() {},
      };
    },
  });
  const server = await listening;
  await schedulerStarted;
  const waiting = await fetch(baseOf(server) + "/api/status");
  assert.equal(waiting.status, 503);
  assert.equal((await waiting.json()).code, "STARTING");
  unlock();
  const running = await pending;
  f.cleanup(() => running.shutdown());
  assert.equal((await fetch(baseOf(server) + "/api/status")).status, 200);
});

test("failed backup startup closes storage and the listener before reporting readiness", async (context) => {
  const f = await fixture(context);
  let listener;
  let stopped = false;
  await assert.rejects(startRuntime({
    ...f.options, onListening: (server) => { listener = server; },
    createScheduler() {
      return {
        async start() { throw new Error("Disposable backup failure"); },
        async stop() { stopped = true; },
      };
    },
  }), /Disposable backup failure/);
  assert.equal(listener.listening, false);
  assert.equal(stopped, true);
  assert.equal(f.closed(), 1);
  assert.equal(await fs.stat(path.join(f.env.APP_DATA_DIR, ".app.lock")).catch(() => null), null);
});

test("persistent hashed sessions survive app restarts and logout revokes them", async (context) => {
  const f = await fixture(context);
  let running = await startRuntime(f.options);
  f.cleanup(() => running.shutdown());
  const login = await fetch(baseOf(running.server) + "/api/auth/login", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: credentials.ADMIN_EMAIL, password: credentials.ADMIN_PASSWORD }),
  });
  assert.equal(login.status, 200);
  const cookie = cookieOf(login);
  const token = cookie.split("=")[1];
  const saved = await f.store.read();
  assert.equal(saved.sessions.length, 1);
  assert.equal(saved.sessions[0].tokenHash.length, 64);
  assert.equal(JSON.stringify(saved).includes(token), false);
  await running.shutdown();
  running = await startRuntime(f.options);
  const profile = await fetch(baseOf(running.server) + "/api/account/profile", { headers: { Cookie: cookie } });
  assert.equal(profile.status, 200);
  const logout = await fetch(baseOf(running.server) + "/api/auth/logout", { method: "POST", headers: { Cookie: cookie } });
  assert.equal(logout.status, 200);
  const denied = await fetch(baseOf(running.server) + "/api/account/profile", { headers: { Cookie: cookie } });
  assert.equal(denied.status, 401);
});

test("failed database startup closes the listener, releases its lock, and never falls back to JSON", async (context) => {
  const f = await fixture(context);
  let listener;
  await assert.rejects(startRuntime({
    ...f.options, onListening: (server) => { listener = server; },
    async openStorage() { throw Object.assign(new Error("fixture connection rejected"), { code: "ECONNREFUSED" }); },
  }), { code: "ECONNREFUSED" });
  assert.equal(listener.listening, false);
  assert.equal(await fs.stat(path.join(f.env.APP_DATA_DIR, ".app.lock")).catch(() => null), null);
  assert.deepEqual((await fs.readdir(f.env.APP_DATA_DIR)), []);
  await assert.rejects(startRuntime({
    ...f.options, env: { ...f.env, DATABASE_DRIVER: "json" },
  }), { code: "STORAGE_CONFIGURATION" });
});

test("shutdown drains active work and stops backups before closing database storage", async (context) => {
  const f = await fixture(context);
  const events = [];
  const running = await startRuntime({
    ...f.options,
    async openStorage(...args) {
      const storage = await f.options.openStorage(...args);
      storage.close = async () => { events.push("database-closed"); };
      return storage;
    },
    createScheduler() {
      return { async start() { events.push("backups-started"); }, async stop() { events.push("backups-stopped"); } };
    },
  });
  let finish;
  const work = running.app.storageGate.withShared(async () => {
    await new Promise((resolve) => { finish = resolve; });
    events.push("work-finished");
  });
  await Promise.resolve();
  const stopping = running.shutdown();
  await new Promise(setImmediate);
  assert.equal(events.includes("database-closed"), false);
  finish();
  await Promise.all([work, stopping]);
  assert.ok(events.indexOf("backups-stopped") < events.indexOf("database-closed"));
  assert.ok(events.indexOf("work-finished") < events.indexOf("database-closed"));
});
