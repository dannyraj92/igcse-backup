const fs = require("node:fs");
const path = require("node:path");
const { createMysqlStore } = require("./mysql-store");

function configurationError(message) {
  return Object.assign(new Error(message), { code: "STORAGE_CONFIGURATION" });
}

function isInside(parent, candidate) {
  const relative = path.relative(parent, candidate);
  return relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative));
}

function disjoint(first, second) {
  return !isInside(first, second) && !isInside(second, first);
}

function absoluteDirectory(value, label) {
  if (typeof value !== "string" || !value.trim() || !path.isAbsolute(value.trim())) {
    throw configurationError(`Set ${label} to an absolute private directory.`);
  }
  const directory = path.resolve(value.trim());
  if (directory === path.parse(directory).root) {
    throw configurationError(`${label} must name a dedicated private directory.`);
  }
  if (directory.split(path.sep).some((part) => ["public_html", "hbuilds"].includes(part.toLowerCase()))) {
    throw configurationError(`${label} must be outside public_html and hbuilds.`);
  }
  return directory;
}

function verifyParents(directory, { file = false } = {}) {
  const parsed = path.parse(directory);
  let current = parsed.root;
  const parts = directory.slice(parsed.root.length).split(path.sep).filter(Boolean);
  for (let index = 0; index < parts.length; index++) {
    current = path.join(current, parts[index]);
    let stat;
    try { stat = fs.lstatSync(current); }
    catch (error) {
      if (error.code === "ENOENT") return;
      throw configurationError("The private storage path could not be inspected.");
    }
    if (stat.isSymbolicLink()) throw configurationError("Private storage paths must not contain symbolic links.");
    const lastFile = file && index === parts.length - 1;
    if (lastFile ? !stat.isFile() : !stat.isDirectory()) {
      throw configurationError("A private storage path has the wrong file type.");
    }
  }
}

function booleanSetting(env, key, fallback) {
  if (env[key] === undefined || env[key] === "") return fallback;
  if (typeof env[key] !== "string" || !["true", "false"].includes(env[key].trim().toLowerCase())) {
    throw configurationError(`${key} must be true or false.`);
  }
  return env[key].trim().toLowerCase() === "true";
}

function integerSetting(env, key, fallback, minimum, maximum) {
  const text = env[key] === undefined || env[key] === "" ? String(fallback) : env[key];
  if (typeof text !== "string" || !/^\d+$/.test(text)) {
    throw configurationError(`${key} must be a whole number.`);
  }
  const value = Number(text);
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw configurationError(`${key} is outside its allowed range.`);
  }
  return value;
}

function requiredSetting(env, key, { trim = true } = {}) {
  if (typeof env[key] !== "string" || !(trim ? env[key].trim() : env[key])) {
    throw configurationError(`Set ${key} in the private environment settings.`);
  }
  return trim ? env[key].trim() : env[key];
}

function readConfig(env = process.env, root = __dirname) {
  if (env.DATABASE_DRIVER !== "mysql") {
    throw configurationError("Set DATABASE_DRIVER=mysql to use production storage.");
  }
  const sourceDirectory = path.resolve(root);
  const dataDirectory = absoluteDirectory(env.APP_DATA_DIR || env.HOSTINGER_PRIVATE_DIRECTORY, "APP_DATA_DIR");
  if (env.APP_DATA_DIR && env.HOSTINGER_PRIVATE_DIRECTORY &&
      path.resolve(env.APP_DATA_DIR) !== path.resolve(env.HOSTINGER_PRIVATE_DIRECTORY)) {
    throw configurationError("APP_DATA_DIR and HOSTINGER_PRIVATE_DIRECTORY must name the same directory.");
  }
  if (!disjoint(sourceDirectory, dataDirectory)) {
    throw configurationError("APP_DATA_DIR must be outside the application source directory.");
  }
  const uploadsDirectory = path.join(dataDirectory, "uploads");
  const storagePath = path.join(uploadsDirectory, "materials");
  const applicationStoragePath = path.join(uploadsDirectory, "tutor-applications");
  const profilePhotoStoragePath = path.join(uploadsDirectory, "profile-photos");
  const backupDirectory = env.BACKUP_DIRECTORY
    ? absoluteDirectory(env.BACKUP_DIRECTORY, "BACKUP_DIRECTORY")
    : path.join(dataDirectory, "backups");
  if (!disjoint(backupDirectory, uploadsDirectory) || !disjoint(backupDirectory, sourceDirectory)) {
    throw configurationError("The backup directory must be separate from uploads and application source.");
  }
  for (const directory of [dataDirectory, uploadsDirectory, storagePath, applicationStoragePath, profilePhotoStoragePath, backupDirectory]) {
    verifyParents(directory);
  }

  const host = requiredSetting(env, "MYSQL_HOST");
  if (host.length > 253 || !/^[A-Za-z0-9_.:-]+$/.test(host)) {
    throw configurationError("MYSQL_HOST must contain only a database hostname or IP address.");
  }
  const database = requiredSetting(env, "MYSQL_DATABASE");
  const user = requiredSetting(env, "MYSQL_USER");
  if (!/^[A-Za-z0-9_$-]{1,64}$/.test(database) || !/^[A-Za-z0-9_$.-]{1,128}$/.test(user)) {
    throw configurationError("Use the exact database name and username supplied by the hosting provider.");
  }
  const password = requiredSetting(env, "MYSQL_PASSWORD", { trim: false });
  const port = integerSetting(env, "MYSQL_PORT", 3306, 1, 65535);
  const sslEnabled = booleanSetting(env, "MYSQL_SSL", false);
  let caFile;
  if (env.MYSQL_SSL_CA_FILE) {
    if (!sslEnabled) throw configurationError("MYSQL_SSL must be true when a CA file is configured.");
    if (typeof env.MYSQL_SSL_CA_FILE !== "string" || !path.isAbsolute(env.MYSQL_SSL_CA_FILE)) {
      throw configurationError("MYSQL_SSL_CA_FILE must be an absolute private file path.");
    }
    caFile = path.resolve(env.MYSQL_SSL_CA_FILE);
    if (!disjoint(sourceDirectory, path.dirname(caFile)) ||
        caFile.split(path.sep).some((part) => ["public_html", "hbuilds"].includes(part.toLowerCase()))) {
      throw configurationError("MYSQL_SSL_CA_FILE must be outside public and application source directories.");
    }
    verifyParents(caFile, { file: true });
  }
  return {
    dataDirectory, sourceDirectory, uploadsDirectory, storagePath,
    applicationStoragePath, profilePhotoStoragePath, backupDirectory,
    backupEnabled: booleanSetting(env, "BACKUP_ENABLED", true),
    backupIntervalHours: integerSetting(env, "BACKUP_INTERVAL_HOURS", 24, 1, 168),
    backupKeepDaily: integerSetting(env, "BACKUP_KEEP_DAILY", 7, 1, 365),
    mysql: {
      host, port, database, user, password,
      ...(sslEnabled ? { ssl: { rejectUnauthorized: true, minVersion: "TLSv1.2" } } : {}),
      ...(caFile ? { caFile } : {}),
    },
  };
}

function readStorageSettings({ env = process.env, root = __dirname } = {}) {
  return readConfig(env, root);
}

function createPrivateDirectory(directory) {
  verifyParents(directory);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  verifyParents(directory);
  fs.chmodSync(directory, 0o700);
}

function certificate(caFile) {
  verifyParents(caFile, { file: true });
  let descriptor;
  try {
    descriptor = fs.openSync(caFile, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    const stat = fs.fstatSync(descriptor);
    if (!stat.isFile() || stat.size > 1024 * 1024 || (stat.mode & 0o077) !== 0) {
      throw configurationError("The MySQL CA file must be a private regular file no larger than 1 MB.");
    }
    return fs.readFileSync(descriptor);
  } catch (error) {
    if (error.code === "STORAGE_CONFIGURATION") throw error;
    throw configurationError("The MySQL CA file could not be read.");
  } finally {
    if (descriptor !== undefined) fs.closeSync(descriptor);
  }
}

async function openProductionStorage(options = {}) {
  const settings = readConfig(options.env || process.env, options.root || __dirname);
  for (const directory of [
    settings.dataDirectory, settings.uploadsDirectory, settings.storagePath,
    settings.applicationStoragePath, settings.profilePhotoStoragePath, settings.backupDirectory,
  ]) createPrivateDirectory(directory);

  const { caFile, ...mysql } = settings.mysql;
  if (caFile) mysql.ssl = { ...mysql.ssl, ca: certificate(caFile) };
  let pool = options.pool;
  if (!pool) {
    // Loaded only for the explicitly selected MySQL storage mode.
    const driver = require("mysql2/promise");
    pool = driver.createPool({
      ...mysql, charset: "utf8mb4", waitForConnections: true, connectionLimit: 5,
      queueLimit: 100, connectTimeout: 10000, supportBigNumbers: true, bigNumberStrings: true,
      multipleStatements: false,
    });
  }
  const store = await createMysqlStore({
    pool, databaseFactory: options.databaseFactory, normalise: options.normalise,
    storagePath: settings.storagePath, existingOnly: options.existingOnly === true,
    ...(options.closePool === undefined ? {} : { closePool: options.closePool }),
  });
  return {
    store, settings, dataDirectory: settings.dataDirectory,
    uploadsDirectory: settings.uploadsDirectory, backupDirectory: settings.backupDirectory,
    applicationStoragePath: settings.applicationStoragePath,
    profilePhotoStoragePath: settings.profilePhotoStoragePath,
    close: () => store.close(),
  };
}

module.exports = { readConfig, readStorageSettings, openProductionStorage };
