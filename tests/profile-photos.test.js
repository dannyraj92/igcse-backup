require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const canvas = require("@napi-rs/canvas");
const { createAppServer, createStore } = require("../server");

function imageUpload(colour = "#a77ae8", type = "image/png") {
  const image = canvas.createCanvas(80, 60);
  image.getContext("2d").fillStyle = colour;
  image.getContext("2d").fillRect(0, 0, 80, 60);
  return { name: type === "image/png" ? "profile.png" : "profile.jpg",
    data: `data:${type};base64,${image.toBuffer(type).toString("base64")}` };
}

async function fixture(context) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-profile-photos-"));
  const dbPath = path.join(directory, "db.json"), storagePath = path.join(directory, "materials");
  const photoPath = path.join(directory, "profile-photos");
  const store = createStore(dbPath, storagePath);
  store.update((db) => {
    const customer = db.users.find((user) => user.role === "customer");
    db.users.push({ ...customer, id: "usr_other_customer", email: "other@example.test" });
    db.users.push({ ...customer, id: "usr_photo_tutor", email: "tutor@example.test", role: "tutor" });
  });
  const server = createAppServer({ dbPath, storagePath, emailWorker: false, stripeEnv: {}, googleEnv: {} });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (route, method = "GET", body, cookie = "", headers = {}) => fetch(base + route, {
    method, headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(cookie ? { Cookie: cookie } : {}), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const login = async (email, password = process.env.STAGING_CUSTOMER_PASSWORD) => {
    const response = await request("/api/auth/login", "POST", { email, password });
    assert.equal(response.status, 200);
    return response.headers.get("set-cookie").split(";")[0];
  };
  const customer = await login(process.env.STAGING_CUSTOMER_EMAIL);
  const ownUser = () => store.read().users.find((user) => user.email === process.env.STAGING_CUSTOMER_EMAIL);
  return { directory, dbPath, storagePath, photoPath, store, server, request, login, customer, ownUser };
}

test("customer photos are optional, privately saved as re-encoded PNGs and persist across restarts", async (context) => {
  const f = await fixture(context);
  const before = f.store.read();
  assert.equal((await f.request("/api/account/profile", "GET", undefined, f.customer)).status, 200);
  assert.equal((await f.request("/api/account/photo", "GET", undefined, f.customer)).status, 404);
  const response = await f.request("/api/account/photo", "PUT", { profilePhoto: imageUpload("#512e89", "image/jpeg") }, f.customer);
  assert.equal(response.status, 200);
  const { user } = await response.json();
  assert.match(user.photoUrl, /^\/api\/account\/photo\?v=[a-f0-9-]{36}$/);
  assert.equal(user.profilePhoto, undefined);
  const saved = f.ownUser().profilePhoto;
  assert.equal(saved.type, "image/png");
  assert.deepEqual(fs.readdirSync(f.photoPath), [saved.storedFile]);
  assert.equal(fs.statSync(path.join(f.photoPath, saved.storedFile)).mode & 0o777, 0o600);
  const photo = await f.request(user.photoUrl, "GET", undefined, f.customer);
  assert.equal(photo.status, 200);
  assert.equal(photo.headers.get("content-type"), "image/png");
  assert.equal(photo.headers.get("cache-control"), "private, no-store");
  assert.equal(photo.headers.get("x-content-type-options"), "nosniff");
  const bytes = Buffer.from(await photo.arrayBuffer());
  assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  const decoded = await canvas.loadImage(bytes);
  assert.deepEqual([decoded.width, decoded.height], [80, 60]);
  assert.equal((await (await f.request("/api/status", "GET", undefined, f.customer)).json()).user.photoUrl, user.photoUrl);
  const database = f.store.read();
  assert.deepEqual(database.users.map(({ profilePhoto, ...account }) => account), before.users);
  for (const key of ["resources", "subscriptions", "invoices", "chapterOrders"]) assert.deepEqual(database[key], before[key]);
  assert.deepEqual(createStore(f.dbPath, f.storagePath).read().users, database.users);
  const restarted = createAppServer({ dbPath: f.dbPath, storagePath: f.storagePath, emailWorker: false });
  await new Promise((resolve) => restarted.listen(0, "127.0.0.1", resolve));
  try {
    const base = `http://127.0.0.1:${restarted.address().port}`;
    const login = await fetch(`${base}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: process.env.STAGING_CUSTOMER_EMAIL, password: process.env.STAGING_CUSTOMER_PASSWORD }) });
    const cookie = login.headers.get("set-cookie").split(";")[0];
    const restored = await fetch(base + user.photoUrl, { headers: { Cookie: cookie } });
    assert.equal(restored.status, 200);
    assert.deepEqual(Buffer.from(await restored.arrayBuffer()), bytes);
  } finally { await new Promise((resolve) => restarted.close(resolve)); }
});

test("replacement and removal keep account details and delete the previous image only after saving", async (context) => {
  const f = await fixture(context);
  const first = await f.request("/api/account/photo", "PUT", { profilePhoto: imageUpload() }, f.customer);
  const firstUrl = (await first.json()).user.photoUrl;
  const firstFile = f.ownUser().profilePhoto.storedFile;
  const second = await f.request("/api/account/photo", "PUT", { profilePhoto: imageUpload("#d7e937") }, f.customer);
  const secondUrl = (await second.json()).user.photoUrl;
  assert.notEqual(firstUrl, secondUrl);
  assert.equal(fs.existsSync(path.join(f.photoPath, firstFile)), false);
  const saved = f.ownUser();
  const details = { name: "Updated Customer", address: "Fixture address", mobileNumber: "", dateOfBirth: "" };
  assert.equal((await f.request("/api/account/profile", "PUT", details, f.customer)).status, 200);
  assert.deepEqual(f.ownUser().profilePhoto, saved.profilePhoto);
  const response = await f.request("/api/account/photo", "DELETE", undefined, f.customer);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).user.photoUrl, "");
  assert.equal(f.ownUser().name, details.name);
  assert.equal(f.ownUser().profilePhoto, undefined);
  assert.deepEqual(fs.readdirSync(f.photoPath), []);
  assert.equal((await f.request(secondUrl, "GET", undefined, f.customer)).status, 404);
  assert.equal((await f.request("/api/account/photo", "DELETE", undefined, f.customer)).status, 200);
});

test("photos belong to the signed-in customer even when another URL, version or account ID is supplied", async (context) => {
  const f = await fixture(context);
  const owner = await f.login(process.env.STAGING_ADMIN_EMAIL, process.env.STAGING_ADMIN_PASSWORD);
  const tutor = await f.login("tutor@example.test");
  for (const [cookie, status] of [["", 401], [owner, 403], [tutor, 403]]) {
    for (const method of ["GET", "PUT", "DELETE"]) {
      assert.equal((await f.request("/api/account/photo", method,
        method === "PUT" ? { profilePhoto: imageUpload() } : undefined, cookie)).status, status);
    }
  }
  const response = await f.request("/api/account/photo", "PUT", { profilePhoto: imageUpload() }, f.customer);
  const { user } = await response.json();
  const other = await f.login("other@example.test");
  assert.equal((await f.request(user.photoUrl, "GET", undefined, other)).status, 404);
  assert.equal((await f.request(`/api/account/${user.id}/photo`, "GET", undefined, other)).status, 404);
  assert.equal((await f.request("/api/account/photo", "PUT", { userId: user.id, profilePhoto: imageUpload() }, other)).status, 400);
  assert.equal((await f.request(`/api/account/photo?userId=${user.id}`, "DELETE", undefined, other)).status, 200);
  assert.equal((await f.request(user.photoUrl, "GET", undefined, f.customer)).status, 200);
  const ownFile = f.ownUser().profilePhoto.storedFile;
  const direct = await f.request(`/storage/profile-photos/${ownFile}`);
  assert.match(direct.headers.get("content-type"), /text\/html/);
  assert.equal(JSON.stringify(await (await f.request("/api/catalog")).json()).includes(ownFile), false);
});

test("invalid, oversized and cross-site uploads cannot change a photo or leave files behind", async (context) => {
  const f = await fixture(context);
  assert.equal((await f.request("/api/account/photo", "PUT", { profilePhoto: imageUpload() }, f.customer)).status, 200);
  const before = f.ownUser(), files = fs.readdirSync(f.photoPath);
  const hugeHeader = Buffer.alloc(24);
  Buffer.from("89504e470d0a1a0a", "hex").copy(hugeHeader);
  hugeHeader.write("IHDR", 12);
  hugeHeader.writeUInt32BE(6001, 16); hugeHeader.writeUInt32BE(1, 20);
  for (const body of [
    {}, null, [], { profilePhoto: null }, { profilePhoto: { storedFile: "../unsafe.png" } },
    { profilePhoto: { name: "bad.svg", data: "data:image/svg+xml;base64,PHN2Zy8+" } },
    { profilePhoto: { name: "bad.png", data: "data:image/png;base64,bm90LWFuLWltYWdl" } },
    { profilePhoto: { name: "large.png", data: `data:image/png;base64,${Buffer.alloc(2 * 1024 * 1024 + 1).toString("base64")}` } },
    { profilePhoto: { name: "dimensions.png", data: `data:image/png;base64,${hugeHeader.toString("base64")}` } },
  ]) assert.equal((await f.request("/api/account/photo", "PUT", body, f.customer)).status, 400);
  assert.equal((await f.request("/api/account/photo", "PUT", { profilePhoto: imageUpload() }, f.customer,
    { "Content-Type": "text/plain" })).status, 415);
  for (const method of ["PUT", "DELETE"]) {
    assert.equal((await f.request("/api/account/photo", method, method === "PUT" ? { profilePhoto: imageUpload() } : undefined,
      f.customer, { Origin: "https://other.example.test" })).status, 403);
  }
  assert.deepEqual(f.ownUser(), before);
  assert.deepEqual(fs.readdirSync(f.photoPath), files);
});

test("failed database writes preserve the previous photo and clean up new uploads", async (context) => {
  const f = await fixture(context);
  await f.request("/api/account/photo", "PUT", { profilePhoto: imageUpload() }, f.customer);
  const before = f.ownUser(), files = fs.readdirSync(f.photoPath);
  const originalRename = fs.renameSync;
  fs.renameSync = () => { throw new Error("Simulated profile photo save failure"); };
  try {
    assert.equal((await f.request("/api/account/photo", "PUT", { profilePhoto: imageUpload("#d7e937") }, f.customer)).status, 500);
    assert.equal((await f.request("/api/account/photo", "DELETE", undefined, f.customer)).status, 500);
  } finally { fs.renameSync = originalRename; }
  assert.deepEqual(f.ownUser(), before);
  assert.deepEqual(fs.readdirSync(f.photoPath), files);
});

test("missing images, unsafe paths and symlinks are never served", async (context) => {
  const f = await fixture(context);
  await f.request("/api/account/photo", "PUT", { profilePhoto: imageUpload() }, f.customer);
  const saved = f.ownUser().profilePhoto;
  fs.unlinkSync(path.join(f.photoPath, saved.storedFile));
  assert.equal((await f.request("/api/account/photo", "GET", undefined, f.customer)).status, 404);
  fs.symlinkSync(f.dbPath, path.join(f.photoPath, saved.storedFile));
  assert.equal((await f.request("/api/account/photo", "GET", undefined, f.customer)).status, 404);
  f.store.update((db) => { db.users.find((u) => u.id === f.ownUser().id).profilePhoto.storedFile = "../db.json"; });
  assert.equal((await f.request("/api/account/photo", "GET", undefined, f.customer)).status, 404);
});

test("signing out during image decoding prevents a delayed upload from saving", async (context) => {
  const f = await fixture(context), photo = imageUpload();
  const originalLoad = canvas.loadImage;
  let release, entered;
  const gate = new Promise((resolve) => { release = resolve; });
  const started = new Promise((resolve) => { entered = resolve; });
  canvas.loadImage = async (...args) => { entered(); await gate; return originalLoad(...args); };
  try {
    const upload = f.request("/api/account/photo", "PUT", { profilePhoto: photo }, f.customer);
    await started;
    assert.equal((await f.request("/api/auth/logout", "POST", {}, f.customer)).status, 200);
    release();
    assert.equal((await upload).status, 401);
  } finally { release(); canvas.loadImage = originalLoad; }
  assert.equal(f.ownUser().profilePhoto, undefined);
  assert.equal(fs.existsSync(f.photoPath), false);
});

function browserFixture(photoUrl = "") {
  const error = { hidden: true }, success = { hidden: true }, controls = [{ disabled: false }, { disabled: false }];
  const form = { isConnected: true, dataset: {}, photo: { name: "photo.png", size: 10, type: "image/png" },
    querySelectorAll: () => controls, querySelector: (selector) => selector.includes("error") ? error : success };
  const panel = { innerHTML: "", querySelector: (selector) => selector.includes("success") ? success : { focus() {} } };
  const calls = [];
  let response = async () => ({ user: { photoUrl: "/api/account/photo?v=aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" } });
  const sandbox = {
    module: { exports: {} }, document: { querySelector: (selector) => selector === "#customer-profile-photo" ? panel : {},
      addEventListener() {} },
    window: { addEventListener() {} }, setTimeout() {}, FormData: class { constructor(f) { this.f = f; } get() { return this.f.photo; } },
    qaApi: async (route, options) => { calls.push({ route, options }); return response(); },
  };
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8").replace(/\nbootstrap\(\);\s*$/, "");
  vm.runInNewContext(`${source}
    api = qaApi; fileToDataUrl = async () => "data:image/png;base64,Zml4dHVyZQ==";
    module.exports = { state, renderProfileForm, renderProfileSummary, saveCustomerPhoto };
  `, sandbox);
  const view = sandbox.module.exports;
  view.state.user = { id: "fixture-customer", role: "customer", name: "<QA> Customer", email: "qa@example.test", photoUrl };
  return { view, form, panel, calls, controls, error, success, respond: (handler) => { response = handler; } };
}

test("only customer profiles show optional photo controls and the saved avatar appears in My Library", () => {
  const f = browserFixture("/api/account/photo?v=aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa");
  const profile = f.view.renderProfileForm();
  assert.match(profile, /Profile photo <span>\(optional\)<\/span>/);
  assert.match(profile, /Replace photo/);
  assert.match(profile, /Remove photo/);
  assert.doesNotMatch(profile, /id="profile-photo"[^>]*required/);
  assert.match(f.view.renderProfileSummary(), /alt="Your profile photo"/);
  for (const role of ["admin", "tutor"]) {
    f.view.state.user.role = role;
    assert.doesNotMatch(f.view.renderProfileForm(), /profile-photo-form/);
  }
});

test("photo upload and removal update the avatar without replacing other unsaved profile fields", async () => {
  const f = browserFixture();
  await f.view.saveCustomerPhoto(f.form);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].options.method, "PUT");
  assert.match(f.panel.innerHTML, /alt="Your profile photo"/);
  assert.equal(f.view.state.user.name, "<QA> Customer");
  assert.equal(f.success.textContent, "Your profile photo has been saved.");
  f.respond(async () => ({ user: { photoUrl: "" } }));
  await f.view.saveCustomerPhoto(f.form, { remove: true });
  assert.equal(f.calls[1].options.method, "DELETE");
  assert.match(f.panel.innerHTML, /customer-avatar-placeholder/);
  assert.doesNotMatch(f.panel.innerHTML, /Remove photo/);
});

test("photo validation, duplicate submission and stale account responses cannot overwrite the current profile", async () => {
  const f = browserFixture();
  for (const photo of [null, { name: "bad.svg", size: 10, type: "image/svg+xml" }, { name: "big.png", size: 2097153 }]) {
    f.form.photo = photo;
    await f.view.saveCustomerPhoto(f.form);
    assert.equal(f.error.hidden, false);
    assert.equal(f.calls.length, 0);
  }
  f.form.photo = { name: "photo.png", size: 10, type: "image/png" };
  let release, entered;
  const gate = new Promise((resolve) => { release = resolve; });
  const started = new Promise((resolve) => { entered = resolve; });
  f.respond(async () => { entered(); await gate; return { user: { photoUrl: "old-account-photo" } }; });
  const save = f.view.saveCustomerPhoto(f.form);
  await started;
  await f.view.saveCustomerPhoto(f.form);
  assert.equal(f.calls.length, 1);
  f.view.state.user = { id: "other-customer", role: "customer", photoUrl: "" };
  release(); await save;
  assert.equal(f.view.state.user.photoUrl, "");
  assert.equal(f.panel.innerHTML, "");
  assert.ok(f.controls.every((control) => control.disabled === false));
});
