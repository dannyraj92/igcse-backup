const fs = require("node:fs");
const path = require("node:path");
const dotenv = require("dotenv");

function loadEnvFile(envPath = path.join(__dirname, ".env")) {
  if (!fs.existsSync(envPath)) return;
  // Host settings take priority. Do not print configuration values.
  const result = dotenv.config({ path: envPath, override: false, quiet: true });
  if (result.error) throw new Error("The private settings file could not be read.");
}

module.exports = { loadEnvFile };
