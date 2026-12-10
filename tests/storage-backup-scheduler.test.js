const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createBackupScheduler } = require("../storage-backup-scheduler");

const startTime = Date.parse("2026-12-10T00:00:00Z");
function clock() {
  let time = startTime, nextId = 0;
  const timers = new Map();
  return {
    now: () => time,
    setTimeout(callback, delay) {
      const timer = { id: ++nextId, due: time + delay, unref() { this.unreferenced = true; } };
      timers.set(timer, { callback, timer });
      return timer;
    },
    clearTimeout(timer) { timers.delete(timer); },
    timers,
    async advance(milliseconds) {
      const target = time + milliseconds;
      for (;;) {
        const next = [...timers.values()].filter((entry) => entry.timer.due <= target)
          .sort((a, b) => a.timer.due - b.timer.due)[0];
        if (!next) break;
        time = next.timer.due;
        timers.delete(next.timer);
        await next.callback();
      }
      time = target;
    },
  };
}

async function fixture(context, extra = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "igcse-backup-schedule-"));
  const time = clock(), messages = [], calls = [];
  const backupDirectory = path.join(directory, "backups");
  let sequence = 0;
  async function complete(options) {
    const id = `backup-${new Date(time.now()).toISOString().replace(/[-:.]/g, "")}-${String(++sequence).padStart(12, "0")}`;
    const target = path.join(backupDirectory, id);
    await fs.mkdir(path.join(target, "uploads"), { recursive: true });
    await fs.writeFile(path.join(target, "database.json"), '{"users":[]}');
    await fs.writeFile(path.join(target, "manifest.json"), JSON.stringify({
      version: 1, id, createdAt: new Date(time.now()).toISOString(),
      files: [{ path: "database.json", size: 12, sha256: "0".repeat(64) }],
    }));
    return { id, backupPath: target };
  }
  const options = {
    store: {}, uploadsDirectory: path.join(directory, "uploads"), backupDirectory,
    intervalHours: 24, keepDaily: 7, now: time.now,
    setTimeout: time.setTimeout, clearTimeout: time.clearTimeout,
    logger(message) { messages.push(message); },
    async withExclusive(operation) { return operation(); },
    async createBackup(value) { calls.push(value); return complete(value); },
    ...extra,
  };
  const scheduler = createBackupScheduler(options);
  context.after(async () => {
    await scheduler.stop();
    await fs.rm(directory, { recursive: true, force: true });
  });
  return { directory, backupDirectory, time, messages, calls, options, scheduler, complete };
}

test("startup makes one complete backup, persists its completion and schedules an unreferenced daily timer", async (context) => {
  const f = await fixture(context);
  await f.scheduler.start();
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].keepDaily, 7);
  assert.equal(f.calls[0].withExclusive, f.options.withExclusive);
  const status = f.scheduler.status();
  assert.equal(status.lastSuccessAt, new Date(startTime).toISOString());
  assert.equal(status.lastError, null);
  assert.equal(f.time.timers.size, 1);
  assert.equal([...f.time.timers.keys()][0].unreferenced, true);
  const saved = JSON.parse(await fs.readFile(path.join(f.backupDirectory, ".schedule.json"), "utf8"));
  assert.equal(saved.lastSuccessAt, status.lastSuccessAt);
  assert.equal((await fs.stat(path.join(f.backupDirectory, ".schedule.json"))).mode & 0o777, 0o600);
  await f.time.advance(24 * 60 * 60 * 1000);
  assert.equal(f.calls.length, 2);
});

test("restart uses the completed backup on disk instead of taking another copy immediately", async (context) => {
  const f = await fixture(context);
  await f.scheduler.start();
  await f.scheduler.stop();
  const restored = createBackupScheduler(f.options);
  context.after(() => restored.stop());
  await restored.start();
  assert.equal(f.calls.length, 1);
  await f.time.advance(24 * 60 * 60 * 1000);
  assert.equal(f.calls.length, 2);
});

test("missing, malformed or future schedule records cannot postpone a needed backup", async (context) => {
  for (const content of ["{broken", JSON.stringify({ version: 1, backupId: "missing", lastSuccessAt: "2099-01-01T00:00:00Z" })]) {
    const f = await fixture(context);
    await fs.mkdir(f.backupDirectory);
    await fs.writeFile(path.join(f.backupDirectory, ".schedule.json"), content);
    await f.scheduler.start();
    assert.equal(f.calls.length, 1);
  }
});

test("a recent completed manual backup also postpones the next scheduled copy", async (context) => {
  const f = await fixture(context);
  await f.complete();
  await f.scheduler.start();
  assert.equal(f.calls.length, 0);
  assert.equal(f.scheduler.status().lastSuccessAt, new Date(startTime).toISOString());
  await f.time.advance(24 * 60 * 60 * 1000);
  assert.equal(f.calls.length, 1);
});

test("failure is retried within five minutes without persisting success or leaking the original error", async (context) => {
  let attempts = 0;
  const f = await fixture(context);
  const scheduler = createBackupScheduler({
    ...f.options,
    async createBackup(value) {
      attempts++;
      if (attempts === 1) throw new Error("mysql://private-user:PRIVATE_PASSWORD@private-host/full-customer-data");
      return f.complete(value);
    },
  });
  context.after(() => scheduler.stop());
  await scheduler.start();
  assert.equal(scheduler.status().lastSuccessAt, null);
  await assert.rejects(fs.stat(path.join(f.backupDirectory, ".schedule.json")), { code: "ENOENT" });
  assert.equal(f.messages.join(" ").includes("PRIVATE_PASSWORD"), false);
  assert.equal(f.messages.length, 1);
  await f.time.advance(5 * 60 * 1000);
  assert.equal(attempts, 2);
  assert.equal(scheduler.status().lastError, null);
  assert.ok(scheduler.status().lastSuccessAt);
});

test("manual and scheduled calls cannot overlap, and stop waits for the active copy", async (context) => {
  const f = await fixture(context);
  let release, entered, calls = 0;
  const inBackup = new Promise((resolve) => { entered = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  const scheduler = createBackupScheduler({
    ...f.options,
    async createBackup(value) {
      calls++;
      entered();
      await gate;
      return f.complete(value);
    },
  });
  context.after(() => scheduler.stop());
  const starting = scheduler.start();
  await inBackup;
  assert.equal(scheduler.status().running, true);
  const first = scheduler.run(), second = scheduler.run();
  assert.equal(first, second);
  let stopped = false;
  const stopping = scheduler.stop().then(() => { stopped = true; });
  await Promise.resolve();
  assert.equal(stopped, false);
  release();
  await Promise.all([starting, first, stopping]);
  assert.equal(calls, 1);
  assert.equal(f.time.timers.size, 0);
  assert.equal(scheduler.status().started, false);
});

test("a future record pointing to a real backup falls back to the safe manifest time", async (context) => {
  const f = await fixture(context);
  const backup = await f.complete();
  await fs.writeFile(path.join(f.backupDirectory, ".schedule.json"), JSON.stringify({
    version: 1, backupId: backup.id, lastSuccessAt: "2099-01-01T00:00:00Z",
  }));
  await f.scheduler.start();
  assert.equal(f.scheduler.status().lastSuccessAt, new Date(startTime).toISOString());
  await f.time.advance(24 * 60 * 60 * 1000);
  assert.equal(f.calls.length, 1);
});

test("scheduler validates configuration and requires the storage mutation gate", () => {
  assert.throws(() => createBackupScheduler({ backupDirectory: "/tmp/private-backups", intervalHours: 0 }), /backup interval/);
  assert.throws(() => createBackupScheduler({ backupDirectory: "/tmp/private-backups", keepDaily: 0 }), /backup interval/);
  assert.throws(() => createBackupScheduler({ backupDirectory: "/tmp/private-backups" }), /exclusive storage lock/);
});
