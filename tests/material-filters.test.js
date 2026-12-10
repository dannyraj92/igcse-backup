const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function ui(hash = "#/materials?stage=KS3") {
  const events = {};
  const windowEvents = {};
  const renders = [];
  const historyCalls = [];
  const focusCalls = [];
  const location = { hash };
  const historyState = { retained: true };
  let markup = "";
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8")
    .replace(/\nbootstrap\(\);\s*$/, "");
  const sandbox = {
    module: { exports: {} }, URLSearchParams, location,
    history: {
      state: historyState,
      replaceState(value, title, url) {
        historyCalls.push({ value, title, url });
        location.hash = url;
      },
    },
    document: {
      querySelector: (selector) => ({
        focus: () => focusCalls.push(selector),
        setSelectionRange() {},
      }),
      addEventListener: (name, callback) => {
        (events[name] ||= []).push(callback);
      },
    },
    window: {
      addEventListener: (name, callback) => { windowEvents[name] = callback; },
    },
    requestAnimationFrame: (callback) => callback(),
    qaRender: (options, html) => { renders.push(options); markup = html; },
  };
  vm.runInNewContext(`${source}
    render = (options = {}) => qaRender(options, renderMaterials(getRoute().params));
    closeModal = () => {};
    module.exports = { state, getRoute, renderMaterials, syncMaterialFilters };
  `, sandbox);
  const view = sandbox.module.exports;
  view.state.subscriptionsEnabled = true;
  function render() { markup = view.renderMaterials(view.getRoute().params); }
  async function dispatch(name, target) {
    for (const listener of events[name] || []) await listener({ target });
  }
  render();
  return {
    view, location, historyCalls, historyState, focusCalls, renders, render,
    markup: () => markup,
    change: (key, value) => dispatch("change", {
      dataset: { filter: key }, value,
      matches: (selector) => selector === "[data-filter]",
    }),
    search: (value) => dispatch("input", {
      value, matches: (selector) => selector === "[data-filter='query']",
    }),
    clear: () => dispatch("click", {
      closest: (selector) => selector === "[data-action]" ? { dataset: { action: "clear-filters" } } : null,
    }),
    navigate(hash) { location.hash = hash; windowEvents.hashchange(); },
  };
}

function assertSelected(f, key, value) {
  const select = f.markup().match(new RegExp(`<select[^>]*id="filter-${key}"[^>]*>([\\s\\S]*?)<\\/select>`))[1];
  if (value) assert.ok(select.includes(`<option selected>${value}</option>`), select);
  else assert.doesNotMatch(select, /<option selected>/);
}

test("KS3 links allow switching to KS4, All and back without resetting on render", async () => {
  const f = ui();
  assertSelected(f, "stage", "KS3");
  assert.match(f.markup(), /<h2>3 resources<\/h2>/);
  for (const [value, count] of [["KS4", 6], ["", 9], ["KS3", 3]]) {
    await f.change("stage", value);
    assert.equal(f.view.state.filters.stage, value);
    assert.equal(f.view.getRoute().params.get("stage"), value || null);
    assertSelected(f, "stage", value);
    assert.match(f.markup(), new RegExp(`<h2>${count} resources<\\/h2>`));
    f.render();
    assertSelected(f, "stage", value);
    assert.equal(f.renders.at(-1).preserveScroll, true);
    assert.equal(f.focusCalls.at(-1), '[data-filter="stage"]');
  }
  assert.equal(f.historyCalls.length, 3);
  assert.equal(f.historyCalls[0].value, f.historyState);
});

test("year and subject URL filters can change and combine without overriding each other", async () => {
  const f = ui("#/materials?stage=KS3&year=Year+7&subject=Mathematics");
  assertSelected(f, "year", "Year 7");
  assertSelected(f, "subject", "Mathematics");
  await f.change("year", "Year 9");
  await f.change("subject", "Physics");
  assertSelected(f, "stage", "KS3");
  assertSelected(f, "year", "Year 9");
  assertSelected(f, "subject", "Physics");
  assert.match(f.markup(), /<h2>1 resource<\/h2>/);
  assert.match(f.markup(), /Forces and motion revision/);
  assert.doesNotMatch(f.markup(), /Fractions and percentages practice/);
  const params = f.view.getRoute().params;
  assert.equal(params.get("stage"), "KS3");
  assert.equal(params.get("year"), "Year 9");
  assert.equal(params.get("subject"), "Physics");
  await f.change("year", "");
  await f.change("subject", "");
  assert.equal(f.location.hash, "#/materials?stage=KS3");
  assert.match(f.markup(), /<h2>3 resources<\/h2>/);
});

test("search survives filter changes, encodes text safely and clears from the URL", async () => {
  const f = ui("#/materials?stage=KS3&source=homepage");
  await f.search("algebra");
  assert.match(f.markup(), /<h2>1 resource<\/h2>/);
  assert.match(f.markup(), /Algebra foundations workbook/);
  await f.change("year", "Year 8");
  assert.equal(f.view.state.filters.query, "algebra");
  assert.equal(f.view.getRoute().params.get("query"), "algebra");
  assert.equal(f.view.getRoute().params.get("source"), "homepage");
  await f.search('"<>&?#');
  assert.equal(f.view.getRoute().params.get("query"), '"<>&?#');
  assert.match(f.markup(), /value="&quot;&lt;&gt;&amp;\?#"/);
  await f.search("");
  assert.equal(f.view.getRoute().params.has("query"), false);
  assert.equal(f.view.state.filters.year, "Year 8");
  assert.ok(f.renders.every((options) => options.preserveScroll));
});

test("Clear filters removes every filter even when the page already has no URL parameters", async () => {
  const f = ui("#/materials?stage=KS4&year=Year+11&subject=Physics&query=trial");
  await f.clear();
  assert.equal(f.location.hash, "#/materials");
  for (const key of ["query", "stage", "year", "subject"]) assert.equal(f.view.state.filters[key], "");
  assert.match(f.markup(), /<h2>9 resources<\/h2>/);
  await f.clear();
  assert.equal(f.location.hash, "#/materials");
  assert.equal(f.renders.length, 2);
});

test("refresh and hash navigation use only current URL filters and clear stale selections", async () => {
  const f = ui("#/materials?stage=KS4&year=Year+11&subject=Physics&query=trial");
  const refreshed = ui(f.location.hash);
  assert.equal(refreshed.view.state.filters.query, "trial");
  assertSelected(refreshed, "stage", "KS4");
  assertSelected(refreshed, "year", "Year 11");
  assertSelected(refreshed, "subject", "Physics");
  f.navigate("#/materials?stage=KS3");
  assertSelected(f, "stage", "KS3");
  for (const key of ["query", "year", "subject"]) assert.equal(f.view.state.filters[key], "");
  assert.match(f.markup(), /<h2>3 resources<\/h2>/);
  f.navigate("#/materials");
  assertSelected(f, "stage", "");
  assert.match(f.markup(), /<h2>9 resources<\/h2>/);
});

test("filter synchronization never rewrites another page's URL", () => {
  const f = ui();
  f.location.hash = "#/pricing?plan=ks3";
  f.view.syncMaterialFilters();
  assert.equal(f.location.hash, "#/pricing?plan=ks3");
  assert.equal(f.historyCalls.length, 0);
});
