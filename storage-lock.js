const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

// One running app (or offline recovery command) owns a private upload tree.
// Never guess that an existing lock is stale: recovery requires an operator.
async function claimProcessLock(dataDirectory) {
  const filename = path.join(dataDirectory, ".app.lock");
  const owner = crypto.randomUUID();
  let handle;
  try {
    handle = await fs.open(filename, "wx", 0o600);
    await handle.writeFile(JSON.stringify({ owner, pid: process.pid, createdAt: new Date().toISOString() }));
    await handle.sync();
  } catch (error) {
    if (handle) {
      await handle.close();
      await fs.unlink(filename).catch(() => {});
    }
    if (error.code === "EEXIST") {
      throw Object.assign(new Error("Private storage is already in use. Stop the app before running an offline backup or restore. After an unclean shutdown, confirm the old process has stopped before removing .app.lock."), { code: "STORAGE_IN_USE" });
    }
    throw Object.assign(new Error("The private storage lock could not be created."), { code: "STORAGE_LOCK" });
  }
  await handle.close();
  let released = false;
  return async () => {
    if (released) return;
    const current = await fs.lstat(filename);
    if (!current.isFile() || current.isSymbolicLink()) throw new Error("The private storage lock changed.");
    const record = JSON.parse(await fs.readFile(filename, "utf8"));
    if (record.owner !== owner) throw new Error("The private storage lock belongs to another process.");
    await fs.unlink(filename);
    released = true;
  };
}

module.exports = { claimProcessLock };
