const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { readConfig, readStorageSettings, openProductionStorage } = require("../production-storage");

function fixture(context) {
  const directory = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "igcse-private-storage-test-"));
  const root = path.join(directory, "source");
  fs.mkdirSync(root);
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const env = {
    DATABASE_DRIVER: "mysql", APP_DATA_DIR: path.join(directory, "private-data"),
    MYSQL_HOST: "127.0.0.1", MYSQL_DATABASE: "test_igcse", MYSQL_USER: "test_app",
    MYSQL_PASSWORD: "Disposable-Test-Password!2026",
  };
  return { directory, root, env };
}

// A small driver-contract fixture; transaction rollback/concurrency are covered
// separately by mysql-store.test.js. No hosting credentials or network are used.
function poolFixture() {
  let root, revision = 0, records = [];
  return {
    ends: 0,
    async execute(sql, values = []) {
      if (sql.startsWith("CREATE TABLE")) return [[], []];
      if (sql.startsWith("INSERT IGNORE")) { root ||= values[0]; return [[], []]; }
      throw new Error("Unexpected setup query");
    },
    async getConnection() {
      return {
        async query() {}, async beginTransaction() {}, async commit() {}, async rollback() {}, release() {},
        async execute(sql, values = []) {
          if (sql.startsWith("SELECT root_json")) return [[{ root_json: root, revision }], []];
          if (sql.startsWith("SELECT collection_name")) return [records, []];
          if (sql.startsWith("DELETE FROM")) { records = []; return [[], []]; }
          if (sql.startsWith("INSERT INTO")) {
            for (let index = 0; index < values.length; index += 3) {
              records.push({ collection_name: values[index], item_index: values[index + 1], payload: values[index + 2] });
            }
            return [[], []];
          }
          if (sql.startsWith("UPDATE ")) { root = values[0]; revision++; return [[], []]; }
          throw new Error("Unexpected transaction query");
        },
      };
    },
    async end() { this.ends++; },
  };
}

test("production configuration uses dedicated private directories and safe backup defaults", (context) => {
  const { env, root } = fixture(context);
  const settings = readConfig(env, root);
  assert.equal(settings.dataDirectory, env.APP_DATA_DIR);
  assert.equal(settings.storagePath, path.join(env.APP_DATA_DIR, "uploads", "materials"));
  assert.equal(settings.profilePhotoStoragePath, path.join(env.APP_DATA_DIR, "uploads", "profile-photos"));
  assert.equal(settings.applicationStoragePath, path.join(env.APP_DATA_DIR, "uploads", "tutor-applications"));
  assert.equal(settings.backupDirectory, path.join(env.APP_DATA_DIR, "backups"));
  assert.equal(settings.backupEnabled, true);
  assert.equal(settings.backupIntervalHours, 24);
  assert.equal(settings.backupKeepDaily, 7);
  assert.equal(settings.mysql.port, 3306);
  assert.equal(fs.existsSync(env.APP_DATA_DIR), false, "Reading settings must not create files");
  assert.deepEqual(readStorageSettings({ env, root }), settings);
});

test("production storage is opt-in and rejects missing database settings without exposing values", (context) => {
  const { env, root } = fixture(context);
  for (const key of ["DATABASE_DRIVER", "APP_DATA_DIR", "MYSQL_HOST", "MYSQL_DATABASE", "MYSQL_USER", "MYSQL_PASSWORD"]) {
    const missing = { ...env };
    delete missing[key];
    assert.throws(() => readConfig(missing, root), (error) => {
      assert.equal(error.code, "STORAGE_CONFIGURATION");
      assert.ok(error.message.includes(key));
      assert.ok(!error.message.includes(env.MYSQL_PASSWORD));
      return true;
    });
  }
  assert.throws(() => readConfig({ ...env, DATABASE_DRIVER: "json" }, root), /DATABASE_DRIVER=mysql/);
});

test("data storage cannot be placed in source, deployment folders or an ancestor of source", (context) => {
  const { directory, env, root } = fixture(context);
  for (const candidate of [
    root, path.join(root, "data"), directory, path.dirname(directory),
    path.join(directory, "public_html", "private"), path.join(directory, "hbuilds", "private"),
    path.join(directory, "PUBLIC_HTML", "private"), "relative/data", "/",
  ]) {
    assert.throws(() => readConfig({ ...env, APP_DATA_DIR: candidate }, root), { code: "STORAGE_CONFIGURATION" });
  }
});

test("the old Hostinger private directory name works only when it does not conflict", (context) => {
  const { directory, env, root } = fixture(context);
  const alias = { ...env, HOSTINGER_PRIVATE_DIRECTORY: env.APP_DATA_DIR };
  delete alias.APP_DATA_DIR;
  assert.equal(readConfig(alias, root).dataDirectory, env.APP_DATA_DIR);
  assert.equal(readConfig({ ...env, HOSTINGER_PRIVATE_DIRECTORY: env.APP_DATA_DIR }, root).dataDirectory, env.APP_DATA_DIR);
  assert.throws(() => readConfig({
    ...env, HOSTINGER_PRIVATE_DIRECTORY: path.join(directory, "another-private-directory"),
  }, root), /must name the same directory/);
});

test("backup folders must not overlap uploads or the application source", (context) => {
  const { directory, env, root } = fixture(context);
  for (const backup of [
    env.APP_DATA_DIR, path.join(env.APP_DATA_DIR, "uploads"),
    path.join(env.APP_DATA_DIR, "uploads", "materials", "backups"),
    root, path.join(root, "backups"), directory, "relative/backups",
  ]) {
    assert.throws(() => readConfig({ ...env, BACKUP_DIRECTORY: backup }, root), { code: "STORAGE_CONFIGURATION" });
  }
  const backupDirectory = path.join(directory, "separate-backups");
  assert.equal(readConfig({ ...env, BACKUP_DIRECTORY: backupDirectory }, root).backupDirectory, backupDirectory);
});

test("symbolic links in existing storage parents are rejected before any database connection", async (context) => {
  const { directory, env, root } = fixture(context);
  const target = path.join(directory, "elsewhere");
  const link = path.join(directory, "linked");
  fs.mkdirSync(target);
  fs.symlinkSync(target, link, "dir");
  const pool = poolFixture();
  await assert.rejects(openProductionStorage({
    env: { ...env, APP_DATA_DIR: path.join(link, "private") }, root, pool,
  }), /symbolic links/);
  assert.equal(pool.ends, 0);
  assert.equal(fs.existsSync(path.join(target, "private")), false);
});

test("nested symlinks and files in place of private directories fail closed", (context) => {
  const { directory, env, root } = fixture(context);
  fs.mkdirSync(env.APP_DATA_DIR);
  fs.writeFileSync(path.join(env.APP_DATA_DIR, "uploads"), "not a directory");
  assert.throws(() => readConfig(env, root), /wrong file type/);
  fs.unlinkSync(path.join(env.APP_DATA_DIR, "uploads"));
  fs.mkdirSync(path.join(directory, "outside-uploads"));
  fs.symlinkSync(path.join(directory, "outside-uploads"), path.join(env.APP_DATA_DIR, "uploads"), "dir");
  assert.throws(() => readConfig(env, root), /symbolic links/);
});

test("backup intervals, retention, boolean values and ports are validated", (context) => {
  const { env, root } = fixture(context);
  for (const [key, value] of [
    ["BACKUP_INTERVAL_HOURS", "0"], ["BACKUP_INTERVAL_HOURS", "169"], ["BACKUP_INTERVAL_HOURS", "1.5"],
    ["BACKUP_KEEP_DAILY", "0"], ["BACKUP_KEEP_DAILY", "366"], ["BACKUP_KEEP_DAILY", "-1"],
    ["MYSQL_PORT", "65536"], ["MYSQL_PORT", "1; DROP DATABASE"],
    ["BACKUP_ENABLED", "yes"], ["MYSQL_SSL", "maybe"],
  ]) {
    assert.throws(() => readConfig({ ...env, [key]: value }, root), { code: "STORAGE_CONFIGURATION" });
  }
  const settings = readConfig({
    ...env, BACKUP_INTERVAL_HOURS: "48", BACKUP_KEEP_DAILY: "14", BACKUP_ENABLED: "false", MYSQL_PORT: "3307",
  }, root);
  assert.equal(settings.backupIntervalHours, 48);
  assert.equal(settings.backupKeepDaily, 14);
  assert.equal(settings.backupEnabled, false);
  assert.equal(settings.mysql.port, 3307);
});

test("TLS always verifies the MySQL certificate and password whitespace is preserved", (context) => {
  const { env, root } = fixture(context);
  const settings = readConfig({ ...env, MYSQL_SSL: "true", MYSQL_PASSWORD: "  Significant spaces  " }, root);
  assert.deepEqual(settings.mysql.ssl, { rejectUnauthorized: true, minVersion: "TLSv1.2" });
  assert.equal(settings.mysql.password, "  Significant spaces  ");
});

test("invalid connection names and URI-style host settings are rejected", (context) => {
  const { env, root } = fixture(context);
  for (const override of [
    { MYSQL_HOST: "mysql://user:secret@example.test" }, { MYSQL_HOST: "database host" },
    { MYSQL_DATABASE: "name`" }, { MYSQL_USER: "user\ninjected" },
  ]) assert.throws(() => readConfig({ ...env, ...override }, root), { code: "STORAGE_CONFIGURATION" });
});

test("opening production storage creates private folders and wires the MySQL store without JSON files", async (context) => {
  const { env, root } = fixture(context);
  fs.mkdirSync(env.APP_DATA_DIR, { mode: 0o755 });
  const pool = poolFixture();
  const production = await openProductionStorage({
    env, root, pool, databaseFactory: () => ({ version: 6, users: [{ id: "owner" }], resources: [] }),
  });
  for (const directory of [
    production.dataDirectory, production.uploadsDirectory, production.backupDirectory,
    production.store.storagePath, production.profilePhotoStoragePath, production.applicationStoragePath,
  ]) {
    assert.equal(fs.statSync(directory).mode & 0o777, 0o700);
  }
  assert.deepEqual(await production.store.read(), { version: 6, users: [{ id: "owner" }], resources: [] });
  assert.equal(production.settings.dataDirectory, production.dataDirectory);
  assert.equal(fs.readdirSync(env.APP_DATA_DIR).some((name) => name.endsWith(".json")), false);
  await production.close();
  assert.equal(pool.ends, 1);
});

test("opening an existing database for backup never creates accounts", async (context) => {
  const { env, root } = fixture(context);
  const pool = poolFixture();
  await assert.rejects(openProductionStorage({
    env, root, pool, existingOnly: true,
    databaseFactory() { assert.fail("Backup must never initialise accounts"); },
  }), { code: "STORAGE_NOT_INITIALISED" });
  assert.equal(pool.ends, 1);
});

test("a configured MySQL CA file must be private, regular, absolute and outside source", async (context) => {
  const { env, root } = fixture(context);
  fs.mkdirSync(env.APP_DATA_DIR);
  const ca = path.join(env.APP_DATA_DIR, "mysql-ca.pem");
  fs.writeFileSync(ca, "-----BEGIN CERTIFICATE-----\nTEST ONLY\n-----END CERTIFICATE-----\n", { mode: 0o644 });
  await assert.rejects(openProductionStorage({
    env: { ...env, MYSQL_SSL: "true", MYSQL_SSL_CA_FILE: ca }, root, pool: poolFixture(),
    databaseFactory: () => ({ users: [] }),
  }), /private regular file/);
  fs.chmodSync(ca, 0o600);
  const production = await openProductionStorage({
    env: { ...env, MYSQL_SSL: "true", MYSQL_SSL_CA_FILE: ca }, root, pool: poolFixture(),
    databaseFactory: () => ({ users: [] }),
  });
  await production.close();
  for (const override of [
    { MYSQL_SSL_CA_FILE: ca }, { MYSQL_SSL: "true", MYSQL_SSL_CA_FILE: "relative/ca.pem" },
    { MYSQL_SSL: "true", MYSQL_SSL_CA_FILE: path.join(root, "ca.pem") },
  ]) {
    assert.throws(() => readConfig({ ...env, ...override }, root), { code: "STORAGE_CONFIGURATION" });
  }
});
