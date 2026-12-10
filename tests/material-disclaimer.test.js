const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function fixture({ role = "customer", accessMode = "full", purchased = true } = {}) {
  const events = {}, windowEvents = {}, calls = [], imports = [], toasts = [];
  const bodyClasses = new Set();
  let markup = "", disposed = 0;
  let respond = async () => ({ accessMode, purchased, pageCount: 3 });
  let document;
  const opener = { isConnected: true, focus() { document.activeElement = this; } };
  const closeButton = { focus() { document.activeElement = this; } };
  const stage = { scrollTop: 0 };
  const dialog = { attributes: {}, setAttribute(name, value) { this.attributes[name] = value; } };
  const modal = {
    get innerHTML() { return markup; },
    set innerHTML(value) { markup = value; dialog.attributes = {}; },
    get firstElementChild() { return markup ? dialog : null; },
    querySelector: (selector) => selector === '[role="dialog"]' ? dialog : closeButton,
    querySelectorAll: () => [],
  };
  document = {
    activeElement: opener,
    body: { classList: { add: (value) => bodyClasses.add(value), remove: (value) => bodyClasses.delete(value) } },
    querySelector: (selector) => selector === "#modal-root" ? modal :
      selector === ".viewer-close" ? closeButton : selector === ".document-stage" ? stage : {},
    querySelectorAll: () => [],
    addEventListener: (name, callback) => { events[name] = callback; },
  };
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8")
    .replace(/\nbootstrap\(\);\s*$/, "")
    .replace('await import("/pdf-viewer.js")', "await qaImportViewer()");
  const sandbox = {
    module: { exports: {} }, document, URLSearchParams,
    window: { addEventListener: (name, callback) => { windowEvents[name] = callback; } },
    localStorage: { getItem: () => null, removeItem() {}, setItem() {} }, setTimeout() {},
    location: { hash: "#/library" },
    qaApi: async (route) => { calls.push(route); return respond(); },
    qaToast: (message) => toasts.push(message),
    qaImportViewer: async () => ({
      async createPdfViewer(options) {
        imports.push(options);
        return { dispose() { disposed++; } };
      },
    }),
  };
  vm.runInNewContext(`${source}
    api = qaApi; showToast = qaToast; render = () => {};
    module.exports = { state, openViewer, openModal, closeModal,
      setResources(items) { resources = items; } };
  `, sandbox);
  const view = sandbox.module.exports;
  view.state.user = role ? { id: "fixture-customer", role } : null;
  view.setResources([{ id: 1, title: "Chapter 1", stage: "KS3", year: "Year 7", subject: "Mathematics", hasPdf: true }]);
  const click = (action, resource = "1") => {
    const target = { dataset: { action, resource }, closest: () => target };
    return events.click({ target });
  };
  return {
    view, events, windowEvents, calls, imports, toasts, bodyClasses, dialog, document, opener,
    markup: () => markup, click, disposed: () => disposed,
    respond: (handler) => { respond = handler; },
  };
}

test("customers see the exact accessible disclaimer before any full PDF viewer is created", async () => {
  for (const purchased of [true, false]) {
    const f = fixture({ purchased });
    await f.view.openViewer(1);
    assert.match(f.markup(), /This material is licensed to IGCSE Library Hub\. Sharing or redistribution is strictly prohibited\./);
    assert.doesNotMatch(f.markup(), /personal use|pdf-viewer|data-pdf-action/);
    assert.match(f.markup(), /data-action="close-modal">Cancel<\/button>/);
    assert.match(f.markup(), /I understand — View material/);
    assert.equal(f.dialog.attributes["aria-labelledby"], "material-disclaimer-title");
    assert.equal(f.dialog.attributes["aria-describedby"], "material-disclaimer-message");
    assert.equal(f.bodyClasses.has("modal-open"), true);
    assert.deepEqual(f.calls, ["/api/materials/1/viewer"]);
    assert.equal(f.imports.length, 0);
  }
});

test("acceptance rechecks access, opens the printable full viewer, and is never remembered for the next opening", async () => {
  const f = fixture();
  await f.click("open-viewer");
  await f.click("accept-material-disclaimer");
  assert.equal(f.calls.length, 2);
  assert.equal(f.imports.length, 1);
  assert.equal(f.imports[0].initialMetadata.accessMode, "full");
  assert.match(f.markup(), /data-access-mode="full"/);
  assert.match(f.markup(), /data-pdf-action="print" aria-label="Print material"/);
  await f.click("close-modal");
  assert.equal(f.disposed(), 1);
  assert.equal(f.document.activeElement, f.opener);
  await f.click("open-viewer");
  assert.match(f.markup(), /material-disclaimer-message/);
  assert.equal(f.imports.length, 1);
});

test("Cancel, Escape and navigation dismiss without opening a PDF or leaving a reusable acceptance", async () => {
  for (const dismiss of [
    async (f) => f.click("close-modal"),
    async (f) => f.events.keydown({ key: "Escape" }),
    async (f) => f.windowEvents.hashchange(),
  ]) {
    const f = fixture();
    await f.click("open-viewer");
    await dismiss(f);
    assert.equal(f.markup(), "");
    assert.equal(f.document.activeElement, f.opener);
    assert.equal(f.bodyClasses.has("modal-open"), false);
    await f.click("accept-material-disclaimer");
    assert.equal(f.calls.length, 1);
    assert.equal(f.imports.length, 0);
  }
});

test("sample viewing stays direct for visitors and customers, and staff previews do not get the customer disclaimer", async () => {
  for (const options of [
    { role: null, accessMode: "sample" },
    { role: "customer", accessMode: "sample" },
    { role: "admin", accessMode: "full" },
    { role: "tutor", accessMode: "full" },
  ]) {
    const f = fixture(options);
    await f.click("open-viewer");
    assert.equal(f.imports.length, 1);
    assert.doesNotMatch(f.markup(), /material-disclaimer-message/);
    assert.match(f.markup(), /data-pdf-action="print"/);
    if (options.accessMode === "sample") assert.match(f.markup(), /Print sample/);
  }
});

test("the server's access mode decides whether to show the disclaimer, not the client's chapter list", async () => {
  const f = fixture({ accessMode: "sample" });
  f.view.state.chapters.resourceIds = [1];
  await f.click("open-viewer");
  assert.match(f.markup(), /data-access-mode="sample"/);
  assert.equal(f.imports.length, 1);
  assert.doesNotMatch(f.markup(), /material-disclaimer-message/);
});

test("access that expires while the disclaimer is open falls back to the existing sample viewer", async () => {
  const f = fixture();
  await f.click("open-viewer");
  f.respond(async () => ({ accessMode: "sample", pageCount: 3 }));
  await f.click("accept-material-disclaimer");
  assert.equal(f.imports.length, 1);
  assert.match(f.markup(), /data-access-mode="sample"/);
  assert.match(f.markup(), /Print sample/);
  assert.doesNotMatch(f.markup(), /aria-label="Print material"/);
});

test("a missing PDF or access error after acceptance never creates the viewer", async () => {
  const f = fixture();
  await f.click("open-viewer");
  f.respond(async () => { throw new Error("The material is no longer available."); });
  await f.click("accept-material-disclaimer");
  assert.equal(f.imports.length, 0);
  assert.equal(f.markup(), "");
  assert.deepEqual(f.toasts, ["The material is no longer available."]);
});

test("acceptance cannot be reused for another resource or another signed-in customer", async () => {
  const f = fixture();
  await f.click("open-viewer");
  await f.click("accept-material-disclaimer", "2");
  assert.equal(f.calls.length, 1);
  f.view.state.user.id = "another-fixture-customer";
  await f.click("accept-material-disclaimer");
  assert.equal(f.calls.length, 1);
  assert.equal(f.imports.length, 0);
});

test("double-clicking accept opens the viewer once, and another modal cancels an outstanding viewer request", async () => {
  const f = fixture();
  await f.click("open-viewer");
  await Promise.all([f.click("accept-material-disclaimer"), f.click("accept-material-disclaimer")]);
  assert.equal(f.imports.length, 1);
  assert.equal(f.calls.length, 2);
  f.view.closeModal();
  let finish;
  f.respond(() => new Promise((resolve) => { finish = resolve; }));
  const request = f.click("open-viewer");
  f.view.openModal("<p>Another dialog</p>");
  finish({ accessMode: "full", pageCount: 3 });
  await request;
  assert.match(f.markup(), /Another dialog/);
  assert.doesNotMatch(f.markup(), /material-disclaimer-message/);
});
