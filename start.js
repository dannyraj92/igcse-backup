const { loadEnvFile } = require("./config");
const { startRuntime } = require("./runtime");

// This entry always starts the server, including when Hostinger imports it.
loadEnvFile();
let runtime;
let interrupted = false;
function stop() {
  interrupted = true;
  if (runtime) {
    void runtime.shutdown().then(() => { process.exitCode = 0; }).catch(() => { process.exitCode = 1; });
  }
}
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
void startRuntime().then(async (running) => {
  runtime = running;
  if (interrupted) { await runtime.shutdown(); return; }
  console.log("IGCSE Library is ready.");
}).catch((error) => {
  // Driver exceptions can contain database credentials. Log only our known codes.
  const messages = {
    STORAGE_CONFIGURATION: "Check DATABASE_DRIVER, APP_DATA_DIR, the MySQL settings and initial ADMIN_EMAIL/ADMIN_PASSWORD.",
    STORAGE_IN_USE: "Private storage is already in use. See STORAGE_BACKUPS.md before clearing the lock.",
    STORAGE_INVALID: "The database needs attention. Restore a verified backup; it was not reset.",
    EADDRINUSE: "The assigned port is already in use.",
  };
  console.error(`IGCSE Library could not start. ${messages[error.code] || "Check the database connection and private storage permissions."}`);
  process.exitCode = 1;
});
