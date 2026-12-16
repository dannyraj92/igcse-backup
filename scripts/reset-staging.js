const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

// This utility must never load production settings or touch a default database.
const configuredPath = process.env.STAGING_DB_PATH;
const temporaryRoot = fs.realpathSync(os.tmpdir());
let dataPath = "";
try {
  if (configuredPath && path.isAbsolute(configuredPath)) {
    dataPath = path.join(fs.realpathSync(path.dirname(configuredPath)), path.basename(configuredPath));
  }
} catch { /* An absent or unavailable test directory is rejected below. */ }
const relativePath = dataPath ? path.relative(temporaryRoot, dataPath) : "";
if (process.env.NODE_ENV !== "test" || !relativePath ||
    path.isAbsolute(relativePath) || relativePath === ".." || relativePath.startsWith(`..${path.sep}`)) {
  console.error("Database reset is restricted to NODE_ENV=test with an explicit temporary STAGING_DB_PATH.");
  process.exit(1);
}

if (!fs.existsSync(dataPath)) {
  console.log("No staging database exists. Fresh seed data will be created at the next start.");
  process.exit(0);
}
if (!fs.lstatSync(dataPath).isFile()) {
  console.error("The disposable test database must be a regular file.");
  process.exit(1);
}

const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
const backupPath = `${dataPath}.backup-${timestamp}`;
fs.renameSync(dataPath, backupPath);
console.log(`Staging data archived to ${backupPath}`);
console.log("Fresh seed data will be created at the next start.");
