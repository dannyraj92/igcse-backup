const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "start.js"), "utf8");
const prefix = "IGCSE Library could not start. ";
const configurationFallback = "Check DATABASE_DRIVER, APP_DATA_DIR, the MySQL settings and initial ADMIN_EMAIL/ADMIN_PASSWORD.";
const fallback = "Check the database connection and private storage permissions.";
const privateSentinel = "PRIVATE_PASSWORD_SQL_AND_CUSTOMER_FIXTURE";

async function runStartup({ error, pending = false, loadingError, env = {} } = {}) {
  const events = [];
  const logs = [];
  const errors = [];
  const signals = new Map();
  let resolveRuntime;
  const running = { async shutdown() { events.push("shutdown"); } };
  const fakeProcess = {
    env: { ...env },
    once(signal, callback) { signals.set(signal, callback); },
  };
  vm.runInNewContext(source, {
    require(name) {
      if (name === "./config") return {
        loadEnvFile() {
          events.push("load-env");
          if (loadingError) throw loadingError;
        },
      };
      if (name === "./runtime") return {
        startRuntime() {
          events.push("start-runtime");
          if (pending) return new Promise((resolve) => { resolveRuntime = resolve; });
          return error ? Promise.reject(error) : Promise.resolve(running);
        },
      };
      assert.fail(`Unexpected startup dependency: ${name}`);
    },
    process: fakeProcess,
    console: {
      log(message) { logs.push(message); },
      error(message) { errors.push(message); },
    },
  }, { filename: "start.js" });
  const flush = () => new Promise(setImmediate);
  await flush();
  return {
    events, logs, errors, signals, process: fakeProcess, flush,
    resolveRuntime() { resolveRuntime(running); },
  };
}

async function expectConfiguration(message, diagnostic) {
  const startup = await runStartup({
    error: Object.assign(new Error(message), { code: "STORAGE_CONFIGURATION" }),
  });
  assert.deepEqual(startup.errors, [prefix + diagnostic]);
  assert.deepEqual(startup.logs, []);
  assert.deepEqual(startup.events, ["load-env", "start-runtime"]);
  assert.equal(startup.process.exitCode, 1);
}

test("administrator setup diagnostics name missing or invalid settings without values", async () => {
  await expectConfiguration(
    "Use an ADMIN_PASSWORD between 15 and 128 characters.",
    "Set ADMIN_PASSWORD to a password between 15 and 128 characters.",
  );
  await expectConfiguration("Set a valid ADMIN_EMAIL in your private settings.", "Set ADMIN_EMAIL to a valid email address.");
  for (const key of ["ADMIN_EMAIL", "ADMIN_PASSWORD"]) {
    await expectConfiguration(
      `Set ${key} in your private .env before creating the administrator account.`,
      `Set ${key} in the private environment settings before creating the administrator account.`,
    );
  }
});

test("missing MySQL settings and both driver validation messages have specific diagnostics", async () => {
  for (const key of ["MYSQL_HOST", "MYSQL_DATABASE", "MYSQL_USER", "MYSQL_PASSWORD"]) {
    await expectConfiguration(`Set ${key} in the private environment settings.`, `Set ${key} in the private environment settings.`);
  }
  for (const message of [
    "Use DATABASE_DRIVER=mysql for production.", "Set DATABASE_DRIVER=mysql to use production storage.",
  ]) {
    await expectConfiguration(message, "Set DATABASE_DRIVER=mysql for production.");
  }
  await expectConfiguration("MYSQL_HOST must contain only a database hostname or IP address.", "Set MYSQL_HOST to a database hostname or IP address.");
  await expectConfiguration(
    "Use the exact database name and username supplied by the hosting provider.",
    "Check MYSQL_DATABASE and MYSQL_USER: use the exact names supplied by the hosting provider.",
  );
});

test("private storage diagnostics identify alias conflicts, locations and path checks", async () => {
  for (const [message, diagnostic] of [
    ["APP_DATA_DIR and HOSTINGER_PRIVATE_DIRECTORY must name the same directory.", "Check APP_DATA_DIR and HOSTINGER_PRIVATE_DIRECTORY: both must name the same private directory."],
    ["APP_DATA_DIR must be outside the application source directory.", "Set APP_DATA_DIR outside the application source directory."],
    ["The backup directory must be separate from uploads and application source.", "Set BACKUP_DIRECTORY outside the uploads and application source directories."],
    ["The private storage path could not be inspected.", "Check access to private storage paths: the application could not inspect a configured path."],
    ["Private storage paths must not contain symbolic links.", "Check private storage paths: symbolic links are not allowed."],
    ["A private storage path has the wrong file type.", "Check private storage paths: a configured directory or file has the wrong file type."],
  ]) await expectConfiguration(message, diagnostic);
  for (const key of ["APP_DATA_DIR", "BACKUP_DIRECTORY"]) {
    await expectConfiguration(`Set ${key} to an absolute private directory.`, `Set ${key} to an absolute private directory.`);
    await expectConfiguration(`${key} must name a dedicated private directory.`, `Set ${key} to a dedicated private directory.`);
    await expectConfiguration(`${key} must be outside public_html and hbuilds.`, `Set ${key} outside public_html and hbuilds.`);
  }
});

test("numeric and boolean diagnostics name the key and its allowed values", async () => {
  for (const [key, minimum, maximum] of [
    ["MYSQL_PORT", 1, 65535], ["BACKUP_INTERVAL_HOURS", 1, 168], ["BACKUP_KEEP_DAILY", 1, 365],
  ]) {
    const diagnostic = `Set ${key} to a whole number between ${minimum} and ${maximum}.`;
    await expectConfiguration(`${key} must be a whole number.`, diagnostic);
    await expectConfiguration(`${key} is outside its allowed range.`, diagnostic);
  }
  for (const key of ["MYSQL_SSL", "BACKUP_ENABLED"]) {
    await expectConfiguration(`${key} must be true or false.`, `Set ${key} to true or false.`);
  }
});

test("certificate and internal setup diagnostics use only fixed messages", async () => {
  for (const [message, diagnostic] of [
    ["MYSQL_SSL must be true when a CA file is configured.", "Set MYSQL_SSL=true when MYSQL_SSL_CA_FILE is configured."],
    ["MYSQL_SSL_CA_FILE must be an absolute private file path.", "Set MYSQL_SSL_CA_FILE to an absolute private certificate file path."],
    ["MYSQL_SSL_CA_FILE must be outside public and application source directories.", "Set MYSQL_SSL_CA_FILE outside public and application source directories."],
    ["The MySQL CA file must be a private regular file no larger than 1 MB.", "Check MYSQL_SSL_CA_FILE: use a private regular file no larger than 1 MB."],
    ["The MySQL CA file could not be read.", "Check MYSQL_SSL_CA_FILE: the certificate file could not be read."],
    ["A MySQL connection pool is required.", "The application is missing a valid MySQL connection pool."],
    ["A new database requires an administrator setup.", "The application is missing the administrator setup function for a new database."],
  ]) await expectConfiguration(message, diagnostic);
});

test("unknown errors and almost matching messages cannot expose driver or private details", async () => {
  for (const [code, message, diagnostic] of [
    ["STORAGE_CONFIGURATION", `Use an ADMIN_PASSWORD between 15 and 128 characters. ${privateSentinel}`, configurationFallback],
    ["STORAGE_CONFIGURATION", "toString", configurationFallback],
    ["STORAGE_CONFIGURATION", "__proto__", configurationFallback],
    ["STORAGE_CONFIGURATION", privateSentinel, configurationFallback],
    ["STORAGE_DATABASE", privateSentinel, fallback],
    ["ER_ACCESS_DENIED_ERROR", privateSentinel, fallback],
    [undefined, privateSentinel, fallback],
    ["ER_ACCESS_DENIED_ERROR", "Use an ADMIN_PASSWORD between 15 and 128 characters.", fallback],
    ["STORAGE_CONFIGURATION", "Use an ADMIN_PASSWORD between 15 and 128 characters.", "Set ADMIN_PASSWORD to a password between 15 and 128 characters."],
  ]) {
    const error = Object.assign(new Error(message), {
      code, sql: `SELECT '${privateSentinel}'`, sqlMessage: privateSentinel,
      password: privateSentinel, parameters: [privateSentinel], cause: new Error(privateSentinel),
    });
    const startup = await runStartup({ error });
    assert.deepEqual(startup.errors, [prefix + diagnostic]);
    assert.equal(JSON.stringify([...startup.logs, ...startup.errors]).includes(privateSentinel), false);
    assert.equal(startup.process.exitCode, 1);
  }
});

test("existing non-configuration failure diagnostics and failure status are preserved", async () => {
  for (const [code, diagnostic] of [
    ["STORAGE_IN_USE", "Private storage is already in use. See STORAGE_BACKUPS.md before clearing the lock."],
    ["STORAGE_INVALID", "The database needs attention. Restore a verified backup; it was not reset."],
    ["EADDRINUSE", "The assigned port is already in use."],
  ]) {
    const startup = await runStartup({ error: Object.assign(new Error(privateSentinel), { code }) });
    assert.deepEqual(startup.errors, [prefix + diagnostic]);
    assert.equal(startup.process.exitCode, 1);
  }
});

test("runtime setting diagnostics and private file failures never expose supplied values", async () => {
  for (const [message, diagnostic] of [
    ["NODE_ENV must be production, development or test.", "Set NODE_ENV=production for the live website."],
    ["PORT must be a whole number between 0 and 65535.", "Set PORT to the numeric port assigned by the hosting provider."],
  ]) {
    const startup = await runStartup({
      error: Object.assign(new Error(message), { code: "RUNTIME_CONFIGURATION" }),
    });
    assert.deepEqual(startup.errors, [prefix + diagnostic]);
    assert.equal(startup.process.exitCode, 1);
  }
  const unreadable = await runStartup({
    loadingError: Object.assign(new Error(privateSentinel), { code: "ENV_CONFIGURATION" }),
  });
  assert.deepEqual(unreadable.events, ["load-env"]);
  assert.deepEqual(unreadable.errors, [
    prefix + "The private settings file could not be read. Check its location and file permissions.",
  ]);
  assert.equal(unreadable.process.exitCode, 1);
  const origin = await runStartup({
    error: Object.assign(new Error("PUBLIC_BASE_URL must be the website's HTTPS origin without a path."),
      { code: "ENV_CONFIGURATION" }),
  });
  assert.deepEqual(origin.errors, [
    prefix + "Set PUBLIC_BASE_URL to the current website's HTTPS origin, without a page path, query or fragment.",
  ]);
  assert.equal(origin.process.exitCode, 1);
  const unsafeOrigin = await runStartup({
    error: Object.assign(new Error(`PUBLIC_BASE_URL ${privateSentinel}`), { code: "ENV_CONFIGURATION" }),
  });
  assert.equal(unsafeOrigin.errors.some((message) => message.includes(privateSentinel)), false);
  for (const code of ["toString", "__proto__", undefined]) {
    const startup = await runStartup({ error: Object.assign(new Error(privateSentinel), { code }) });
    assert.deepEqual(startup.errors, [prefix + fallback]);
  }
});

test("startup defaults to production and preserves explicit test or development mode", async () => {
  const production = await runStartup();
  assert.equal(production.process.env.NODE_ENV, "production");
  for (const mode of ["test", "development"]) {
    const explicit = await runStartup({ env: { NODE_ENV: mode } });
    assert.equal(explicit.process.env.NODE_ENV, mode);
    assert.deepEqual(explicit.errors, []);
  }
});

test("successful startup, signal shutdown and interruption before readiness remain unchanged", async () => {
  const startup = await runStartup();
  assert.deepEqual(startup.events, ["load-env", "start-runtime"]);
  assert.deepEqual(startup.logs, ["IGCSE Library is ready."]);
  assert.deepEqual(startup.errors, []);
  assert.equal(startup.process.exitCode, undefined);
  assert.deepEqual([...startup.signals.keys()], ["SIGTERM", "SIGINT"]);
  startup.signals.get("SIGTERM")();
  await startup.flush();
  assert.deepEqual(startup.events, ["load-env", "start-runtime", "shutdown"]);
  assert.equal(startup.process.exitCode, 0);

  const interrupted = await runStartup({ pending: true });
  interrupted.signals.get("SIGINT")();
  interrupted.resolveRuntime();
  await interrupted.flush();
  assert.deepEqual(interrupted.events, ["load-env", "start-runtime", "shutdown"]);
  assert.deepEqual(interrupted.logs, []);
  assert.deepEqual(interrupted.errors, []);
});
