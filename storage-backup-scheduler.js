const fs = require("node:fs/promises");
const { constants } = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { createBackup: defaultCreateBackup } = require("./storage-backups");

const BACKUP_NAME = /^backup-\d{8}T\d{9}Z-[a-f0-9]{12}$/;
const RETRY_MS = 5 * 60 * 1000;
const STATE_LIMIT = 64 * 1024;
const FAILURE_MESSAGE = "Automatic backup could not finish; it will retry.";
const STATE_MESSAGE = "Backup completed, but its schedule record could not be saved.";

function createBackupScheduler(options) {
  const intervalHours = options.intervalHours ?? 24;
  const keepDaily = options.keepDaily ?? 7;
  if (!Number.isInteger(intervalHours) || intervalHours < 1 || intervalHours > 168 ||
      !Number.isInteger(keepDaily) || keepDaily < 1 || keepDaily > 365) {
    throw new Error("Choose a backup interval of 1–168 hours and retention of 1–365 sets.");
  }
  if (typeof options.withExclusive !== "function") {
    throw new Error("Automatic backups require the application's exclusive storage lock.");
  }
  const backupDirectory = path.resolve(options.backupDirectory);
  const statePath = path.join(backupDirectory, ".schedule.json");
  const create = options.createBackup || defaultCreateBackup;
  const currentTime = options.now || Date.now;
  const setTimer = options.setTimeout || setTimeout;
  const clearTimer = options.clearTimeout || clearTimeout;
  const report = options.logger || ((message) => console.error(message));
  const intervalMs = intervalHours * 60 * 60 * 1000;
  let started = false;
  let stopping = false;
  let loaded = false;
  let timer = null;
  let pending = null;
  let startPending = null;
  let lastSuccess = null;
  let lastAttempt = null;
  let lastError = null;
  let nextRun = null;
  let stateWarning = false;

  function now() {
    const value = Number(currentTime());
    if (!Number.isFinite(value) || value < 0 || !Number.isFinite(new Date(value).getTime())) {
      throw new Error("The backup clock is invalid.");
    }
    return value;
  }

  function safeReport(message) {
    // Never pass SQL exceptions, file contents, snapshots or provider payloads
    // to the application logger.
    try { report(message); } catch {}
  }

  async function privateDirectory() {
    await fs.mkdir(backupDirectory, { recursive: true, mode: 0o700 });
    const stat = await fs.lstat(backupDirectory);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("The private backup directory is unavailable.");
    await fs.chmod(backupDirectory, 0o700);
  }

  async function readRecord(filename, limit = STATE_LIMIT) {
    const previous = await fs.lstat(filename);
    if (!previous.isFile() || previous.isSymbolicLink() || previous.nlink !== 1 || previous.size > limit) return null;
    const handle = await fs.open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try {
      const stat = await handle.stat();
      if (stat.ino !== previous.ino || stat.dev !== previous.dev) return null;
      const bytes = await handle.readFile();
      if (bytes.length > limit) return null;
      return JSON.parse(bytes.toString("utf8"));
    } finally {
      await handle.close();
    }
  }

  function validTime(value, at) {
    const timestamp = typeof value === "string" ? Date.parse(value) : NaN;
    return Number.isFinite(timestamp) && timestamp >= 0 && timestamp <= at ? timestamp : null;
  }

  async function completedManifest(id, at) {
    if (!BACKUP_NAME.test(id || "")) return null;
    const directory = path.join(backupDirectory, id);
    const stat = await fs.lstat(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink()) return null;
    const manifest = await readRecord(path.join(directory, "manifest.json"), 16 * 1024 * 1024);
    const timestamp = validTime(manifest?.createdAt, at);
    if (manifest?.version !== 1 || manifest.id !== id || timestamp === null ||
        !Array.isArray(manifest.files) || !manifest.files.some((file) => file.path === "database.json")) return null;
    const snapshot = await fs.lstat(path.join(directory, "database.json"));
    const uploads = await fs.lstat(path.join(directory, "uploads"));
    if (!snapshot.isFile() || snapshot.isSymbolicLink() || snapshot.nlink !== 1 ||
        !uploads.isDirectory() || uploads.isSymbolicLink()) return null;
    return timestamp;
  }

  async function loadLastSuccess() {
    await privateDirectory();
    const at = now();
    let latest = null;
    // The schedule record is only a hint: its completed backup must still exist.
    // A malformed/future record cannot suppress backups indefinitely.
    try {
      const record = await readRecord(statePath);
      const timestamp = validTime(record?.lastSuccessAt, at);
      if (record?.version === 1 && timestamp !== null &&
          await completedManifest(record.backupId, at) !== null) latest = timestamp;
    } catch {}
    for (const entry of await fs.readdir(backupDirectory, { withFileTypes: true })) {
      if (!entry.isDirectory() || !BACKUP_NAME.test(entry.name)) continue;
      try {
        const timestamp = await completedManifest(entry.name, at);
        if (timestamp !== null && (latest === null || timestamp > latest)) latest = timestamp;
      } catch {}
    }
    lastSuccess = latest;
    loaded = true;
  }

  async function saveSuccess(result, at) {
    if (!BACKUP_NAME.test(result?.id || "")) throw new Error("The completed backup has no valid identifier.");
    const temporary = `${statePath}.${crypto.randomBytes(8).toString("hex")}.tmp`;
    let handle;
    try {
      handle = await fs.open(temporary, "wx", 0o600);
      await handle.writeFile(`${JSON.stringify({
        version: 1, backupId: result.id, lastSuccessAt: new Date(at).toISOString(),
      })}\n`);
      await handle.sync();
      await handle.close();
      handle = null;
      await fs.rename(temporary, statePath);
    } finally {
      await handle?.close();
      await fs.rm(temporary, { force: true });
    }
  }

  function clearScheduled() {
    if (timer !== null) clearTimer(timer);
    timer = null;
    nextRun = null;
  }

  function schedule(delay) {
    clearScheduled();
    if (!started || stopping) return;
    const bounded = Math.max(0, Math.min(delay, 2147483647));
    nextRun = now() + bounded;
    timer = setTimer(() => {
      timer = null;
      nextRun = null;
      return tick();
    }, bounded);
    timer?.unref?.();
  }

  function run() {
    if (pending) return pending;
    if (stopping) return Promise.reject(new Error("The backup scheduler is stopping."));
    clearScheduled();
    pending = (async () => {
      try {
        lastAttempt = now();
        await privateDirectory();
        const result = await create({
          store: options.store,
          uploadsDirectory: options.uploadsDirectory,
          backupDirectory,
          withExclusive: options.withExclusive,
          keepDaily,
          now,
        });
        const finished = now();
        stateWarning = false;
        try { await saveSuccess(result, finished); }
        catch { stateWarning = true; safeReport(STATE_MESSAGE); }
        // A success is recorded only after createBackup has verified and
        // atomically published a complete database+uploads recovery set.
        lastSuccess = finished;
        loaded = true;
        lastError = null;
        return result;
      } catch {
        lastError = FAILURE_MESSAGE;
        safeReport(FAILURE_MESSAGE);
        throw new Error(FAILURE_MESSAGE);
      } finally {
        pending = null;
        if (started && !stopping) schedule(lastError ? RETRY_MS : intervalMs);
      }
    })();
    return pending;
  }

  async function tick() {
    if (!started || stopping) return;
    try {
      if (!loaded) await loadLastSuccess();
      const remaining = lastSuccess === null ? 0 : lastSuccess + intervalMs - now();
      if (remaining <= 0) await run();
      else schedule(remaining);
    } catch {
      // run() already emits a generic message. Loading failures use the same
      // retry policy without exposing local paths or provider errors.
      if (!lastError) {
        lastError = FAILURE_MESSAGE;
        safeReport(FAILURE_MESSAGE);
      }
      schedule(RETRY_MS);
    }
  }

  function start() {
    if (startPending) return startPending;
    if (started) return Promise.resolve(status());
    stopping = false;
    loaded = false;
    started = true;
    startPending = tick().then(status).finally(() => { startPending = null; });
    return startPending;
  }

  async function stop() {
    stopping = true;
    started = false;
    clearScheduled();
    if (pending) await pending.catch(() => {});
    if (startPending) await startPending.catch(() => {});
    clearScheduled();
  }

  function status() {
    return {
      started, running: pending !== null,
      lastSuccessAt: lastSuccess === null ? null : new Date(lastSuccess).toISOString(),
      lastAttemptAt: lastAttempt === null ? null : new Date(lastAttempt).toISOString(),
      nextRunAt: nextRun === null ? null : new Date(nextRun).toISOString(),
      lastError, stateWarning,
    };
  }

  return { start, stop, run, status };
}

module.exports = { createBackupScheduler };
