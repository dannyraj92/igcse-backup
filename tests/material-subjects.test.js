require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const vm = require("node:vm");
const validation = require("../site-validation");
const { createStore, createAppServer } = require("../server");

async function fixture(context) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-material-subjects-"));
  const dbPath = path.join(directory, "db.json"), storagePath = path.join(directory, "pdfs");
  const store = createStore(dbPath, storagePath);
  const server = createAppServer({ dbPath, storagePath, emailWorker: false });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (route, method = "GET", body, cookie = "", origin) => fetch(base + route, {
    method, headers: { ...(body ? { "Content-Type": "application/json" } : {}),
      ...(cookie ? { Cookie: cookie } : {}), ...(origin ? { Origin: origin } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const login = async (owner) => (await request("/api/auth/login", "POST", {
    email: process.env[owner ? "STAGING_ADMIN_EMAIL" : "STAGING_CUSTOMER_EMAIL"],
    password: process.env[owner ? "STAGING_ADMIN_PASSWORD" : "STAGING_CUSTOMER_PASSWORD"],
  })).headers.get("set-cookie").split(";")[0];
  return { store, dbPath, storagePath, request, owner: await login(true), customer: await login(false) };
}

function ui(hash = "#/materials?stage=KS3") {
  const handlers = {}, toasts = [], renders = [], focusCalls = [];
  const location = { hash };
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8").replace(/\nbootstrap\(\);\s*$/, "");
  const sandbox = {
    module: { exports: {} }, URLSearchParams, location,
    history: { state: {}, replaceState(state, title, url) { location.hash = url; } },
    document: { querySelector: (selector) => ({ focus() { focusCalls.push(selector); }, setSelectionRange() {} }), activeElement: null,
      addEventListener(name, callback) { (handlers[name] ||= []).push(callback); } },
    window: { SiteValidation: validation, addEventListener() {} },
    requestAnimationFrame: (callback) => callback(),
    qaToast: (text) => toasts.push(text), qaRender: (options) => renders.push(options),
  };
  vm.runInNewContext(`${source}
    materialSubjects = window.SiteValidation.defaultMaterialSubjects();
    resources = materialSubjects.flatMap((subject, index) => ["KS3", "KS4"].map((stage, position) => ({
      id: index * 2 + position + 1, subject: subject.name, stage,
      title: stage + " " + subject.name + " material", year: stage === "KS3" ? "Year 7" : "Year 10",
      type: "Worksheet", topic: "Practice", description: "Subject practice.", answers: true, hasPdf: false, published: false
    })));
    render = (options) => qaRender(options); showToast = (text) => qaToast(text);
    module.exports = { state, renderMaterials, renderMaterialSubjectSettings,
      materialSubjectGroupDraft, addMaterialSubjectToGroup, removeMaterialSubjectFromGroup, saveMaterialSubjectGroup,
      renderOwnerMaterialFilters, materialList, filteredOwnerMaterials,
      renderOwnerMaterials, renderAdminSection, changeOwnerMaterialsTab,
      getRoute, settings: materialSubjects, setApi(fn) { api = fn; },
      setConfig(value) { materialSubjects = value; }, getResources() { return resources; },
      setResources(value) { resources = value; }, loadCatalog };
  `, sandbox);
  const view = sandbox.module.exports;
  const render = () => view.renderMaterials(view.getRoute().params);
  const change = async (key, value) => {
    for (const handler of handlers.change || []) await handler({ target: {
      dataset: { filter: key }, value, matches: (selector) => selector === "[data-filter]",
    } });
  };
  const adminChange = async (key, value, name = "change") => {
    for (const handler of handlers[name] || []) await handler({ target: {
      dataset: { adminMaterialFilter: key }, value,
      matches: (selector) => selector === "[data-admin-material-filter]" ||
        (key === "query" && selector === "[data-admin-material-filter='query']"),
    } });
  };
  const clearOwnerFilters = async () => {
    for (const handler of handlers.click || []) await handler({ target: {
      closest: () => ({ dataset: { action: "clear-admin-material-filters" } }),
    } });
  };
  const clickTab = async (tab) => {
    for (const handler of handlers.click || []) await handler({ target: {
      closest: () => ({ dataset: { action: "admin-material-tab", tab } }),
    } });
  };
  const clickSection = async (section) => {
    for (const handler of handlers.click || []) await handler({ target: {
      closest: () => ({ dataset: { action: "admin-section", section } }),
    } });
  };
  const discardGroup = async (year) => {
    for (const handler of handlers.click || []) await handler({ target: {
      closest: () => ({ dataset: { action: "discard-material-subject-group", year } }),
    } });
  };
  const tabKey = async (key, tab) => {
    let prevented = false;
    for (const handler of handlers.keydown || []) await handler({
      key, target: { dataset: { tab }, matches: (selector) => selector === "[data-action='admin-material-tab']" },
      preventDefault() { prevented = true; },
    });
    return prevented;
  };
  return { view, render, change, adminChange, clearOwnerFilters, clickTab, clickSection, discardGroup, tabKey, focusCalls, location, toasts, renders, sandbox };
}

function options(markup) {
  return markup.match(/<select[^>]+id="filter-subject"[^>]*>([\s\S]*?)<\/select>/)[1];
}

test("default stage subjects and KS4 codes match the requested lists", () => {
  const settings = validation.defaultMaterialSubjects();
  assert.deepEqual(settings.filter((item) => item.enabled.KS3).map((item) => item.name), ["Mathematics", "Science"]);
  assert.deepEqual(settings.filter((item) => item.enabled.KS4).map((item) => validation.materialSubjectLabel(item, "KS4")), [
    "Mathematics (0580)", "Additional Mathematics (0606)", "Physics (0625)", "Biology (0610)", "Chemistry (0620)",
  ]);
  assert.equal(validation.materialSubjectLabel(settings[0], "KS3"), "Mathematics");
  assert.equal(validation.materialSubjectEnabled(settings, { stage: "KS3", subject: "Physics" }), false);
  assert.equal(validation.materialSubjectEnabled(settings, { stage: "KS4", subject: " Mathematics (0580) " }), true);
  assert.notEqual(validation.defaultMaterialSubjects()[0], settings[0]);
});

test("migration adds disabled legacy subjects and preserves all existing data and saved stage choices", async (context) => {
  const f = await fixture(context);
  f.store.update((database) => {
    delete database.materialSubjects;
    database.resources[0].subject = "Computer Science";
    database.subjects.push({ id: "economics", name: "Economics", published: false });
  });
  const before = f.store.read(), after = createStore(f.dbPath, f.storagePath).read();
  for (const [key, value] of Object.entries(before)) assert.deepEqual(after[key], value, key);
  for (const name of ["Computer Science", "Economics"]) {
    assert.deepEqual(validation.findMaterialSubject(after.materialSubjects, name).enabled, { KS3: false, KS4: false });
  }
  f.store.update((database) => { database.materialSubjects.find((item) => item.id === "physics").enabled.KS3 = true; });
  const configured = f.store.read();
  assert.deepEqual(createStore(f.dbPath, f.storagePath).read(), configured);
});

test("subject availability is owner-only, CSRF protected and rejects invalid or additional fields", async (context) => {
  const f = await fixture(context), route = "/api/admin/material-subjects/physics";
  const before = f.store.read();
  assert.equal((await f.request(route, "PUT", { stage: "KS3", enabled: true })).status, 401);
  assert.equal((await f.request(route, "PUT", { stage: "KS3", enabled: true }, f.customer)).status, 403);
  f.store.update((database) => { database.users.find((item) => item.role === "customer").role = "tutor"; });
  assert.equal((await f.request(route, "PUT", { stage: "KS3", enabled: true }, f.customer)).status, 403);
  f.store.update((database) => { database.users.find((item) => item.role === "tutor").role = "customer"; });
  assert.equal((await f.request(route, "PUT", { stage: "KS3", enabled: true }, f.owner, "https://other.example.test")).status, 403);
  for (const body of [{}, { stage: "KS3" }, { enabled: true }, { stage: "KS5", enabled: true },
    { stage: "KS3", enabled: "false" }, { stage: "KS3", enabled: null },
    { stage: "KS3", enabled: true, name: "Injected name" }]) {
    assert.equal((await f.request(route, "PUT", body, f.owner)).status, 400);
  }
  assert.equal((await f.request("/api/admin/material-subjects/unknown", "PUT", { stage: "KS3", enabled: true }, f.owner)).status, 404);
  assert.deepEqual(f.store.read(), before);
});

test("stage switches persist independently without changing files, publication, payments or other content", async (context) => {
  const f = await fixture(context), before = f.store.read();
  for (const [stage, enabled] of [["KS3", true], ["KS4", false]]) {
    assert.equal((await f.request("/api/admin/material-subjects/physics", "PUT", { stage, enabled }, f.owner)).status, 200);
  }
  const after = f.store.read();
  assert.deepEqual(after.materialSubjects.find((item) => item.id === "physics").enabled, { KS3: true, KS4: false });
  for (const [key, value] of Object.entries(before)) if (!["materialSubjects", "activity"].includes(key)) assert.deepEqual(after[key], value, key);
  const catalog = await (await f.request("/api/catalog")).json();
  assert.deepEqual(catalog.materialSubjects, after.materialSubjects);
  // Availability is a browse setting, not a subscription revocation or PDF deletion.
  assert.equal(catalog.resources.length, before.resources.filter((item) => item.published).length);
  const owner = await (await f.request("/api/admin/data", "GET", undefined, f.owner)).json();
  assert.deepEqual(owner.materialSubjects, after.materialSubjects);
  assert.deepEqual(createStore(f.dbPath, f.storagePath).read(), after);
});

test("new custom subject names become disabled material settings without enabling themselves", async (context) => {
  const f = await fixture(context);
  assert.equal((await f.request("/api/admin/subjects", "POST", {
    name: "Economics", symbol: "E", description: "Economics notes", status: "available", published: true,
  }, f.owner)).status, 201);
  assert.deepEqual(validation.findMaterialSubject(f.store.read().materialSubjects, "Economics").enabled, { KS3: false, KS4: false });
  const resource = f.store.read().resources[0];
  assert.equal((await f.request(`/api/admin/materials/${resource.id}`, "PUT", { subject: "Computer Science" }, f.owner)).status, 200);
  assert.deepEqual(validation.findMaterialSubject(f.store.read().materialSubjects, "Computer Science").enabled, { KS3: false, KS4: false });
});

test("material lists and filters show only enabled subjects, preserve names and show the KS4 codes", async () => {
  const f = ui();
  assert.match(f.render(), /<h2>2 resources<\/h2>/);
  assert.match(options(f.render()), />Mathematics<\/option>/);
  assert.match(options(f.render()), />Science<\/option>/);
  assert.doesNotMatch(options(f.render()), /Physics|Biology|Chemistry|Additional/);
  assert.doesNotMatch(f.render(), /KS3 Physics material/);
  await f.change("stage", "KS4");
  assert.match(f.render(), /<h2>5 resources<\/h2>/);
  for (const [name, code] of [["Mathematics", "0580"], ["Additional Mathematics", "0606"], ["Physics", "0625"], ["Biology", "0610"], ["Chemistry", "0620"]]) {
    assert.ok(options(f.render()).includes(`value="${name}" >${name} (${code})</option>`));
  }
  assert.doesNotMatch(options(f.render()), />Science<\/option>/);
  assert.doesNotMatch(f.render(), /KS4 Science material/);
  await f.change("subject", "Physics");
  assert.match(f.render(), /<h2>1 resource<\/h2>/);
  await f.change("stage", "KS3");
  assert.equal(f.view.state.filters.subject, "");
  assert.equal(f.view.getRoute().params.has("subject"), false);
  assert.match(f.render(), /<h2>2 resources<\/h2>/);
  f.location.hash = "#/materials?stage=KS3&subject=Physics";
  assert.match(f.render(), /<h2>0 resources<\/h2>/);
  assert.doesNotMatch(f.render(), /KS3 Physics material/);
  f.location.hash = "#/materials";
  assert.match(f.render(), /<h2>7 resources<\/h2>/);
  f.view.settings.find((item) => item.id === "physics").enabled.KS3 = true;
  f.view.settings.find((item) => item.id === "physics").enabledYears["Year 7"] = true;
  f.location.hash = "#/materials?stage=KS3";
  assert.match(f.render(), /<h2>3 resources<\/h2>/);
});

test("owner subject lists edit drafts only, save one year and block duplicate saves", async () => {
  const f = ui("#/admin");
  f.view.state.user = { id: "owner", role: "admin" };
  f.view.state.adminData = { materialSubjects: f.view.settings };
  const markup = f.view.renderMaterialSubjectSettings(f.view.state.adminData);
  assert.match(markup, /aria-label="Save changes for KS3, Year 7"/);
  assert.match(markup, /aria-label="Remove Physics from KS4, Year 11"/);
  assert.equal((markup.match(/data-action="save-material-subject-group"/g) || []).length, 5);
  assert.match(markup, /Biology \(0610\)/);
  f.view.addMaterialSubjectToGroup("Year 7", "Physics");
  f.view.addMaterialSubjectToGroup("Year 7", "  Economics  ", "0455");
  f.view.removeMaterialSubjectFromGroup("Year 7", 0);
  assert.equal(f.view.settings.find((item) => item.id === "physics").enabledYears["Year 7"], false);
  assert.match(f.view.renderMaterialSubjectSettings(f.view.state.adminData), /Unsaved changes/);
  assert.throws(() => f.view.addMaterialSubjectToGroup("Year 7", "physics"), /already/);
  let release, calls = 0;
  f.view.setApi((route, options) => {
    calls++;
    assert.equal(route, "/api/admin/material-subject-groups");
    assert.deepEqual(JSON.parse(options.body), { stage: "KS3", year: "Year 7",
      subjects: [{ name: "Science", code: "" }, { name: "Physics", code: "0625" }, { name: "Economics", code: "0455" }],
      baseIds: ["mathematics", "science"] });
    return new Promise((resolve) => { release = resolve; });
  });
  const first = f.view.saveMaterialSubjectGroup("Year 7");
  assert.equal(f.view.state.materialSubjectDrafts["Year 7"].saving, true);
  await f.view.saveMaterialSubjectGroup("Year 7");
  assert.equal(calls, 1);
  const updated = JSON.parse(JSON.stringify(f.view.settings));
  updated.find((item) => item.id === "physics").enabledYears["Year 7"] = true;
  updated.find((item) => item.id === "mathematics").enabledYears["Year 7"] = false;
  release({ materialSubjects: updated });
  await first;
  assert.equal(f.view.state.adminData.materialSubjects.find((item) => item.id === "physics").enabledYears["Year 7"], true);
  assert.equal(f.view.state.adminData.materialSubjects.find((item) => item.id === "physics").enabledYears["Year 8"], false);
  assert.match(f.toasts[0], /Subjects saved for KS3, Year 7/);
  assert.equal(f.renders[0].preserveScroll, true);
  const unsafe = { ...validation.defaultMaterialSubjects()[0], name: 'Tutor"><script>alert(1)</script>' };
  assert.doesNotMatch(f.view.renderMaterialSubjectSettings({ materialSubjects: [unsafe] }), /<script>/);
});

test("failed or late availability responses never change another account's dashboard", async () => {
  for (const late of [false, true]) {
    const f = ui("#/admin"), before = JSON.stringify(f.view.settings);
    f.view.state.user = { id: "owner", role: "admin" };
    f.view.state.adminData = { materialSubjects: f.view.settings };
    f.view.addMaterialSubjectToGroup("Year 7", "Physics");
    let release;
    f.view.setApi(() => new Promise((resolve, reject) => { release = late ? resolve : reject; }));
    const pending = f.view.saveMaterialSubjectGroup("Year 7");
    if (late) {
      f.view.state.user = { id: "customer", role: "customer" };
      f.view.state.adminData = null;
      release({ materialSubjects: [] });
    } else release(new Error("Save failed"));
    await pending;
    assert.equal(JSON.stringify(f.view.settings), before);
    assert.equal(f.view.state.materialSubjectDrafts["Year 7"].saving, false);
    assert.equal(f.view.state.materialSubjectDrafts["Year 7"].subjects.length, 3);
    if (late) assert.equal(f.toasts.length, 0);
    else assert.equal(f.toasts[0], "Save failed");
  }
});

test("old stage settings migrate into each year without changing other data or resetting later choices", async (context) => {
  const f = await fixture(context);
  f.store.update((database) => {
    for (const subject of database.materialSubjects) delete subject.enabledYears;
    database.materialSubjects.find((item) => item.id === "physics").enabled = { KS3: true, KS4: false };
  });
  const before = f.store.read(), after = createStore(f.dbPath, f.storagePath).read();
  for (const [key, value] of Object.entries(before)) {
    if (key !== "materialSubjects") assert.deepEqual(after[key], value, key);
  }
  for (const subject of after.materialSubjects) {
    const previous = before.materialSubjects.find((item) => item.id === subject.id);
    const { enabledYears, ...rest } = subject;
    assert.deepEqual(rest, previous);
    for (const year of validation.materialYears()) assert.equal(enabledYears[year], previous.enabled[validation.materialStageForYear(year)]);
  }
  f.store.update((database) => {
    database.materialSubjects.find((item) => item.id === "physics").enabledYears["Year 8"] = false;
  });
  const configured = f.store.read();
  assert.deepEqual(createStore(f.dbPath, f.storagePath).read(), configured);
});

test("year switches persist independently, validate stage/year pairs and keep all other records intact", async (context) => {
  const f = await fixture(context), route = "/api/admin/material-subjects/physics";
  const before = f.store.read();
  for (const body of [
    { stage: "KS3", year: "Year 10", enabled: true },
    { stage: "KS4", year: "Year 7", enabled: true },
    { stage: "KS4", year: "Year 12", enabled: true },
    { stage: "KS4", year: "", enabled: true },
    { stage: "KS4", year: null, enabled: true },
    { stage: "KS4", year: 11, enabled: true },
    { stage: "KS4", year: "Year 11", enabled: true, enabledYears: {} },
  ]) assert.equal((await f.request(route, "PUT", body, f.owner)).status, 400);
  const body = { stage: "KS4", year: "Year 11", enabled: false };
  assert.equal((await f.request(route, "PUT", body)).status, 401);
  assert.equal((await f.request(route, "PUT", body, f.customer)).status, 403);
  assert.equal((await f.request(route, "PUT", body, f.owner, "https://other.example.test")).status, 403);
  assert.deepEqual(f.store.read(), before);
  assert.equal((await f.request(route, "PUT", body, f.owner)).status, 200);
  const after = f.store.read(), physics = after.materialSubjects.find((item) => item.id === "physics");
  assert.equal(physics.enabledYears["Year 10"], true);
  assert.equal(physics.enabledYears["Year 11"], false);
  assert.equal(physics.enabledYears["Year 7"], false);
  assert.equal(physics.enabled.KS4, true);
  for (const [key, value] of Object.entries(before)) if (!["materialSubjects", "activity"].includes(key)) assert.deepEqual(after[key], value, key);
  assert.deepEqual(createStore(f.dbPath, f.storagePath).read(), after);
  const repeated = await f.request(route, "PUT", body, f.owner);
  assert.equal(repeated.status, 200);
  assert.deepEqual(f.store.read(), after);
  const catalog = await (await f.request("/api/catalog")).json();
  assert.deepEqual(catalog.materialSubjects, after.materialSubjects);
});

test("customer subject options follow year choices and All never reveals hidden-year resources", async () => {
  const f = ui("#/materials?stage=KS4&year=Year+10&subject=Physics");
  const physics = f.view.settings.find((item) => item.id === "physics");
  physics.enabledYears["Year 11"] = false;
  const items = f.view.getResources();
  f.view.setResources([...items, { ...items.find((item) => item.subject === "Physics" && item.stage === "KS4"),
    id: 99, year: "Year 11", title: "Year 11 Physics hidden resource" }]);
  assert.match(options(f.render()), /Physics \(0625\)/);
  await f.change("year", "Year 11");
  assert.equal(f.view.state.filters.subject, "");
  assert.equal(f.view.getRoute().params.has("subject"), false);
  assert.doesNotMatch(options(f.render()), /Physics/);
  assert.doesNotMatch(f.render(), /Year 11 Physics hidden resource/);
  await f.change("year", "");
  assert.match(options(f.render()), /Physics \(0625\)/);
  assert.doesNotMatch(f.render(), /Year 11 Physics hidden resource/);
  f.location.hash = "#/materials?year=Year+11";
  assert.doesNotMatch(options(f.render()), /Physics/);
  physics.enabledYears["Year 10"] = false;
  f.location.hash = "#/materials?stage=KS4";
  assert.doesNotMatch(options(f.render()), /Physics/);
  assert.doesNotMatch(f.render(), /KS4 Physics material/);
  assert.equal(validation.materialSubjectAvailable(physics, "KS3", "Year 10"), false);
});

test("owner filters include hidden and unpublished materials, persist during saves and never change customer visibility", async () => {
  const f = ui("#/admin");
  f.view.state.user = { id: "owner", role: "admin" };
  const data = { resources: f.view.getResources(), materialSubjects: f.view.settings };
  const before = JSON.stringify(f.view.settings);
  f.view.state.adminData = data;
  f.view.state.filters = { stage: "KS4", year: "Year 11", subject: "", query: "" };
  await f.adminChange("stage", "KS3");
  await f.adminChange("year", "Year 7");
  await f.adminChange("subject", "Physics");
  await f.adminChange("query", "practice", "input");
  assert.equal(f.view.filteredOwnerMaterials(data).length, 1);
  assert.match(f.view.materialList(data, { ownerFiltered: true }), /KS3 Physics material/);
  assert.match(f.view.materialList(data, { ownerFiltered: true }), /Unpublished/);
  assert.match(f.view.renderOwnerMaterialFilters(data), /value="Physics" selected/);
  assert.equal((f.view.renderMaterialSubjectSettings(data).match(/data-action="save-material-subject-group"/g) || []).length, 1);
  assert.doesNotMatch(f.view.renderMaterialSubjectSettings(data), /Remove Physics from KS3/);
  assert.equal(JSON.stringify(f.view.settings), before);
  assert.equal(f.view.state.filters.stage, "KS4");
  assert.equal(f.view.state.filters.year, "Year 11");
  await f.adminChange("query", '"><script>', "input");
  assert.match(f.view.renderOwnerMaterialFilters(data), /&quot;&gt;&lt;script&gt;/);
  assert.doesNotMatch(f.view.renderOwnerMaterialFilters(data), /<script>/);
  await f.adminChange("query", "", "input");
  await f.adminChange("stage", "KS4");
  assert.equal(f.view.state.adminMaterialFilters.year, "");
  assert.equal((f.view.renderMaterialSubjectSettings(data).match(/data-action="save-material-subject-group"/g) || []).length, 2);
  assert.equal(f.location.hash, "#/admin");
  await f.clearOwnerFilters();
  assert.equal(f.view.filteredOwnerMaterials(data).length, data.resources.length);
  assert.equal(JSON.stringify(f.view.settings), before);
  assert.ok(f.renders.every((item) => item.preserveScroll));
});

test("owner Materials has linked accessible tabs and only the selected section renders its content", async () => {
  const f = ui("#/admin");
  f.view.state.user = { id: "owner", role: "admin" };
  f.view.state.adminSection = "materials";
  f.view.state.adminData = { resources: f.view.getResources(), materialSubjects: f.view.settings };
  let markup = f.view.renderAdminSection("materials");
  assert.equal((markup.match(/role="tab"/g) || []).length, 2);
  assert.ok(markup.indexOf('id="owner-material-tab-learning"') < markup.indexOf('id="owner-material-tab-subjects"'));
  assert.match(markup, /id="owner-material-tab-learning" aria-controls="owner-material-panel-learning"\s+aria-selected="true" tabindex="0"/);
  assert.match(markup, /<h2>Materials filters<\/h2>/);
  await f.clickTab("subjects");
  markup = f.view.renderAdminSection("materials");
  assert.doesNotMatch(markup, /aria-label="Owner material filters"|<h2>Materials filters<\/h2>/);
  assert.match(markup, /role="tablist" aria-label="Materials sections"/);
  assert.match(markup, /id="owner-material-tab-subjects" aria-controls="owner-material-panel-subjects"\s+aria-selected="true" tabindex="0"/);
  assert.match(markup, /id="owner-material-panel-subjects" role="tabpanel"\s+aria-labelledby="owner-material-tab-subjects"/);
  assert.match(markup, /<h2>Subjects customers see<\/h2>/);
  assert.doesNotMatch(markup, /<h2>Learning materials<\/h2>|data-action="add-material"/);
  assert.match(markup, /id="owner-material-panel-learning" role="tabpanel"[^>]+hidden/);
  await f.clickTab("learning");
  markup = f.view.renderAdminSection("materials");
  assert.equal((markup.match(/aria-label="Owner material filters"/g) || []).length, 1);
  assert.match(markup, /<h2>Materials filters<\/h2>/);
  assert.match(markup, /id="owner-material-tab-learning" aria-controls="owner-material-panel-learning"\s+aria-selected="true" tabindex="0"/);
  assert.match(markup, /<h2>Learning materials<\/h2>/);
  assert.match(markup, /data-action="add-material"/);
  assert.match(markup, /data-action="edit-material"/);
  assert.match(markup, /data-action="toggle-material-publication"/);
  assert.doesNotMatch(markup, /<h2>Subjects customers see<\/h2>|data-action="toggle-material-subject"/);
  assert.match(markup, /id="owner-material-panel-subjects" role="tabpanel"[^>]+hidden/);
  assert.equal(f.focusCalls.at(-1), "#owner-material-tab-learning");
});

test("switching Materials tabs preserves filters, data and the active tab across rerenders without requests", async () => {
  const f = ui("#/admin");
  f.view.state.user = { id: "owner", role: "admin" };
  f.view.state.adminSection = "materials";
  const data = { resources: f.view.getResources(), materialSubjects: f.view.settings };
  f.view.state.adminData = data;
  f.view.setApi(() => { throw new Error("Tab changes must not make API requests"); });
  await f.adminChange("stage", "KS3");
  await f.adminChange("year", "Year 7");
  await f.adminChange("subject", "Physics");
  await f.adminChange("query", "practice", "input");
  const before = JSON.stringify(data), filters = JSON.stringify(f.view.state.adminMaterialFilters);
  await f.clickTab("learning");
  assert.match(f.view.renderOwnerMaterials(data), /1 of 12 materials/);
  assert.match(f.view.renderOwnerMaterials(data), /KS3 Physics material/);
  f.view.renderOwnerMaterials(data);
  assert.equal(f.view.state.adminMaterialsTab, "learning");
  await f.clickTab("subjects");
  assert.equal((f.view.renderOwnerMaterials(data).match(/data-action="save-material-subject-group"/g) || []).length, 5);
  assert.doesNotMatch(f.view.renderOwnerMaterials(data), /<h2>Materials filters<\/h2>|data-admin-material-filter/);
  assert.equal(JSON.stringify(data), before);
  assert.equal(JSON.stringify(f.view.state.adminMaterialFilters), filters);
  assert.equal(f.location.hash, "#/admin");
  assert.ok(f.renders.every((item) => item.preserveScroll));
  await f.clickTab("learning");
  await f.clearOwnerFilters();
  assert.equal(f.view.state.adminMaterialsTab, "learning");
  assert.match(f.view.renderOwnerMaterials(data), /12 of 12 materials/);
  for (const role of ["customer", "tutor", undefined]) {
    f.view.state.user = role ? { id: role, role } : null;
    await f.clickTab("subjects");
    assert.equal(f.view.state.adminMaterialsTab, "learning");
  }
  f.view.state.user = { id: "owner", role: "admin" };
  await f.clickTab('"><script>');
  assert.equal(f.view.state.adminMaterialsTab, "learning");
  f.view.state.adminSection = "plans";
  await f.clickTab("subjects");
  assert.equal(f.view.state.adminMaterialsTab, "learning");
});

test("Materials tabs support arrow keys and Home/End with roving focus", async () => {
  const f = ui("#/admin");
  f.view.state.user = { id: "owner", role: "admin" };
  f.view.state.adminSection = "materials";
  for (const [key, target, expected] of [
    ["ArrowRight", "subjects", "learning"],
    ["ArrowRight", "learning", "subjects"],
    ["ArrowLeft", "subjects", "learning"],
    ["ArrowLeft", "learning", "subjects"],
    ["End", "learning", "subjects"],
    ["Home", "subjects", "learning"],
  ]) {
    assert.equal(await f.tabKey(key, target), true);
    assert.equal(f.view.state.adminMaterialsTab, expected);
    assert.equal(f.focusCalls.at(-1), `#owner-material-tab-${expected}`);
  }
  assert.equal(await f.tabKey("Enter", "subjects"), false);
  f.view.state.user = { id: "customer", role: "customer" };
  assert.equal(await f.tabKey("ArrowRight", "subjects"), false);
  assert.equal(f.view.state.adminMaterialsTab, "learning");
});

test("clicking Materials always opens Learning materials first and preserves drafts when changing tabs", async () => {
  const f = ui("#/admin");
  f.view.state.user = { id: "owner", role: "admin" };
  f.view.state.adminSection = "materials";
  f.view.state.adminData = { resources: f.view.getResources(), materialSubjects: f.view.settings };
  f.view.addMaterialSubjectToGroup("Year 7", "Economics", "0455");
  await f.clickTab("subjects");
  await f.clickTab("learning");
  await f.clickTab("subjects");
  assert.match(f.view.renderOwnerMaterials(f.view.state.adminData), /Economics/);
  await f.clickSection("overview");
  await f.clickSection("materials");
  assert.equal(f.view.state.adminMaterialsTab, "learning");
  assert.equal(f.view.state.materialSubjectDrafts["Year 7"].subjects.length, 3);
  await f.discardGroup("Year 7");
  assert.equal(f.view.materialSubjectGroupDraft(f.view.state.adminData, "Year 7").subjects.length, 2);
});

test("subject group saves add and remove subjects atomically for one year without deleting files or other records", async (context) => {
  const f = await fixture(context), before = f.store.read();
  const route = "/api/admin/material-subject-groups";
  const body = { stage: "KS3", year: "Year 7", baseIds: ["mathematics", "science"],
    subjects: [{ name: "Physics", code: "" }, { name: "Economics", code: "0455" }] };
  for (const [cookie, status] of [["", 401], [f.customer, 403]]) {
    assert.equal((await f.request(route, "PUT", body, cookie)).status, status);
  }
  assert.equal((await f.request(route, "PUT", body, f.owner, "https://unrelated.example")).status, 403);
  assert.equal((await f.request(route, "PUT", body, f.owner)).status, 200);
  const after = f.store.read();
  assert.equal(validation.findMaterialSubject(after.materialSubjects, "Mathematics").enabledYears["Year 7"], false);
  assert.equal(validation.findMaterialSubject(after.materialSubjects, "Mathematics").enabledYears["Year 8"], true);
  assert.equal(validation.findMaterialSubject(after.materialSubjects, "Physics").enabledYears["Year 7"], true);
  assert.equal(validation.findMaterialSubject(after.materialSubjects, "Physics").enabledYears["Year 8"], false);
  const economics = validation.findMaterialSubject(after.materialSubjects, "Economics");
  assert.equal(economics.code, "0455");
  assert.equal(economics.enabledYears["Year 7"], true);
  assert.equal(economics.enabledYears["Year 10"], false);
  for (const [key, value] of Object.entries(before)) if (!["materialSubjects", "activity"].includes(key)) assert.deepEqual(after[key], value, key);
  assert.equal((await f.request(route, "PUT", body, f.owner)).status, 409);
  assert.deepEqual(f.store.read(), after);
  const clear = { stage: "KS3", year: "Year 7", subjects: [], baseIds: ["physics", economics.id] };
  assert.equal((await f.request(route, "PUT", clear, f.owner)).status, 200);
  const saved = f.store.read();
  assert.equal(saved.materialSubjects.some((subject) => subject.enabledYears["Year 7"]), false);
  assert.ok(saved.materialSubjects.find((subject) => subject.id === economics.id));
  assert.deepEqual(createStore(f.dbPath, f.storagePath).read().materialSubjects, saved.materialSubjects);
});

test("subject group input rejects invalid names, codes, duplicates, unknown fields and stale/forged references without writes", async (context) => {
  const f = await fixture(context), before = f.store.read();
  const good = { stage: "KS3", year: "Year 7", baseIds: ["mathematics", "science"], subjects: [{ name: "History", code: "" }] };
  for (const body of [
    { ...good, year: "Year 10" }, { ...good, arbitrary: true }, { ...good, subjects: null },
    { ...good, subjects: [{ name: "<script>", code: "" }] },
    { ...good, subjects: [{ name: "123", code: "" }] },
    { ...good, subjects: [{ name: "History", code: "x455" }] },
    { ...good, subjects: [{ name: "History", code: 455 }] },
    { ...good, subjects: [{ name: "History", code: "", published: true }] },
    { ...good, subjects: [{ name: "History" }, { name: "history" }] },
    { ...good, subjects: [{ name: "Physics", code: "9999" }] },
    { ...good, subjects: [{ name: "Physics" }, { name: "Physics (0625)" }] },
    { ...good, baseIds: ["mathematics", "science", "science"] },
    { ...good, subjects: Array.from({ length: 101 }, (_, i) => ({ name: `Subject ${i}` })) },
  ]) {
    assert.equal((await f.request("/api/admin/material-subject-groups", "PUT", body, f.owner)).status, 400);
    assert.deepEqual(f.store.read(), before);
  }
  assert.equal((await f.request("/api/admin/material-subject-groups", "PUT", { ...good, baseIds: [] }, f.owner)).status, 409);
  assert.deepEqual(f.store.read(), before);
});
