require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { loadEnvFile } = require("../config");
const { createAppServer, createStore } = require("../server");

function preserveEnvironment(context, keys) {
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  context.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

test("private settings load quotes and equals signs without overriding host settings", (context) => {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-env-loader-"));
  context.after(() => fs.rmSync(temporaryRoot, { recursive: true, force: true }));
  const keys = ["IGCSE_QA_SECRET", "IGCSE_QA_OVERRIDE", "IGCSE_QA_SINGLE"];
  preserveEnvironment(context, keys);
  for (const key of keys) delete process.env[key];
  process.env.IGCSE_QA_OVERRIDE = "host-fixture";
  const envPath = path.join(temporaryRoot, ".env");
  fs.writeFileSync(envPath, [
    "# Disposable test values only",
    'IGCSE_QA_SECRET="dummy=fixture"',
    "IGCSE_QA_OVERRIDE=file-fixture",
    "IGCSE_QA_SINGLE='single-quoted-fixture'",
    "invalid-key=ignored",
    "not an assignment",
    "",
  ].join("\r\n"), { mode: 0o600 });
  loadEnvFile(envPath);
  assert.equal(process.env.IGCSE_QA_SECRET, "dummy=fixture");
  assert.equal(process.env.IGCSE_QA_OVERRIDE, "host-fixture");
  assert.equal(process.env.IGCSE_QA_SINGLE, "single-quoted-fixture");
  assert.doesNotThrow(() => loadEnvFile(path.join(temporaryRoot, "missing.env")));
});

test("private settings read failures expose only a fixed configuration error", (context) => {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-env-unreadable-"));
  context.after(() => fs.rmSync(temporaryRoot, { recursive: true, force: true }));
  assert.throws(() => loadEnvFile(temporaryRoot), {
    code: "ENV_CONFIGURATION",
    message: "The private settings file could not be read.",
  });
});

test("new accounts require private seed settings and existing accounts stay unchanged", (context) => {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-env-accounts-"));
  context.after(() => fs.rmSync(temporaryRoot, { recursive: true, force: true }));
  preserveEnvironment(context, [
    "STAGING_ADMIN_EMAIL", "STAGING_ADMIN_PASSWORD",
    "STAGING_CUSTOMER_EMAIL", "STAGING_CUSTOMER_PASSWORD",
  ]);
  const dbPath = path.join(temporaryRoot, "staging-db.json");
  const storagePath = path.join(temporaryRoot, "materials");
  const fixtureAdminPassword = process.env.STAGING_ADMIN_PASSWORD;
  delete process.env.STAGING_ADMIN_PASSWORD;
  assert.throws(() => createStore(dbPath, storagePath), {
    message: "Set STAGING_ADMIN_PASSWORD in your private .env before creating staging accounts.",
  });
  assert.equal(fs.existsSync(dbPath), false);
  process.env.STAGING_ADMIN_PASSWORD = fixtureAdminPassword;
  process.env.STAGING_ADMIN_EMAIL = "private-owner@example.test";
  process.env.STAGING_CUSTOMER_EMAIL = "private-customer@example.test";
  const store = createStore(dbPath, storagePath);
  const original = fs.readFileSync(dbPath);
  const users = store.read().users;
  assert.equal(users.find((user) => user.role === "admin").email, "private-owner@example.test");
  assert.equal(users.find((user) => user.role === "customer").email, "private-customer@example.test");
  for (const user of users) {
    assert.equal(user.password, undefined);
    assert.ok(user.hash);
    assert.ok(user.salt);
  }
  delete process.env.STAGING_ADMIN_PASSWORD;
  delete process.env.STAGING_CUSTOMER_PASSWORD;
  assert.deepEqual(createStore(dbPath, storagePath).read().users, users);
  assert.deepEqual(fs.readFileSync(dbPath), original);
});

test("private environment files and server source are never served to browsers", async (context) => {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-env-http-"));
  const server = createAppServer({
    dbPath: path.join(temporaryRoot, "staging-db.json"),
    storagePath: path.join(temporaryRoot, "materials"),
  });
  context.after(async () => {
    if (server.listening) await new Promise((resolve) => server.close(resolve));
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  for (const pathname of ["/.env", "/.env.example", "/.env.backup", "/nested/.env", "/%2eenv", "/.env/child"]) {
    const response = await fetch(`${baseUrl}${pathname}`);
    assert.equal(response.status, 404, pathname);
    assert.deepEqual(await response.json(), { error: "Not found." });
  }
  for (const pathname of ["/config.js", "/server.js", "/scripts/reset-staging.js"]) {
    const response = await fetch(`${baseUrl}${pathname}`);
    assert.match(response.headers.get("content-type"), /text\/html/);
    assert.doesNotMatch(await response.text(), /STAGING_ADMIN_PASSWORD|STRIPE_SECRET_KEY|loadEnvFile/);
  }
  const app = await (await fetch(`${baseUrl}/app.js`)).text();
  assert.doesNotMatch(app, /TestOnlyOwner!2026|TestOnlyCustomer!2026|STAGING_ADMIN_PASSWORD|STRIPE_SECRET_KEY/);
});

test("customer and owner sign-in pages do not prefill or advertise credentials", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8")
    .replace(/\nbootstrap\(\);\s*$/, "");
  const sandbox = {
    module: { exports: {} },
    document: { querySelector: () => ({}), addEventListener() {} },
    window: { addEventListener() {} },
  };
  vm.runInNewContext(`${source}\nmodule.exports = { renderSignIn, renderAdmin };`, sandbox);
  const view = sandbox.module.exports;
  const customer = view.renderSignIn(new URLSearchParams());
  const owner = view.renderAdmin();
  for (const id of ["auth-email", "auth-password"]) {
    assert.doesNotMatch(customer.match(new RegExp(`<input[^>]*id="${id}"[^>]*>`))[0], /\bvalue=/);
  }
  for (const id of ["admin-email", "admin-password"]) {
    assert.doesNotMatch(owner.match(new RegExp(`<input[^>]*id="${id}"[^>]*>`))[0], /\bvalue=/);
  }
  assert.doesNotMatch(customer, /staging password|staging credentials/i);
});
