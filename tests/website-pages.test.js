require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const vm = require("node:vm");
const { createStore, createAppServer } = require("../server");
const { defaultWebsitePages } = require("../website-pages");

async function fixture(context) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-website-pages-"));
  const dbPath = path.join(directory, "db.json"), storagePath = path.join(directory, "pdfs");
  const store = createStore(dbPath, storagePath);
  let server, base;
  const start = async () => {
    server = createAppServer({ dbPath, storagePath, emailWorker: false });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  };
  await start();
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const request = (route, method = "GET", body, cookie = "", origin = "") => fetch(base + route, {
    method, headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(cookie ? { Cookie: cookie } : {}), ...(origin ? { Origin: origin } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const login = async (role) => {
    const response = await request("/api/auth/login", "POST", {
      email: process.env[role === "admin" ? "STAGING_ADMIN_EMAIL" : "STAGING_CUSTOMER_EMAIL"],
      password: process.env[role === "admin" ? "STAGING_ADMIN_PASSWORD" : "STAGING_CUSTOMER_PASSWORD"],
    });
    assert.equal(response.status, 200);
    return response.headers.get("set-cookie").split(";")[0];
  };
  const owner = await login("admin"), customer = await login("customer");
  return { store, dbPath, storagePath, owner, customer, request,
    async restart() { await new Promise((resolve) => server.close(resolve)); await start(); },
    async catalog() { return (await request("/api/catalog")).json(); } };
}

function ui() {
  const events = {}, elements = {}, requests = [], messages = [];
  let markup = "", handler = async (route) => route === "/api/catalog" ? { plans: [], resources: [], subjects: [], homepage: {} } : {};
  const source = fs.readFileSync(path.join(__dirname, "../app.js"), "utf8").replace(/\nbootstrap\(\);\s*$/, "");
  const sandbox = {
    URLSearchParams, module: { exports: {} }, location: { hash: "#/admin" }, setTimeout() {},
    document: { querySelector: (selector) => elements[selector] ||= {}, contains: () => false,
      addEventListener: (name, fn) => (events[name] ||= []).push(fn) },
    window: { addEventListener() {} }, localStorage: { getItem: () => null },
    qaApi: async (route, options) => {
      if (options) requests.push({ route, body: JSON.parse(options.body) });
      return handler(route, options);
    },
    qaMarkup: (html) => { markup = html; }, qaMessage: (text) => messages.push(text),
    FormData: class {
      constructor(form) { this.values = form.values; }
      get(key) { return this.values[key] ?? null; }
      getAll(key) { return this.values[key] || []; }
      has(key) { return Boolean(this.values[key]); }
    },
  };
  vm.runInNewContext(`${source}
    api=qaApi; openModal=qaMarkup; closeModal=()=>{}; showToast=qaMessage;
    loadCatalog=async()=>{}; loadAdminData=async()=>{};
    module.exports={state,renderAdmin,renderWebsitePages,renderWebsitePageEditor,renderAdminSection,
      renderInfo,openTutorEditor,renderMaintenanceSettings,captureWebsitePageForm,
      setPages(value){websitePages=value;},
      disableRender(){render=()=>{};}
    };`, sandbox);
  const view = sandbox.module.exports;
  view.state.user = { id: "usr_admin", role: "admin" };
  view.state.adminData = { websitePages: defaultWebsitePages(), homepage: {}, subjects: [], tutors: [],
    maintenance: require("../maintenance").defaultMaintenance() };
  view.setPages(defaultWebsitePages());
  return { view, requests, messages, elements,
    getMarkup: () => markup, setApi: (fn) => { handler = fn; },
    async dispatch(name, target, extra = {}) {
      for (const fn of events[name] || []) await fn({ target, preventDefault() {}, ...extra });
    } };
}

function pageForm(page, content) {
  const values = { ...content };
  content.sections.forEach((section, index) => {
    values[`section-${index}-heading`] = section.heading;
    values[`section-${index}-body`] = section.body;
  });
  const error = {};
  return { id: "admin-website-page-form", dataset: { page }, values,
    elements: { namedItem: (name) => ({ value: values[name] || "", focus() {} }) },
    querySelectorAll: () => content.sections.map((_, index) => ({ dataset: { pageBlock: String(index) } })),
    querySelector: (selector) => selector === "#website-page-error" ? error : null,
  };
}

test("migration adds page defaults once while preserving all existing website settings and business data", async (context) => {
  const f = await fixture(context), before = f.store.read();
  const legacy = structuredClone(before);
  delete legacy.websitePages;
  fs.writeFileSync(f.dbPath, JSON.stringify(legacy));
  assert.deepEqual(createStore(f.dbPath, f.storagePath).read(), before);
  const changed = { ...before.websitePages.about, title: "Saved library story" };
  assert.equal((await f.request("/api/admin/pages/about", "PUT", changed, f.owner)).status, 200);
  const saved = f.store.read();
  assert.deepEqual(createStore(f.dbPath, f.storagePath).read(), saved);
  for (const key of Object.keys(before).filter((key) => !["websitePages", "activity"].includes(key))) {
    assert.deepEqual(saved[key], before[key], key);
  }
});

test("only admins can edit pages, including during maintenance; cross-site and forged page routes cannot save", async (context) => {
  const f = await fixture(context), content = defaultWebsitePages().about, before = f.store.read();
  for (const [cookie, status] of [["", 401], [f.customer, 403]]) {
    assert.equal((await f.request("/api/admin/pages/about", "PUT", content, cookie)).status, status);
  }
  assert.equal((await f.request("/api/admin/pages/about", "PUT", content, f.owner, "https://other.example.test")).status, 403);
  assert.equal((await f.request("/api/admin/pages/homepage", "PUT", content, f.owner)).status, 404);
  assert.equal((await f.request("/api/admin/pages/constructor", "PUT", content, f.owner)).status, 404);
  assert.deepEqual(f.store.read(), before);
  f.store.update((database) => { database.maintenance.enabled = true; });
  assert.equal((await f.request("/api/admin/pages/about", "PUT", content, f.owner)).status, 200);
  assert.equal((await f.request("/api/admin/pages/about", "PUT", content, f.customer)).status, 503);
});

test("saving each information page updates the public catalog and survives server restarts", async (context) => {
  const f = await fixture(context);
  const pages = defaultWebsitePages();
  pages.about = { title: "About our library", intro: "Resources for families.", sections: [
    { heading: "Our story", body: "First paragraph.\n\nSecond paragraph." },
  ] };
  pages.contact.email = " Library@Example.Test ";
  pages.contact.phone = "+60 12 345 6789";
  pages.contact.sections = [{ heading: "When can I get help?", body: "Contact us on weekdays." }];
  pages.policies.sections = [{ heading: "Our policy", body: "The business-approved wording." }];
  for (const [page, content] of Object.entries(pages)) {
    assert.equal((await f.request(`/api/admin/pages/${page}`, "PUT", content, f.owner)).status, 200);
  }
  pages.contact.email = "library@example.test";
  assert.deepEqual((await f.catalog()).websitePages, pages);
  await f.restart();
  assert.deepEqual((await f.catalog()).websitePages, pages);
  assert.equal(f.store.read().activity.filter((item) => item.type === "website-page").length, 3);
});

test("invalid content, contact details, oversized collections and injected fields leave saved pages unchanged", async (context) => {
  const f = await fixture(context), before = f.store.read(), page = defaultWebsitePages().contact;
  const invalid = [null, [], {}, { ...page, title: " " }, { ...page, title: "x".repeat(141) },
    { ...page, title: "Heading\nwith newline" }, { ...page, intro: "bad\u0000text" },
    { ...page, email: "not-an-email" }, { ...page, email: "x@example.test\r\nBcc:bad@example.test" },
    { ...page, phone: "+0000" }, { ...page, hours: "" },
    { ...page, sections: {} }, { ...page, sections: Array(21).fill(page.sections[0]) },
    { ...page, sections: [{ heading: "", body: "Text" }] },
    { ...page, sections: [{ heading: "Question", body: "x".repeat(10001) }] },
    { ...page, sections: [{ heading: "Question", body: "Answer", html: "<script/>" }] },
    { ...page, role: "admin" }, { ...page, enabled: true }];
  for (const body of invalid) {
    assert.equal((await f.request("/api/admin/pages/contact", "PUT", body, f.owner)).status, 400);
  }
  assert.deepEqual(f.store.read(), before);
});

test("a failed save cannot replace the public content or leave a partial activity entry", async (context) => {
  const f = await fixture(context), before = f.store.read();
  const blocked = `${f.dbPath}.${process.pid}.tmp`;
  fs.mkdirSync(blocked);
  assert.equal((await f.request("/api/admin/pages/about", "PUT",
    { ...defaultWebsitePages().about, title: "Should not save" }, f.owner)).status, 500);
  assert.deepEqual(f.store.read(), before);
  assert.deepEqual((await f.catalog()).websitePages, before.websitePages);
});

test("public pages escape saved markup, preserve paragraphs and display the configured contact details", () => {
  const f = ui(), pages = defaultWebsitePages();
  pages.about.title = '<img src=x onerror="bad()">';
  pages.about.sections = [{ heading: "<script>bad()</script>", body: "Line one\nLine two\n\nFinal paragraph." }];
  pages.contact.email = "library@example.test"; pages.contact.phone = "+60 12 345 6789";
  f.view.setPages(pages);
  const html = f.view.renderInfo("about");
  assert.doesNotMatch(html, /<script>|<img/);
  assert.match(html, /&lt;script&gt;bad\(\)&lt;\/script&gt;/);
  assert.match(html, /Line one\nLine two<\/p><p class="website-page-text">Final paragraph/);
  assert.match(f.view.renderInfo("contact"), /href="mailto:library@example.test"/);
  assert.match(f.view.renderInfo("contact"), /\+60 12 345 6789/);
});

test("all six page editors are grouped under Website Pages while business sections remain separate", () => {
  const f = ui();
  f.view.state.adminSection = "pages";
  for (const page of ["homepage", "about", "contact", "policies", "tuition", "maintenance"]) {
    f.view.state.adminWebsitePage = page;
    const html = f.view.renderAdmin();
    assert.match(html, /data-section="pages">Website Pages/);
    assert.doesNotMatch(html, /data-section="(?:homepage|maintenance)"/);
    assert.match(html, new RegExp(`aria-selected="true"[^>]*data-action="website-page" data-page="${page}"`));
    for (const section of ["materials", "plans", "customers", "tutors", "applications", "commissions"]) {
      assert.match(html, new RegExp(`data-section="${section}"`));
    }
  }
});

test("information-page drafts survive tab switches; a failed save keeps the draft and displays the error", async () => {
  const f = ui(), content = { ...defaultWebsitePages().about, title: "Unsaved changes" };
  const form = pageForm("about", content);
  f.view.captureWebsitePageForm(form);
  f.view.state.adminWebsitePage = "contact";
  f.view.renderWebsitePages();
  f.view.state.adminWebsitePage = "about";
  assert.match(f.view.renderWebsitePages(), /value="Unsaved changes"/);
  f.setApi(async () => { throw new Error("Save failed. Try again."); });
  await f.dispatch("submit", form);
  assert.equal(f.view.state.websitePageDrafts.about.title, content.title);
  assert.equal(form.querySelector("#website-page-error").textContent, "Save failed. Try again.");
});

test("a page save finishing after sign-out cannot restore private drafts or admin data", async () => {
  const f = ui(), form = pageForm("about", defaultWebsitePages().about);
  f.setApi(async () => {
    f.view.state.user = null;
    f.view.state.adminData = null;
    f.view.state.websitePageDrafts = {};
    return { content: { ...defaultWebsitePages().about, title: "Late response" } };
  });
  await f.dispatch("submit", form);
  assert.equal(f.view.state.adminData, null);
  assert.deepEqual(Object.keys(f.view.state.websitePageDrafts), []);
  assert.deepEqual(f.messages, []);
});

test("the public tutor editor omits private details from both its form and save payload", async () => {
  const f = ui();
  const tutor = { id: "qa-public-tutor", name: "QA Tutor", role: "Tutor", initials: "QT",
    subjects: ["Physics"], yearGroups: ["Year 10"], qualifications: "Teaching degree", experience: "Five years.",
    email: "private@example.test", address: "Private address", mobileNumber: "+60 12 345 6789" };
  f.view.state.adminData.tutors = [tutor];
  f.view.openTutorEditor(tutor.id, { publicOnly: true });
  const html = f.getMarkup();
  assert.match(html, /Edit public tutor profile/);
  for (const field of ["email", "address", "mobileNumber", "dateOfBirth"]) {
    assert.doesNotMatch(html, new RegExp(`name="${field}"`));
  }
  const form = { id: "admin-tutor-form", dataset: { tutor: tutor.id, publicOnly: "true" },
    values: { ...tutor, subjects: "Physics", tuitionPublished: true },
    querySelector: () => null };
  await f.dispatch("submit", form);
  for (const field of ["email", "address", "mobileNumber", "dateOfBirth"]) {
    assert.equal(Object.hasOwn(f.requests[0].body, field), false);
  }
});
