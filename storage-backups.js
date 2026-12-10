const fs = require("node:fs/promises");
const { constants } = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const FORMAT_VERSION = 1;
const BACKUP_NAME = /^backup-\d{8}T\d{9}Z-[a-f0-9]{12}$/;
const HASH = /^[a-f0-9]{64}$/;
const MANIFEST_LIMIT = 16 * 1024 * 1024;
const SNAPSHOT_LIMIT = 256 * 1024 * 1024;
const MAX_FILES = 100000;

function fail(message) {
  return Object.assign(new Error(message), { code: "BACKUP_INVALID" });
}

function overlaps(left, right) {
  const relative = path.relative(left, right);
  return !relative || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative));
}

function requireSeparate(left, right) {
  if (overlaps(left, right) || overlaps(right, left)) {
    throw fail("The upload and backup locations must be separate private directories.");
  }
}

async function privateDirectory(directory, { create = true } = {}) {
  const resolved = path.resolve(directory);
  if (path.dirname(resolved) === resolved) throw fail("Choose a dedicated private directory.");
  if (create) await fs.mkdir(resolved, { recursive: true, mode: 0o700 });
  const stat = await fs.lstat(resolved);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw fail("A private directory cannot be a link.");
  await fs.chmod(resolved, 0o700);
  return fs.realpath(resolved);
}

function safeRelative(value) {
  if (typeof value !== "string" || !value || value.length > 4096 ||
      value.includes("\\") || value.includes("\0") || path.posix.isAbsolute(value) ||
      value.split("/").some((part) => !part || part === "." || part === ".." || /^\.env(?:\.|$)/i.test(part))) {
    throw fail("A backup contains an unsafe file path.");
  }
  return value;
}

async function regularFile(file) {
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) {
    throw fail("Backups accept regular files only, without links.");
  }
  return stat;
}

async function readLimited(file, limit) {
  const stat = await regularFile(file);
  if (stat.size > limit) throw fail("A backup metadata file is too large.");
  const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    const current = await handle.stat();
    if (current.ino !== stat.ino || current.dev !== stat.dev) throw fail("A backup file changed while it was being read.");
    const value = await handle.readFile();
    if (value.length > limit) throw fail("A backup metadata file is too large.");
    return value;
  } finally {
    await handle.close();
  }
}

async function writePrivate(file, bytes) {
  const handle = await fs.open(file, "wx", 0o600);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function fileHash(file) {
  const previous = await regularFile(file);
  const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  const hash = crypto.createHash("sha256");
  let size = 0;
  try {
    const initial = await handle.stat();
    if (initial.ino !== previous.ino || initial.dev !== previous.dev) throw fail("A backup file changed while being read.");
    const buffer = Buffer.alloc(256 * 1024);
    for (;;) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
      if (!bytesRead) break;
      hash.update(buffer.subarray(0, bytesRead));
      size += bytesRead;
    }
    const current = await handle.stat();
    if (current.size !== initial.size || current.mtimeMs !== initial.mtimeMs || size !== current.size) {
      throw fail("A backup file changed while being read.");
    }
    return { size, sha256: hash.digest("hex") };
  } finally {
    await handle.close();
  }
}

async function copyPrivate(source, destination) {
  const previous = await regularFile(source);
  const input = await fs.open(source, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  let output;
  const hash = crypto.createHash("sha256");
  let size = 0;
  try {
    const initial = await input.stat();
    if (initial.ino !== previous.ino || initial.dev !== previous.dev) throw fail("An upload changed while being backed up.");
    await fs.mkdir(path.dirname(destination), { recursive: true, mode: 0o700 });
    output = await fs.open(destination, "wx", 0o600);
    const buffer = Buffer.alloc(256 * 1024);
    for (;;) {
      const { bytesRead } = await input.read(buffer, 0, buffer.length, null);
      if (!bytesRead) break;
      hash.update(buffer.subarray(0, bytesRead));
      let written = 0;
      while (written < bytesRead) {
        const result = await output.write(buffer, written, bytesRead - written);
        if (!result.bytesWritten) throw fail("A backup file could not be written.");
        written += result.bytesWritten;
      }
      size += bytesRead;
    }
    const current = await input.stat();
    if (current.size !== initial.size || current.mtimeMs !== initial.mtimeMs || size !== current.size) {
      throw fail("An upload changed while being backed up.");
    }
    await output.sync();
    return { size, sha256: hash.digest("hex") };
  } finally {
    await input.close();
    await output?.close();
  }
}

async function walkFiles(directory, relative = "", result = []) {
  const entries = await fs.readdir(path.join(directory, relative), { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.name === ".DS_Store" || entry.name === ".gitkeep") continue;
    const child = relative ? `${relative}/${entry.name}` : entry.name;
    safeRelative(child);
    const absolute = path.join(directory, child);
    const stat = await fs.lstat(absolute);
    if (stat.isSymbolicLink()) throw fail("Backups cannot contain linked files or directories.");
    if (stat.isDirectory()) await walkFiles(directory, child, result);
    else if (stat.isFile() && stat.nlink === 1) {
      result.push(child);
      if (result.length > MAX_FILES) throw fail("The backup contains too many files.");
    } else throw fail("Backups accept regular files only, without links.");
  }
  return result;
}

function snapshotForRecovery(snapshot) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot) || !Array.isArray(snapshot.users)) {
    throw fail("The database snapshot is invalid.");
  }
  const safe = structuredClone(snapshot);
  // Restoring a point-in-time backup must not reactivate a previously used login
  // session, verification link, or password-reset link.
  safe.sessions = [];
  for (const user of safe.users) {
    if (user.emailVerification && typeof user.emailVerification === "object") {
      delete user.emailVerification.tokenHash;
      delete user.emailVerification.expiresAt;
    }
    delete user.passwordReset;
  }
  for (const key of ["passwordResetTokens", "emailVerificationTokens"]) {
    if (Object.hasOwn(safe, key)) safe[key] = [];
  }
  if (Array.isArray(safe.mailOutbox)) {
    safe.mailOutbox = safe.mailOutbox.filter((job) =>
      !["email-verification", "password-reset"].includes(job.kind));
  }
  return safe;
}

async function exportSnapshot(store) {
  return typeof store.exportSnapshot === "function" ? store.exportSnapshot() : store.read();
}

async function replaceSnapshot(store, snapshot) {
  if (typeof store.replaceSnapshot === "function") return store.replaceSnapshot(snapshot);
  return store.update((current) => {
    for (const key of Object.keys(current)) delete current[key];
    Object.assign(current, structuredClone(snapshot));
  });
}

async function exclusive(options, operation) {
  if (typeof options.withExclusive === "function") return options.withExclusive(operation);
  if (options.offline === true) return operation();
  throw fail("Stop the application or provide its exclusive storage lock before making a backup.");
}

async function verifyBackup({ backupPath }) {
  const directory = await privateDirectory(backupPath, { create: false });
  const manifestBytes = await readLimited(path.join(directory, "manifest.json"), MANIFEST_LIMIT);
  let manifest;
  try { manifest = JSON.parse(manifestBytes.toString("utf8")); }
  catch { throw fail("The backup manifest is invalid."); }
  if (manifest?.version !== FORMAT_VERSION || !BACKUP_NAME.test(manifest.id || "") ||
      !Number.isFinite(Date.parse(manifest.createdAt)) || !Array.isArray(manifest.files) ||
      !manifest.files.length || manifest.files.length > MAX_FILES + 1) {
    throw fail("The backup manifest is invalid.");
  }
  const seen = new Set();
  for (const entry of manifest.files) {
    const relative = safeRelative(entry?.path);
    if (relative !== "database.json" && !relative.startsWith("uploads/")) throw fail("The backup contains an unexpected file.");
    if (seen.has(relative) || !Number.isSafeInteger(entry.size) || entry.size < 0 || !HASH.test(entry.sha256 || "")) {
      throw fail("The backup manifest is invalid.");
    }
    seen.add(relative);
  }
  if (!seen.has("database.json")) throw fail("The backup database is missing.");
  const actual = await walkFiles(directory);
  if (actual.length !== seen.size + 1 || !actual.includes("manifest.json") ||
      actual.some((relative) => relative !== "manifest.json" && !seen.has(relative))) {
    throw fail("The backup files do not match its manifest.");
  }
  for (const entry of manifest.files) {
    const actualHash = await fileHash(path.join(directory, entry.path));
    if (entry.size !== actualHash.size || entry.sha256 !== actualHash.sha256) {
      throw fail("A backup file failed its integrity check.");
    }
  }
  let snapshot;
  try {
    snapshot = JSON.parse((await readLimited(path.join(directory, "database.json"), SNAPSHOT_LIMIT)).toString("utf8"));
  } catch (error) {
    if (error.code === "BACKUP_INVALID") throw error;
    throw fail("The backup database is invalid.");
  }
  snapshot = snapshotForRecovery(snapshot);
  return { backupPath: directory, manifest, snapshot };
}

async function pruneBackups(directory, keep) {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  const completed = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !BACKUP_NAME.test(entry.name)) continue;
    try {
      const manifest = JSON.parse((await readLimited(path.join(directory, entry.name, "manifest.json"), MANIFEST_LIMIT)).toString("utf8"));
      if (manifest.version === FORMAT_VERSION && manifest.id === entry.name &&
          Number.isFinite(Date.parse(manifest.createdAt))) completed.push({ name: entry.name, createdAt: manifest.createdAt });
    } catch { /* Never delete directories we cannot identify as our backups. */ }
  }
  completed.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.name.localeCompare(a.name));
  for (const entry of completed.slice(keep)) await fs.rm(path.join(directory, entry.name), { recursive: true });
}

async function createBackup(options) {
  const { store } = options;
  const keep = options.keepDaily ?? 7;
  if (!Number.isInteger(keep) || keep < 1 || keep > 365) throw fail("Keep between 1 and 365 backup sets.");
  return exclusive(options, async () => {
    const uploads = await privateDirectory(options.uploadsDirectory);
    const destination = await privateDirectory(options.backupDirectory);
    requireSeparate(uploads, destination);
    const timestamp = new Date(typeof options.now === "function" ? options.now() : options.now ?? Date.now());
    if (!Number.isFinite(timestamp.getTime())) throw fail("The backup date is invalid.");
    const id = `backup-${timestamp.toISOString().replace(/[-:.]/g, "")}-${crypto.randomBytes(6).toString("hex")}`;
    const staging = await fs.mkdtemp(path.join(destination, ".pending-"));
    await fs.chmod(staging, 0o700);
    let complete = false;
    try {
      await fs.mkdir(path.join(staging, "uploads"), { mode: 0o700 });
      const snapshot = snapshotForRecovery(await exportSnapshot(store));
      const bytes = Buffer.from(`${JSON.stringify(snapshot)}\n`);
      if (bytes.length > SNAPSHOT_LIMIT) throw fail("The database snapshot is too large.");
      await writePrivate(path.join(staging, "database.json"), bytes);
      const files = [{
        path: "database.json", size: bytes.length,
        sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
      }];
      for (const relative of await walkFiles(uploads)) {
        const copied = await copyPrivate(path.join(uploads, relative), path.join(staging, "uploads", relative));
        files.push({ path: `uploads/${relative}`, ...copied });
      }
      const manifest = { version: FORMAT_VERSION, id, createdAt: timestamp.toISOString(), files };
      await writePrivate(path.join(staging, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
      await verifyBackup({ backupPath: staging });
      const backupPath = path.join(destination, id);
      await fs.rename(staging, backupPath);
      complete = true;
      let retentionWarning = false;
      try { await pruneBackups(destination, keep); }
      catch { retentionWarning = true; }
      return { id, backupPath, createdAt: manifest.createdAt, fileCount: files.length - 1, retentionWarning };
    } finally {
      if (!complete) await fs.rm(staging, { recursive: true, force: true });
    }
  });
}

async function restoreBackup(options) {
  if (options.offline !== true) throw fail("Stop the application before restoring a backup.");
  return exclusive(options, async () => {
    const verified = await verifyBackup({ backupPath: options.backupPath });
    const uploads = await privateDirectory(options.uploadsDirectory);
    requireSeparate(uploads, verified.backupPath);
    const parent = path.dirname(uploads);
    const staging = await fs.mkdtemp(path.join(parent, ".restore-pending-"));
    await fs.chmod(staging, 0o700);
    const rollback = `${uploads}.restore-previous-${crypto.randomBytes(6).toString("hex")}`;
    const previousSnapshot = structuredClone(await exportSnapshot(options.store));
    let previousMoved = false;
    let replacementMoved = false;
    let databaseAttempted = false;
    try {
      for (const entry of verified.manifest.files.filter((file) => file.path.startsWith("uploads/"))) {
        const source = path.join(verified.backupPath, entry.path);
        const copied = await copyPrivate(source, path.join(staging, entry.path.slice("uploads/".length)));
        if (copied.size !== entry.size || copied.sha256 !== entry.sha256) throw fail("A backup file changed during restore.");
      }
      await fs.rename(uploads, rollback);
      previousMoved = true;
      await fs.rename(staging, uploads);
      replacementMoved = true;
      databaseAttempted = true;
      await replaceSnapshot(options.store, verified.snapshot);
    } catch (error) {
      const rollbackErrors = [];
      if (databaseAttempted) {
        try { await replaceSnapshot(options.store, previousSnapshot); }
        catch (rollbackError) { rollbackErrors.push(rollbackError); }
      }
      if (replacementMoved) {
        try { await fs.rm(uploads, { recursive: true, force: true }); }
        catch (rollbackError) { rollbackErrors.push(rollbackError); }
      }
      if (previousMoved) {
        try { await fs.rename(rollback, uploads); }
        catch (rollbackError) { rollbackErrors.push(rollbackError); }
      }
      if (rollbackErrors.length) throw new AggregateError([error, ...rollbackErrors], "Restore failed and needs administrator recovery; keep the application stopped.");
      throw error;
    } finally {
      await fs.rm(staging, { recursive: true, force: true });
    }
    let cleanupWarning = false;
    try { await fs.rm(rollback, { recursive: true, force: true }); }
    catch { cleanupWarning = true; }
    return { id: verified.manifest.id, fileCount: verified.manifest.files.length - 1, cleanupWarning };
  });
}

module.exports = { createBackup, verifyBackup, restoreBackup, snapshotForRecovery };
