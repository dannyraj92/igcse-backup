const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createStorageGate } = require("../storage-gate");
const { claimProcessLock } = require("../storage-lock");

test("backup waits for in-flight uploads and blocks new mutations until it finishes", async () => {
  const gate = createStorageGate(), events = [];
  let finishUpload, finishBackup;
  const upload = gate.withShared(async () => {
    events.push("upload-start");
    await new Promise((resolve) => { finishUpload = resolve; });
    events.push("upload-end");
  });
  await Promise.resolve();
  const backup = gate.withExclusive(async () => {
    events.push("backup-start");
    await new Promise((resolve) => { finishBackup = resolve; });
    events.push("backup-end");
  });
  const signup = gate.withShared(() => events.push("signup"));
  await Promise.resolve();
  assert.deepEqual(events, ["upload-start"]);
  finishUpload();
  await upload;
  // Allow the completed reader's release and the exclusive task to start.
  await new Promise(setImmediate);
  assert.deepEqual(events, ["upload-start", "upload-end", "backup-start"]);
  finishBackup();
  await Promise.all([backup, signup]);
  assert.deepEqual(events, ["upload-start", "upload-end", "backup-start", "backup-end", "signup"]);
});

test("failed requests and failed backups release the storage gate", async () => {
  const gate = createStorageGate();
  await assert.rejects(gate.withShared(() => { throw new Error("request"); }), /request/);
  await assert.rejects(gate.withExclusive(() => { throw new Error("backup"); }), /backup/);
  assert.equal(await gate.withShared(() => 42), 42);
});

test("app and offline tools cannot own the same private directory together", async (context) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "igcse-lock-"));
  context.after(() => fs.rm(folder, { recursive: true, force: true }));
  const release = await claimProcessLock(folder);
  await assert.rejects(claimProcessLock(folder), { code: "STORAGE_IN_USE" });
  await release();
  await release();
  await (await claimProcessLock(folder))();
});
