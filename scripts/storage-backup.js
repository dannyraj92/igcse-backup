const path = require("node:path");
const { loadEnvFile } = require("../config");
const { createBackup } = require("../storage-backups");

const root = path.resolve(__dirname, "..");

async function withOfflineStorage(operation, { env = process.env } = {}) {
  const { readStorageSettings, openProductionStorage } = require("../production-storage");
  const { claimProcessLock } = require("../storage-lock");
  const settings = readStorageSettings({ env, root });
  const release = await claimProcessLock(settings.dataDirectory);
  let storage;
  try {
    const { createProductionDatabase, normaliseDatabase } = require("../server");
    storage = await openProductionStorage({
      env, root, existingOnly: true,
      databaseFactory: createProductionDatabase, normalise: normaliseDatabase,
    });
    return await operation(storage);
  } finally {
    try { await storage?.close(); }
    finally { await release(); }
  }
}

async function main(args = process.argv.slice(2)) {
  if (args.includes("--help")) {
    console.log("Usage: node scripts/storage-backup.js --offline");
    console.log("Stop the Node.js application first. This command refuses an existing application lock.");
    return;
  }
  if (args.length !== 1 || args[0] !== "--offline") {
    throw new Error("Stop the application, then run: node scripts/storage-backup.js --offline");
  }
  loadEnvFile();
  const result = await withOfflineStorage((storage) => createBackup({
    store: storage.store,
    uploadsDirectory: storage.uploadsDirectory,
    backupDirectory: storage.backupDirectory,
    keepDaily: storage.settings.backupKeepDaily,
    offline: true,
  }));
  console.log(`Backup verified and saved: ${result.backupPath}`);
  if (result.retentionWarning) console.error("Backup succeeded, but old backup cleanup needs attention.");
}

if (require.main === module) {
  main().catch((error) => {
    // SQL/provider exceptions may contain connection details; keep them private.
    console.error(error.code === "STORAGE_IN_USE"
      ? "The application or another storage command holds the private storage lock. Stop it before continuing."
      : "Backup could not finish. Check the private storage/database settings and the application lock; existing backups were kept.");
    process.exitCode = 1;
  });
}

module.exports = { main, withOfflineStorage };
