const path = require("node:path");
const { loadEnvFile } = require("../config");
const { restoreBackup, verifyBackup } = require("../storage-backups");
const { withOfflineStorage } = require("./storage-backup");

async function main(args = process.argv.slice(2)) {
  if (args.includes("--help")) {
    console.log("Usage: node scripts/storage-restore.js --offline --confirm-restore /absolute/path/to/backup");
    console.log("Stop the Node.js application first. Restore replaces the database and private uploads together.");
    return;
  }
  const paths = args.filter((value) => !value.startsWith("--"));
  if (args.length !== 3 || !args.includes("--offline") || !args.includes("--confirm-restore") ||
      paths.length !== 1 || !path.isAbsolute(paths[0])) {
    throw new Error("Stop the application, then run: node scripts/storage-restore.js --offline --confirm-restore /absolute/path/to/backup");
  }
  const backupPath = paths[0];
  // Verify before opening the destination database or its connection pool.
  await verifyBackup({ backupPath });
  loadEnvFile();
  const result = await withOfflineStorage((storage) => restoreBackup({
    store: storage.store,
    uploadsDirectory: storage.uploadsDirectory,
    backupPath,
    offline: true,
  }));
  console.log(`Database and uploads restored from ${result.id}.`);
  console.log("Keep the site closed until accounts, invoices and material access have been checked. Customers must sign in again.");
  if (result.cleanupWarning) console.error("Restore succeeded, but a previous upload directory needs private cleanup.");
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.code === "STORAGE_IN_USE"
      ? "The application or another storage command holds the private storage lock. Stop it before restoring."
      : error instanceof AggregateError
        ? "Restore failed and rollback needs administrator recovery. Keep the application stopped and preserve every recovery directory."
        : "Restore could not finish. Check the backup integrity, private database settings and application lock. Keep the application stopped until checked.");
    process.exitCode = 1;
  });
}

module.exports = { main };
