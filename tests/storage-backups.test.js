const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { createBackup, verifyBackup, restoreBackup } = require("../storage-backups");

async function fixture(context) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "igcse-backups-"));
  context.after(() => fs.rm(directory, { recursive: true, force: true }));
  const uploadsDirectory = path.join(directory, "uploads");
  const backupDirectory = path.join(directory, "backups");
  await fs.mkdir(path.join(uploadsDirectory, "materials"), { recursive: true });
  await fs.mkdir(path.join(uploadsDirectory, "profile-photos"));
  await fs.mkdir(path.join(uploadsDirectory, "tutor-applications"));
  await fs.writeFile(path.join(uploadsDirectory, "materials", "lesson.pdf"), "private pdf");
  await fs.writeFile(path.join(uploadsDirectory, "profile-photos", "photo.png"), "private photo");
  await fs.writeFile(path.join(uploadsDirectory, "tutor-applications", "cv.pdf"), "private cv");
  let database = {
    users: [{
      id: "parent-one", email: "parent@example.test", hash: "stored-password-hash",
      emailVerification: { tokenHash: "old-verification-token", expiresAt: "2027-01-01", requests: 1 },
      passwordReset: { tokenHash: "old-reset-token" },
    }],
    sessions: [{ tokenHash: "old-session", userId: "parent-one" }],
    invoices: [{ id: "invoice-one", userId: "parent-one", total: 1500 }],
    resources: [{ id: 1, storedFile: "lesson.pdf" }],
    mailOutbox: [
      { id: "verification", kind: "email-verification", text: "old-verification-url" },
      { id: "reset", kind: "password-reset", text: "old-reset-url" },
      { id: "reply", kind: "enquiry-reply", text: "reply message" },
    ],
  };
  const store = {
    async exportSnapshot() { return structuredClone(database); },
    async replaceSnapshot(value) { database = structuredClone(value); },
    read() { return structuredClone(database); },
  };
  return {
    directory, uploadsDirectory, backupDirectory, store, offline: true,
    now: () => Date.parse("2026-12-10T04:00:00Z"),
  };
}

test("a complete private backup restores invoices and all uploads without restoring login or email tokens", async (context) => {
  const f = await fixture(context);
  const result = await createBackup(f);
  assert.equal(result.fileCount, 3);
  assert.equal(result.retentionWarning, false);
  const checked = await verifyBackup({ backupPath: result.backupPath });
  assert.equal(checked.snapshot.invoices[0].id, "invoice-one");
  assert.equal(checked.snapshot.users[0].hash, "stored-password-hash");
  assert.deepEqual(checked.snapshot.sessions, []);
  assert.equal(checked.snapshot.users[0].emailVerification.tokenHash, undefined);
  assert.equal(checked.snapshot.users[0].passwordReset, undefined);
  assert.deepEqual(checked.snapshot.mailOutbox.map((job) => job.id), ["reply"]);
  assert.equal(f.store.read().sessions.length, 1, "Creating a backup never mutates live state.");
  assert.equal((await fs.stat(result.backupPath)).mode & 0o777, 0o700);
  assert.equal((await fs.stat(path.join(result.backupPath, "database.json"))).mode & 0o777, 0o600);
  await fs.writeFile(path.join(f.uploadsDirectory, "materials", "lesson.pdf"), "new content");
  await fs.writeFile(path.join(f.uploadsDirectory, "materials", "after.pdf"), "later content");
  await f.store.replaceSnapshot({ users: [{ id: "new-parent" }], invoices: [] });
  await restoreBackup({ ...f, backupPath: result.backupPath });
  assert.equal((await fs.readFile(path.join(f.uploadsDirectory, "materials", "lesson.pdf"))).toString(), "private pdf");
  await assert.rejects(fs.stat(path.join(f.uploadsDirectory, "materials", "after.pdf")), { code: "ENOENT" });
  assert.equal(f.store.read().invoices[0].id, "invoice-one");
  assert.deepEqual(f.store.read().sessions, []);
});

test("online backups require the application's exclusive mutation gate", async (context) => {
  const f = await fixture(context);
  await assert.rejects(createBackup({ ...f, offline: false }), /exclusive storage lock/);
  let held = false, used = false;
  const original = f.store.exportSnapshot;
  f.store.exportSnapshot = async () => { assert.equal(held, true); return original(); };
  await createBackup({
    ...f, offline: false,
    async withExclusive(operation) {
      used = true;
      held = true;
      try { return await operation(); } finally { held = false; }
    },
  });
  assert.equal(used, true);
  await assert.rejects(restoreBackup({ ...f, offline: false }), /Stop the application/);
});

test("corrupt or extra backup files are rejected before changing either database or uploads", async (context) => {
  const f = await fixture(context);
  const result = await createBackup(f);
  const before = f.store.read();
  await fs.writeFile(path.join(result.backupPath, "uploads", "materials", "lesson.pdf"), "tampered");
  await assert.rejects(restoreBackup({ ...f, backupPath: result.backupPath }), /integrity check/);
  assert.deepEqual(f.store.read(), before);
  assert.equal((await fs.readFile(path.join(f.uploadsDirectory, "materials", "lesson.pdf"))).toString(), "private pdf");
  await fs.writeFile(path.join(result.backupPath, "unexpected.txt"), "extra");
  await assert.rejects(verifyBackup({ backupPath: result.backupPath }), /do not match/);
});

test("unsafe manifest paths, symlinks and configuration files never enter a valid backup", async (context) => {
  const f = await fixture(context);
  const first = await createBackup(f);
  const manifestPath = path.join(first.backupPath, "manifest.json");
  const manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"));
  manifest.files[1].path = "uploads/../../outside.pdf";
  await fs.writeFile(manifestPath, JSON.stringify(manifest));
  await assert.rejects(verifyBackup({ backupPath: first.backupPath }), /unsafe file path/);
  await fs.symlink(path.join(f.uploadsDirectory, "materials"), path.join(f.uploadsDirectory, "linked"));
  await assert.rejects(createBackup(f), /linked files/);
  await fs.unlink(path.join(f.uploadsDirectory, "linked"));
  await fs.writeFile(path.join(f.uploadsDirectory, ".env"), "PRIVATE_SETTINGS");
  await assert.rejects(createBackup(f), /unsafe file path/);
  const entries = await fs.readdir(f.backupDirectory);
  assert.equal(entries.some((name) => name.startsWith(".pending-")), false, "Failed backups leave no partially published copies.");
  await fs.rm(path.join(f.uploadsDirectory, ".env"));
  await fs.link(path.join(f.uploadsDirectory, "materials", "lesson.pdf"), path.join(f.uploadsDirectory, "hardlink.pdf"));
  await assert.rejects(createBackup(f), /without links/);
});

test("backup and upload directories cannot overlap", async (context) => {
  const f = await fixture(context);
  await assert.rejects(createBackup({ ...f, backupDirectory: path.join(f.uploadsDirectory, "backups") }), /separate private directories/);
  await assert.rejects(createBackup({ ...f, backupDirectory: f.directory }), /separate private directories/);
});

test("retention keeps the latest completed sets and leaves unrelated folders alone", async (context) => {
  const f = await fixture(context);
  const results = [];
  await fs.mkdir(f.backupDirectory);
  await fs.mkdir(path.join(f.backupDirectory, "manual-copy"));
  await fs.writeFile(path.join(f.backupDirectory, "manual-copy", "keep.txt"), "keep");
  for (let day = 1; day <= 4; day++) {
    results.push(await createBackup({ ...f, keepDaily: 2, now: () => Date.parse(`2026-12-0${day}T00:00:00Z`) }));
  }
  const files = await fs.readdir(f.backupDirectory);
  assert.equal(files.includes(results[0].id), false);
  assert.equal(files.includes(results[1].id), false);
  assert.equal(files.includes(results[2].id), true);
  assert.equal(files.includes(results[3].id), true);
  assert.equal((await fs.readFile(path.join(f.backupDirectory, "manual-copy", "keep.txt"))).toString(), "keep");
});

test("a database restore failure puts both original data and uploads back", async (context) => {
  const f = await fixture(context);
  const result = await createBackup(f);
  const live = { users: [{ id: "current-parent" }], invoices: [{ id: "current-invoice" }] };
  await f.store.replaceSnapshot(live);
  await fs.writeFile(path.join(f.uploadsDirectory, "materials", "lesson.pdf"), "current upload");
  const replace = f.store.replaceSnapshot;
  let calls = 0;
  f.store.replaceSnapshot = async (snapshot) => {
    calls++;
    if (calls === 1) throw new Error("Injected database failure");
    return replace(snapshot);
  };
  await assert.rejects(restoreBackup({ ...f, backupPath: result.backupPath }), /Injected database failure/);
  assert.deepEqual(f.store.read(), live);
  assert.equal((await fs.readFile(path.join(f.uploadsDirectory, "materials", "lesson.pdf"))).toString(), "current upload");
  assert.equal((await fs.readdir(f.directory)).some((name) => name.startsWith(".restore-pending-")), false);
});

test("a verified manifest still cannot restore a malformed database", async (context) => {
  const f = await fixture(context);
  const result = await createBackup(f);
  const bytes = Buffer.from(JSON.stringify({ users: "not-an-array" }));
  await fs.writeFile(path.join(result.backupPath, "database.json"), bytes);
  const manifestPath = path.join(result.backupPath, "manifest.json");
  const manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"));
  manifest.files[0].size = bytes.length;
  manifest.files[0].sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
  await fs.writeFile(manifestPath, JSON.stringify(manifest));
  await assert.rejects(restoreBackup({ ...f, backupPath: result.backupPath }), /snapshot is invalid/);
});
