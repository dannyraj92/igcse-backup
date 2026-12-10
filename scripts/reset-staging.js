const fs = require("node:fs");
const path = require("node:path");
const { loadEnvFile } = require("../config");

if (process.env.NODE_ENV !== "test") loadEnvFile();

const root = path.resolve(__dirname, "..");
const dataPath = process.env.STAGING_DB_PATH || path.join(root, "data", "staging-db.json");

if (!fs.existsSync(dataPath)) {
  console.log("No staging database exists. Fresh seed data will be created at the next start.");
  process.exit(0);
}

const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
const backupPath = `${dataPath}.backup-${timestamp}`;
fs.renameSync(dataPath, backupPath);
console.log(`Staging data archived to ${backupPath}`);
console.log("Fresh seed data will be created at the next start.");
