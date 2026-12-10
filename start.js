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
  // Driver exceptions can contain credentials. Only exact application-authored
  // configuration messages select these fixed diagnostics; never log the error.
  const configurationMessages = new Map([
    ["Use DATABASE_DRIVER=mysql for production.", "Set DATABASE_DRIVER=mysql for production."],
    ["Set DATABASE_DRIVER=mysql to use production storage.", "Set DATABASE_DRIVER=mysql for production."],
    ["APP_DATA_DIR and HOSTINGER_PRIVATE_DIRECTORY must name the same directory.", "Check APP_DATA_DIR and HOSTINGER_PRIVATE_DIRECTORY: both must name the same private directory."],
    ["APP_DATA_DIR must be outside the application source directory.", "Set APP_DATA_DIR outside the application source directory."],
    ["The backup directory must be separate from uploads and application source.", "Set BACKUP_DIRECTORY outside the uploads and application source directories."],
    ["The private storage path could not be inspected.", "Check access to private storage paths: the application could not inspect a configured path."],
    ["Private storage paths must not contain symbolic links.", "Check private storage paths: symbolic links are not allowed."],
    ["A private storage path has the wrong file type.", "Check private storage paths: a configured directory or file has the wrong file type."],
    ["MYSQL_HOST must contain only a database hostname or IP address.", "Set MYSQL_HOST to a database hostname or IP address."],
    ["Use the exact database name and username supplied by the hosting provider.", "Check MYSQL_DATABASE and MYSQL_USER: use the exact names supplied by the hosting provider."],
    ["MYSQL_SSL must be true when a CA file is configured.", "Set MYSQL_SSL=true when MYSQL_SSL_CA_FILE is configured."],
    ["MYSQL_SSL_CA_FILE must be an absolute private file path.", "Set MYSQL_SSL_CA_FILE to an absolute private certificate file path."],
    ["MYSQL_SSL_CA_FILE must be outside public and application source directories.", "Set MYSQL_SSL_CA_FILE outside public and application source directories."],
    ["The MySQL CA file must be a private regular file no larger than 1 MB.", "Check MYSQL_SSL_CA_FILE: use a private regular file no larger than 1 MB."],
    ["The MySQL CA file could not be read.", "Check MYSQL_SSL_CA_FILE: the certificate file could not be read."],
    ["Set a valid ADMIN_EMAIL in your private settings.", "Set ADMIN_EMAIL to a valid email address."],
    ["Use an ADMIN_PASSWORD between 15 and 128 characters.", "Set ADMIN_PASSWORD to a password between 15 and 128 characters."],
    ["A MySQL connection pool is required.", "The application is missing a valid MySQL connection pool."],
    ["A new database requires an administrator setup.", "The application is missing the administrator setup function for a new database."],
  ]);
  for (const key of ["APP_DATA_DIR", "BACKUP_DIRECTORY"]) {
    configurationMessages.set(`Set ${key} to an absolute private directory.`, `Set ${key} to an absolute private directory.`);
    configurationMessages.set(`${key} must name a dedicated private directory.`, `Set ${key} to a dedicated private directory.`);
    configurationMessages.set(`${key} must be outside public_html and hbuilds.`, `Set ${key} outside public_html and hbuilds.`);
  }
  for (const key of ["MYSQL_HOST", "MYSQL_DATABASE", "MYSQL_USER", "MYSQL_PASSWORD"]) {
    configurationMessages.set(`Set ${key} in the private environment settings.`, `Set ${key} in the private environment settings.`);
  }
  for (const key of ["ADMIN_EMAIL", "ADMIN_PASSWORD"]) {
    configurationMessages.set(
      `Set ${key} in your private .env before creating the administrator account.`,
      `Set ${key} in the private environment settings before creating the administrator account.`,
    );
  }
  for (const key of ["MYSQL_SSL", "BACKUP_ENABLED"]) {
    configurationMessages.set(`${key} must be true or false.`, `Set ${key} to true or false.`);
  }
  for (const [key, minimum, maximum] of [
    ["MYSQL_PORT", 1, 65535], ["BACKUP_INTERVAL_HOURS", 1, 168], ["BACKUP_KEEP_DAILY", 1, 365],
  ]) {
    const message = `Set ${key} to a whole number between ${minimum} and ${maximum}.`;
    configurationMessages.set(`${key} must be a whole number.`, message);
    configurationMessages.set(`${key} is outside its allowed range.`, message);
  }
  const messages = {
    STORAGE_CONFIGURATION: "Check DATABASE_DRIVER, APP_DATA_DIR, the MySQL settings and initial ADMIN_EMAIL/ADMIN_PASSWORD.",
    STORAGE_IN_USE: "Private storage is already in use. See STORAGE_BACKUPS.md before clearing the lock.",
    STORAGE_INVALID: "The database needs attention. Restore a verified backup; it was not reset.",
    EADDRINUSE: "The assigned port is already in use.",
  };
  const configurationMessage = error.code === "STORAGE_CONFIGURATION" ? configurationMessages.get(error.message) : undefined;
  console.error(`IGCSE Library could not start. ${configurationMessage || messages[error.code] || "Check the database connection and private storage permissions."}`);
  process.exitCode = 1;
});
