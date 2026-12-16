const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync, spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const lock = JSON.parse(fs.readFileSync(path.join(root, "package-lock.json"), "utf8"));

function temporaryDirectory(context, prefix) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function tree(directory) {
  return fs.readdirSync(directory, { recursive: true }).sort();
}

test("production metadata selects Node 24 and keeps dependency versions and the public registry in sync", () => {
  assert.equal(manifest.engines.node, ">=24 <25");
  assert.equal(lock.packages[""].engines.node, manifest.engines.node);
  assert.match(manifest.description, /Production website/);
  assert.doesNotMatch(manifest.description, /staging|demo/i);
  assert.equal(Object.hasOwn(manifest.scripts, "reset:staging"), false);
  assert.deepEqual(lock.packages[""].dependencies, manifest.dependencies);
  for (const entry of Object.values(lock.packages)) {
    if (entry.resolved) assert.equal(new URL(entry.resolved).origin, "https://registry.npmjs.org");
  }
  assert.match(fs.readFileSync(path.join(root, ".npmrc"), "utf8"), /^registry=https:\/\/registry\.npmjs\.org\/\s*$/);
});

test("the complete build checks syntax without an environment file, installed dependencies or generated artifacts", (context) => {
  const directory = temporaryDirectory(context, "igcse-production-build-");
  fs.copyFileSync(path.join(root, "package.json"), path.join(directory, "package.json"));
  const checkedFiles = new Set(Object.values(manifest.scripts).flatMap((command) =>
    [...command.matchAll(/node --check ([\w./-]+)/g)].map((match) => match[1])));
  for (const filename of checkedFiles) {
    const destination = path.join(directory, filename);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(path.join(root, filename), destination);
  }
  assert.ok(checkedFiles.has("server.js"));
  assert.ok(checkedFiles.has("app.js"));
  assert.ok(checkedFiles.has("password-recovery.js"));
  assert.ok(checkedFiles.has("storage-backups.js"));
  assert.equal(fs.existsSync(path.join(directory, ".env")), false);
  assert.equal(fs.existsSync(path.join(directory, "node_modules")), false);
  const before = tree(directory);
  execFileSync("npm", ["run", "build"], {
    cwd: directory, env: { ...process.env, NODE_ENV: "production" }, stdio: "pipe",
  });
  assert.deepEqual(tree(directory), before);
});

test("ignore rules protect runtime data and credentials while retaining source, examples and PDF fixtures", (context) => {
  const directory = temporaryDirectory(context, "igcse-production-ignore-");
  execFileSync("git", ["init", "--quiet", directory]);
  fs.copyFileSync(path.join(root, ".gitignore"), path.join(directory, ".gitignore"));
  const ignored = [
    ".env", ".env.local", ".env.production", "config/.env.local", "production.env",
    "node_modules/stripe/index.js", "data/library-db.json", "storage/materials/upload.pdf",
    "storage/tutor-applications/resume.pdf", "storage/profile-photos/customer.jpg",
    "app-data/uploads/document.pdf", "private-uploads/resume.pdf", "privateuploads/photo.jpg",
    "uploads/customer.pdf", "backups/database.json", "dumps/export.sql", "library.db",
    "library.db-wal", "library.sqlite3", "database.sql", "database.sql.gz", "database.dump",
    "production-db.json", "database.json", "Credentials.rtf", "credentials.txt",
    "private.key", ".DS_Store", "assets/._igcse-logo.png", "Thumbs.db",
  ];
  const tracked = [
    ".env.example", "config/.env.example", "package.json", "package-lock.json", ".npmrc",
    "app.js", "server.js", "index.html", "styles.css", "assets/igcse-logo.png",
    "assets/favicon.png", "STORAGE_BACKUPS.md", "STRIPE_PAYMENT_SETUP.md",
    "tests/fixtures/README.md", "tests/fixtures/renderer-sample.pdf",
    "tests/fixtures/database.sql", "tests/fixtures/credentials.json",
    "migrations/schema.sql", "data/.gitkeep", "storage/materials/.gitkeep",
  ];
  const output = execFileSync("git", ["-C", directory, "check-ignore", "--no-index", "--stdin"], {
    input: [...ignored, ...tracked].join("\n") + "\n", encoding: "utf8",
  }).trim().split("\n");
  assert.deepEqual(output, ignored);
});

test("the reset utility rejects default and production environments without changing disposable data", (context) => {
  const directory = temporaryDirectory(context, "igcse-reset-guard-");
  const filename = path.join(directory, "database.json");
  fs.writeFileSync(filename, '{"fixture":true}\n');
  for (const mode of [undefined, "production", "development", "staging"]) {
    const env = { ...process.env, STAGING_DB_PATH: filename };
    if (mode) env.NODE_ENV = mode;
    else delete env.NODE_ENV;
    const result = spawnSync(process.execPath, [path.join(root, "scripts/reset-staging.js")], { env, encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /restricted to NODE_ENV=test/);
    assert.equal(fs.readFileSync(filename, "utf8"), '{"fixture":true}\n');
    assert.deepEqual(fs.readdirSync(directory), ["database.json"]);
  }
});

test("the reset utility needs an explicit temporary test path and archives only that fixture", (context) => {
  const directory = temporaryDirectory(context, "igcse-reset-fixture-");
  const filename = path.join(directory, "database.json");
  fs.writeFileSync(filename, '{"fixture":true}\n');
  const env = { ...process.env, NODE_ENV: "test" };
  delete env.STAGING_DB_PATH;
  const absent = spawnSync(process.execPath, [path.join(root, "scripts/reset-staging.js")], { env, encoding: "utf8" });
  assert.equal(absent.status, 1);
  const outside = spawnSync(process.execPath, [path.join(root, "scripts/reset-staging.js")], {
    env: { ...env, STAGING_DB_PATH: path.join(root, "data", "staging-db.json") }, encoding: "utf8",
  });
  assert.equal(outside.status, 1);
  const reset = spawnSync(process.execPath, [path.join(root, "scripts/reset-staging.js")], {
    env: { ...env, STAGING_DB_PATH: filename }, encoding: "utf8",
  });
  assert.equal(reset.status, 0);
  assert.equal(fs.existsSync(filename), false);
  const files = fs.readdirSync(directory);
  assert.equal(files.length, 1);
  assert.match(files[0], /^database\.json\.backup-/);
  assert.equal(fs.readFileSync(path.join(directory, files[0]), "utf8"), '{"fixture":true}\n');
});
