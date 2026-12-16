const http = require("node:http");
const fs = require("node:fs/promises");

// Bind the assigned port before opening MySQL. Hostinger checks for a listener
// early; requests receive an honest retry response until storage is ready.
async function startRuntime(options = {}) {
  // An omitted deployment mode must never create a staging JSON database.
  // Keep a private copy so callers and other runtimes cannot change this one.
  const env = { ...(options.env || process.env) };
  if (!env.NODE_ENV) env.NODE_ENV = "production";
  if (!["production", "development", "test"].includes(env.NODE_ENV)) {
    throw Object.assign(new Error("NODE_ENV must be production, development or test."), { code: "RUNTIME_CONFIGURATION" });
  }
  if (!env.DATABASE_DRIVER) env.DATABASE_DRIVER = env.NODE_ENV === "production" ? "mysql" : "json";
  const root = options.root || __dirname;
  const host = env.HOST || "0.0.0.0";
  const portText = env.PORT === undefined || env.PORT === "" ? "4173" : env.PORT;
  if (typeof portText !== "string" || !/^\d+$/.test(portText) ||
      !Number.isSafeInteger(Number(portText)) || Number(portText) > 65535) {
    throw Object.assign(new Error("PORT must be a whole number between 0 and 65535."), { code: "RUNTIME_CONFIGURATION" });
  }
  const port = Number(portText);
  let app, storage, scheduler, release;
  let ready = false;
  let stopping = false;
  let shutdownPromise;
  const server = http.createServer((request, response) => {
    if (!ready || stopping) {
      response.writeHead(503, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store", "Retry-After": "5",
      });
      response.end(JSON.stringify({ error: "The website is starting. Please try again shortly.", code: "STARTING" }));
      return;
    }
    app.emit("request", request, response);
  });
  server.requestTimeout = 120000;
  server.headersTimeout = 30000;

  async function shutdown() {
    if (shutdownPromise) return shutdownPromise;
    stopping = true;
    ready = false;
    shutdownPromise = (async () => {
      app?.stopWorkers?.();
      const closed = new Promise((resolve) => {
        if (!server.listening) resolve();
        else server.close(resolve);
      });
      server.closeIdleConnections();
      try {
        await scheduler?.stop();
        await closed;
        await app?.dispose?.();
      } finally {
        try { await storage?.close(); }
        finally { await release?.(); }
      }
    })();
    return shutdownPromise;
  }
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, () => {
        server.removeListener("error", reject);
        resolve();
      });
    });
    options.onListening?.(server);
    const driver = env.DATABASE_DRIVER;
    if (!["json", "mysql"].includes(driver) || (env.NODE_ENV === "production" && driver !== "mysql")) {
      throw Object.assign(new Error("Use DATABASE_DRIVER=mysql for production."), { code: "STORAGE_CONFIGURATION" });
    }
    // Loading the PDF renderer and mail/payment libraries happens after listen.
    const { createAppServer, createProductionDatabase, normaliseDatabase } = require("./server");
    const { createStorageGate } = require("./storage-gate");
    const gate = createStorageGate();
    const appOptions = { ...options.appOptions, env, storageGate: gate };
    if (driver === "mysql") {
      const { readConfig, openProductionStorage } = require("./production-storage");
      const settings = readConfig(env, root);
      await fs.mkdir(settings.dataDirectory, { recursive: true, mode: 0o700 });
      await fs.chmod(settings.dataDirectory, 0o700);
      const { claimProcessLock } = require("./storage-lock");
      release = await claimProcessLock(settings.dataDirectory);
      storage = await (options.openStorage || openProductionStorage)({
        env, root, databaseFactory: () => createProductionDatabase(env), normalise: normaliseDatabase,
      });
      const database = await storage.store.read();
      if (!Array.isArray(database.users) || !database.users.some((user) =>
        user.role === "admin" && typeof user.email === "string" &&
        /^[a-f0-9]{32}$/.test(user.salt || "") && /^[a-f0-9]{128}$/.test(user.hash || ""))) {
        throw Object.assign(new Error("Production storage has no usable administrator account. Restore a verified backup."), { code: "STORAGE_INVALID" });
      }
      Object.assign(appOptions, {
        store: storage.store, applicationStoragePath: storage.applicationStoragePath,
        profilePhotoStoragePath: storage.profilePhotoStoragePath,
      });
      if (storage.settings.backupEnabled) {
        const { createBackupScheduler } = require("./storage-backup-scheduler");
        scheduler = (options.createScheduler || createBackupScheduler)({
          store: storage.store, uploadsDirectory: storage.uploadsDirectory,
          backupDirectory: storage.backupDirectory,
          withExclusive: gate.withExclusive,
          intervalHours: storage.settings.backupIntervalHours,
          keepDaily: storage.settings.backupKeepDaily,
        });
      }
    }
    app = (options.createApplication || createAppServer)(appOptions);
    await scheduler?.start();
    app.emit("listening");
    ready = true;
    return { server, app, storage, scheduler, shutdown };
  } catch (error) {
    await shutdown().catch(() => {});
    throw error;
  }
}

module.exports = { startRuntime };
