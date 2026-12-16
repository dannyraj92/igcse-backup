const fs = require("node:fs");
const path = require("node:path");
const dotenv = require("dotenv");

function loadEnvFile(envPath = path.join(__dirname, ".env")) {
  if (!fs.existsSync(envPath)) return;
  // Host settings take priority. Do not print configuration values.
  try {
    const result = dotenv.config({ path: envPath, override: false, quiet: true });
    if (result.error) throw result.error;
  } catch {
    throw Object.assign(new Error("The private settings file could not be read."), { code: "ENV_CONFIGURATION" });
  }
}

module.exports = { loadEnvFile };
