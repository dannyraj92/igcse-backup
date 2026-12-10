require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const vm = require("node:vm");
const { createAppServer, createStore } = require("../server");
const { pdfFixture } = require("./helpers/pdf-fixture");
const validation = require("../site-validation");

const material = {
  id: 12, title: "QA practice", subject: "Mathematics", stage: "KS3", year: "Year 7",
  type: "Worksheet", topic: "Algebra", description: "QA material.", answers: true, published: true,
  storedFile: "qa.pdf", fileName: "QA practice.pdf", pageCount: 3,
};

function ui(role = "admin") {
  const events = {};
  const calls = [];
  const toasts = [];
  let markup = "";
  let renders = 0;
  let refreshes = 0;
  let handler;
  const sandbox = {
    module: { exports: {} },
    document: {
      querySelector: () => ({}), addEventListener: (name, callback) => { events[name] = callback; },
      activeElement: null, contains: () => true,
    },
    window: { SiteValidation: validation, addEventListener() {} },
    FormData: class {
      constructor(form) { this.form = form; }
      get(name) { return this.form.values[name] ?? null; }
      has(name) { return Boolean(this.form.values[name]); }
    },
    qaApi: async (route, options) => {
      const body = JSON.parse(options.body);
      calls.push({ route, method: options.method, body });
      return handler ? handler(body) : route === "/api/admin/material-publication"
        ? { resources: body.changes.map((item) => ({ ...material, id: item.id, published: item.published })) }
        : { resource: { ...material, ...body } };
    },
    qaToast: (message) => toasts.push(message),
    qaMarkup: (value) => { markup = value; },
    qaRender: () => { renders++; },
    qaRefresh: async () => { refreshes++; },
  };
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8")
    .replace(/\nbootstrap\(\);\s*$/, "");
  vm.runInNewContext(`${source}
    api = qaApi; showToast = qaToast; openModal = qaMarkup; closeModal = () => {};
    render = qaRender; loadCatalog = qaRefresh; loadAdminData = qaRefresh; loadStaffData = qaRefresh;
    clearFormErrors = () => {}; validateForm = () => {};
    getRoute = () => ({ route: state.user?.role === "tutor" ? "tutor-dashboard" : "admin" });
    module.exports = { materialList, openMaterialEditor, changeMaterialPublication, saveOwnerPublication, ownerPublicationDraft, state };
  `, sandbox);
  const view = sandbox.module.exports;
  view.state.user = { id: `qa-${role}`, role };
  const data = { resources: [{ ...material }], metrics: { publishedMaterials: 1 } };
  view.state.adminData = data;
  view.state.staffData = data;
  const button = { dataset: { resource: "12" }, disabled: false };
  return {
    view, data, button, events, calls, toasts,
    markup: () => markup, renders: () => renders, refreshes: () => refreshes,
    respond: (callback) => { handler = callback; },
  };
}

test("material switches show publication state with stable accessible labels", () => {
  const f = ui();
  const published = f.view.materialList(f.data);
  assert.match(published, /role="switch" aria-checked="true" aria-label="Publish QA practice"/);
  assert.match(published, /data-action="toggle-material-publication" data-resource="12"/);
  assert.match(published, /<span>Published<\/span>/);
  f.data.resources[0].published = false;
  const unpublished = f.view.materialList(f.data);
  assert.match(unpublished, /role="switch" aria-checked="false" aria-label="Publish QA practice"/);
  assert.match(unpublished, /<span>Unpublished<\/span>/);
  f.data.resources[0].title = 'Practice "<script>"';
  assert.match(f.view.materialList(f.data), /aria-label="Publish Practice &quot;&lt;script&gt;&quot;"/);
});

test("every Edit form has an optional PDF while Add still requires an upload", () => {
  const f = ui();
  for (const storedFile of ["qa.pdf", ""]) {
    f.data.resources[0].storedFile = storedFile;
    f.view.openMaterialEditor(12);
    assert.match(f.markup(), /PDF file <span>\(optional\)<\/span>/);
    const input = f.markup().match(/<input[^>]+id="material-file"[^>]*>/)[0];
    assert.doesNotMatch(input, /\brequired\b/);
    assert.match(input, /aria-describedby="material-file-help"/);
    assert.match(f.markup(), storedFile ? /Leave this blank to keep it/ : /save your changes without uploading one/);
  }
  f.view.openMaterialEditor();
  assert.match(f.markup().match(/<input[^>]+id="material-file"[^>]*>/)[0], /\brequired\b/);
});

test("tutor publication switches still save immediately and preserve the PDF", async () => {
  for (const role of ["tutor"]) {
    const f = ui(role);
    await f.view.changeMaterialPublication(f.button);
    assert.deepEqual(f.calls[0], { route: `/api/${role === "admin" ? "admin" : "staff"}/materials/12`, method: "PUT", body: { published: false } });
    assert.equal(f.data.resources[0].published, false);
    assert.equal(f.data.resources[0].storedFile, material.storedFile);
    assert.equal(f.data.resources[0].fileName, material.fileName);
    assert.equal(f.data.resources[0].pageCount, material.pageCount);
    assert.equal(f.data.metrics.publishedMaterials, 0);
    assert.deepEqual(f.toasts, ["Material unpublished."]);
    await f.view.changeMaterialPublication(f.button);
    assert.deepEqual(f.calls[1].body, { published: true });
    assert.equal(f.data.resources[0].published, true);
    assert.equal(f.data.metrics.publishedMaterials, 1);
    assert.equal(f.button.disabled, false);
    assert.equal(f.renders(), 2);
    assert.equal(f.refreshes(), 2);
  }
});

test("tutor switches block duplicate clicks, keep state on errors and ignore another account's response", async () => {
  const f = ui("tutor");
  let resolve;
  f.respond(() => new Promise((done) => { resolve = done; }));
  const pending = f.view.changeMaterialPublication(f.button);
  assert.equal(f.button.disabled, true);
  assert.match(f.view.materialList(f.data), /disabled[^>]*>.*Saving…/);
  await f.view.changeMaterialPublication(f.button);
  assert.equal(f.calls.length, 1);
  resolve({ resource: { ...material, published: false } });
  await pending;
  assert.equal(f.button.disabled, false);

  const failed = ui("tutor");
  failed.respond(() => { throw new Error("Publication could not be saved."); });
  await failed.view.changeMaterialPublication(failed.button);
  assert.equal(failed.data.resources[0].published, true);
  assert.equal(failed.button.disabled, false);
  assert.deepEqual(failed.toasts, ["Publication could not be saved."]);

  const stale = ui("tutor");
  stale.respond(async () => {
    stale.view.state.user = { id: "different-owner", role: "admin" };
    return { resource: { ...material, published: false } };
  });
  await stale.view.changeMaterialPublication(stale.button);
  assert.equal(stale.data.resources[0].published, true);
  assert.equal(stale.toasts.length, 0);
  assert.equal(stale.renders(), 0);
  const customer = ui("customer");
  await customer.view.changeMaterialPublication(customer.button);
  assert.equal(customer.calls.length, 0);
});

test("owner publication toggles are draft-only until Save changes, including toggling back and discarding", async () => {
  const f = ui(), before = JSON.stringify(f.data.resources);
  await f.view.changeMaterialPublication(f.button);
  assert.equal(f.calls.length, 0);
  assert.equal(JSON.stringify(f.data.resources), before);
  assert.match(f.view.materialList(f.data), /aria-checked="false"/);
  assert.match(f.view.materialList(f.data), /1 unsaved publication changes/);
  await f.view.changeMaterialPublication(f.button);
  assert.equal(Object.keys(f.view.ownerPublicationDraft().changes).length, 0);
  await f.view.changeMaterialPublication(f.button);
  await f.view.saveOwnerPublication();
  assert.deepEqual(f.calls[0], { route: "/api/admin/material-publication", method: "PUT",
    body: { changes: [{ id: 12, previous: true, published: false }] } });
  assert.equal(f.data.resources[0].published, false);
  assert.equal(f.data.resources[0].storedFile, material.storedFile);
  assert.equal(f.data.metrics.publishedMaterials, 0);
  assert.deepEqual(f.toasts, ["Publication changes saved."]);
  await f.view.changeMaterialPublication(f.button);
  await f.events.click({ target: { closest: () => ({ dataset: { action: "discard-material-publication" } }) } });
  assert.equal(Object.keys(f.view.ownerPublicationDraft().changes).length, 0);
  assert.equal(f.data.resources[0].published, false);
});

test("owner publication Save blocks duplicates and preserves drafts on failures or account changes", async () => {
  for (const late of [false, true]) {
    const f = ui();
    await f.view.changeMaterialPublication(f.button);
    let release;
    f.respond(() => new Promise((resolve, reject) => { release = late ? resolve : reject; }));
    const pending = f.view.saveOwnerPublication();
    await f.view.saveOwnerPublication();
    assert.equal(f.calls.length, 1);
    assert.equal(f.view.ownerPublicationDraft().saving, true);
    if (late) {
      f.view.state.user = { id: "other", role: "customer" };
      release({ resources: [{ ...material, published: false }] });
    } else release(new Error("Save failed"));
    await pending;
    assert.equal(f.data.resources[0].published, true);
    if (late) assert.equal(f.toasts.length, 0);
    else {
      assert.equal(Object.keys(f.view.ownerPublicationDraft().changes).length, 1);
      assert.match(f.view.materialList(f.data), /Save failed/);
    }
  }
});

test("saving an Edit form without a file omits all PDF replacement fields", async () => {
  const f = ui();
  const button = { disabled: false };
  const form = {
    id: "admin-material-form", dataset: { resource: "12" },
    values: { ...material, file: { name: "", size: 0 }, title: "Updated details" },
    querySelector: () => button,
  };
  await f.events.submit({ target: form, preventDefault() {} });
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].route, "/api/admin/materials/12");
  assert.equal(f.calls[0].body.title, "Updated details");
  for (const field of ["fileData", "fileName", "storedFile", "pageCount"]) assert.equal(field in f.calls[0].body, false);
  assert.deepEqual(f.toasts, ["Material saved."]);
  assert.equal(button.disabled, false);
});

test("owner publish/unpublish persists, blocks public access and never deletes or replaces a PDF", async (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-publication-"));
  const dbPath = path.join(directory, "db.json");
  const storagePath = path.join(directory, "materials");
  const store = createStore(dbPath, storagePath);
  const server = createAppServer({ dbPath, storagePath });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (route, method = "GET", body, cookie = "") => fetch(base + route, {
    method, headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  async function login(email, password) {
    const response = await request("/api/auth/login", "POST", { email, password });
    assert.equal(response.status, 200);
    return response.headers.get("set-cookie").split(";")[0];
  }
  const owner = await login(process.env.STAGING_ADMIN_EMAIL, process.env.STAGING_ADMIN_PASSWORD);
  const customer = await login(process.env.STAGING_CUSTOMER_EMAIL, process.env.STAGING_CUSTOMER_PASSWORD);
  const pdf = pdfFixture(3);
  const upload = await request("/api/admin/materials", "POST", {
    ...material, fileName: "Original.pdf", fileData: `data:application/pdf;base64,${pdf.toString("base64")}`,
  }, owner);
  assert.equal(upload.status, 201);
  const original = (await upload.json()).resource;
  const route = `/api/admin/materials/${original.id}`;
  const viewerRoute = `/api/materials/${original.id}/viewer`;
  const file = path.join(storagePath, original.storedFile);
  assert.equal((await request(viewerRoute)).status, 200);
  const second = store.read().resources.find((item) => item.id !== original.id && item.published);
  const batchRoute = "/api/admin/material-publication";
  const batch = { changes: [{ id: original.id, previous: true, published: false },
    { id: second.id, previous: true, published: false }] };
  for (const [cookie, status] of [["", 401], [customer, 403]]) {
    assert.equal((await request(batchRoute, "PUT", batch, cookie)).status, status);
  }
  const unchanged = store.read();
  for (const invalid of [
    {}, { changes: [] }, { ...batch, secret: true },
    { changes: [{ id: original.id, previous: true, published: "false" }] },
    { changes: [{ id: original.id, previous: true, published: false, title: "Injected" }] },
    { changes: [batch.changes[0], batch.changes[0]] },
    { changes: [{ id: original.id, previous: true, published: false }, { id: second.id, previous: false, published: false }] },
    { changes: [{ id: original.id, previous: true, published: false }, { id: 999999, previous: true, published: false }] },
  ]) {
    assert.ok([400, 409].includes((await request(batchRoute, "PUT", invalid, owner)).status));
    assert.deepEqual(store.read(), unchanged);
  }
  assert.equal((await fetch(base + batchRoute, { method: "PUT", headers: {
    "Content-Type": "application/json", Cookie: owner, Origin: "https://unrelated.example",
  }, body: JSON.stringify(batch) })).status, 403);
  const rename = fs.renameSync;
  fs.renameSync = (...args) => {
    if (args[1] === dbPath) throw new Error("Simulated publication save failure");
    return rename(...args);
  };
  try {
    assert.equal((await request(batchRoute, "PUT", batch, owner)).status, 500);
    assert.deepEqual(store.read(), unchanged);
  } finally { fs.renameSync = rename; }
  assert.equal((await request(batchRoute, "PUT", batch, owner)).status, 200);
  assert.equal((await request(viewerRoute)).status, 404);
  assert.deepEqual(fs.readFileSync(file), pdf);
  const afterBatch = store.read();
  assert.equal(afterBatch.resources.find((item) => item.id === second.id).published, false);
  for (const [key, value] of Object.entries(unchanged)) if (!["resources", "activity"].includes(key)) assert.deepEqual(afterBatch[key], value, key);
  assert.equal((await request(batchRoute, "PUT", { changes: batch.changes.map((item) => ({ ...item, previous: false, published: true })) }, owner)).status, 200);
  for (const [cookie, status] of [["", 401], [customer, 403]]) {
    assert.equal((await request(route, "PUT", { published: false }, cookie)).status, status);
  }
  for (const published of [false, true]) {
    const response = await request(route, "PUT", { published }, owner);
    assert.equal(response.status, 200);
    const updated = (await response.json()).resource;
    assert.deepEqual({ ...updated, published: original.published }, original);
    assert.deepEqual(fs.readFileSync(file), pdf);
    assert.equal((await request(viewerRoute)).status, published ? 200 : 404);
    assert.equal((await request(`/api/materials/${original.id}/pages/1`)).status, published ? 200 : 404);
    const catalog = await (await request("/api/catalog")).json();
    assert.equal(catalog.resources.some((item) => item.id === original.id), published);
    assert.equal(createStore(dbPath, storagePath).read().resources.find((item) => item.id === original.id).published, published);
  }
  const edit = await request(route, "PUT", { title: "New title", description: "Updated description." }, owner);
  assert.equal(edit.status, 200);
  const edited = (await edit.json()).resource;
  assert.equal(edited.storedFile, original.storedFile);
  assert.equal(edited.fileName, original.fileName);
  assert.equal(edited.pageCount, original.pageCount);
  assert.deepEqual(fs.readFileSync(file), pdf);
  assert.equal(fs.readdirSync(storagePath).length, 1);
  const noPdf = store.read().resources.find((item) => !item.storedFile);
  assert.equal((await request(`/api/admin/materials/${noPdf.id}`, "PUT", { description: "Edited without uploading." }, owner)).status, 200);
  assert.equal(store.read().resources.find((item) => item.id === noPdf.id).storedFile, "");
  const before = store.read();
  assert.equal((await request(route, "PUT", { published: "false" }, owner)).status, 400);
  assert.deepEqual(store.read(), before);
});
