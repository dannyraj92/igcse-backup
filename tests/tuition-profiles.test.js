require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const vm = require("node:vm");
const { createCanvas } = require("@napi-rs/canvas");
const { createAppServer, createStore } = require("../server");
const { pdfFixture } = require("./helpers/pdf-fixture");
const siteValidation = require("../site-validation");

const teachingDetails = {
  name: "QA Physics Tutor", role: "IGCSE tutor", subjects: ["Physics", "Mathematics"],
  qualifications: "BSc Physics\nTeaching qualification", experience: "Five years teaching IGCSE.",
  yearGroups: ["Year 10", "Year 11"],
  email: "private-tutor@example.test", mobileNumber: "+60 12 345 6789",
  dateOfBirth: "1990-01-02", address: "Private fixture address",
};
const photoBytes = createCanvas(120, 120).toBuffer("image/png");
const upload = (name, bytes, type) => ({ name, data: `data:${type};base64,${bytes.toString("base64")}` });

async function fixture(context) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-tuition-profiles-"));
  const dbPath = path.join(directory, "db.json");
  const storagePath = path.join(directory, "materials");
  const applicationStoragePath = path.join(directory, "applications");
  const store = createStore(dbPath, storagePath);
  const server = createAppServer({ dbPath, storagePath, applicationStoragePath, emailWorker: false });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (route, method = "GET", body, cookie = "", headers = {}) => fetch(base + route, {
    method, headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(cookie ? { Cookie: cookie } : {}), ...headers,
    }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const login = async (email, password) => {
    const response = await request("/api/auth/login", "POST", { email, password });
    assert.equal(response.status, 200);
    return response.headers.get("set-cookie").split(";")[0];
  };
  const owner = await login(process.env.STAGING_ADMIN_EMAIL, process.env.STAGING_ADMIN_PASSWORD);
  const customer = await login(process.env.STAGING_CUSTOMER_EMAIL, process.env.STAGING_CUSTOMER_PASSWORD);
  const catalog = async () => (await request("/api/catalog")).json();
  return { directory, dbPath, storagePath, applicationStoragePath, store, request, owner, customer, catalog };
}

test("only owner-published tuition profiles reach the public catalog, with an explicit safe field list", async (context) => {
  const f = await fixture(context);
  const create = await f.request("/api/admin/tutors", "POST", teachingDetails, f.owner);
  assert.equal(create.status, 201);
  const tutor = (await create.json()).tutor;
  assert.equal(tutor.tuitionPublished, false);
  assert.deepEqual((await f.catalog()).tuitionTutors, []);
  const route = `/api/admin/tutors/${tutor.id}`;
  for (const [cookie, status] of [["", 401], [f.customer, 403]]) {
    assert.equal((await f.request(route, "PUT", { tuitionPublished: true }, cookie)).status, status);
  }
  assert.equal((await f.request(route, "PUT", { tuitionPublished: true }, f.owner)).status, 200);
  const catalog = await f.catalog();
  assert.equal(catalog.tuitionTutors.length, 1);
  const publicTutor = catalog.tuitionTutors[0];
  assert.deepEqual(Object.keys(publicTutor).sort(), [
    "id", "name", "initials", "role", "subjects", "yearGroups", "qualifications", "experience", "photoUrl",
  ].sort());
  assert.equal(publicTutor.name, teachingDetails.name);
  assert.deepEqual(publicTutor.subjects, teachingDetails.subjects);
  assert.equal(publicTutor.photoUrl, "");
  const json = JSON.stringify(catalog);
  for (const value of [teachingDetails.email, teachingDetails.mobileNumber, teachingDetails.dateOfBirth, teachingDetails.address]) {
    assert.equal(json.includes(value), false);
  }
  assert.equal(createStore(f.dbPath, f.storagePath).read().tutors[0].tuitionPublished, true);
  assert.equal((await f.request(route, "PUT", { experience: "Updated teaching experience." }, f.owner)).status, 200);
  assert.equal((await f.catalog()).tuitionTutors[0].experience, "Updated teaching experience.");
  assert.equal((await f.request(route, "PUT", { tuitionPublished: false }, f.owner)).status, 200);
  assert.deepEqual((await f.catalog()).tuitionTutors, []);
});

test("publication requires approval and a subject, validates booleans, and ignores legacy visibility fields", async (context) => {
  const f = await fixture(context);
  for (const body of [
    { tuitionPublished: "true" }, { tuitionPublished: 1 }, { tuitionPublished: true, subjects: [] },
  ]) {
    assert.equal((await f.request("/api/admin/tutors", "POST", { ...teachingDetails, ...body }, f.owner)).status, 400);
  }
  const create = await f.request("/api/admin/tutors", "POST", {
    ...teachingDetails, published: true, profilePhotoUrl: "https://untrusted.invalid/photo",
  }, f.owner);
  const tutor = (await create.json()).tutor;
  assert.equal(tutor.tuitionPublished, false);
  assert.deepEqual((await f.catalog()).tuitionTutors, []);
  f.store.update((database) => {
    Object.assign(database.tutors[0], {
      applicationId: "qa-application", applicationStatus: "pending", tuitionPublished: false,
      resume: { storedFile: "private-cv.pdf" }, consentAt: "private-consent",
    });
  });
  const route = `/api/admin/tutors/${tutor.id}`;
  const forgedApproval = await f.request(route, "PUT", {
    tuitionPublished: true, applicationStatus: "approved", applicationId: "",
  }, f.owner);
  assert.equal(forgedApproval.status, 409);
  assert.equal(f.store.read().tutors[0].applicationStatus, "pending");
  assert.equal((await f.request(`/api/admin/tutors/${tutor.id}/application`, "PUT", { status: "approved" }, f.owner)).status, 200);
  assert.deepEqual((await f.catalog()).tuitionTutors, [], "Approval alone must not publish.");
  assert.equal((await f.request(route, "PUT", { tuitionPublished: true }, f.owner)).status, 200);
  assert.equal((await f.catalog()).tuitionTutors.length, 1);
  for (const status of ["pending", "declined"]) {
    f.store.update((database) => { database.tutors[0].applicationStatus = status; });
    assert.deepEqual((await f.catalog()).tuitionTutors, []);
  }
});

test("public photos are validated PNGs and unpublished or pending tutors and CVs remain inaccessible", async (context) => {
  const f = await fixture(context);
  const response = await f.request("/api/admin/tutors", "POST", {
    ...teachingDetails, tuitionPublished: true,
    profilePhoto: upload("qa-photo.png", photoBytes, "image/png"),
  }, f.owner);
  assert.equal(response.status, 201);
  const tutor = (await response.json()).tutor;
  const profile = (await f.catalog()).tuitionTutors[0];
  assert.equal(profile.photoUrl, `/api/tutors/${tutor.id}/photo`);
  assert.equal(profile.profilePhoto, undefined);
  const photo = await f.request(profile.photoUrl);
  assert.equal(photo.status, 200);
  assert.equal(photo.headers.get("content-type"), "image/png");
  assert.equal(photo.headers.get("cache-control"), "no-store");
  assert.equal(photo.headers.get("x-content-type-options"), "nosniff");
  const rendered = Buffer.from(await photo.arrayBuffer());
  assert.equal(rendered.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal((await f.request(`/api/admin/tutors/${tutor.id}/files/photo`)).status, 401);
  assert.equal((await f.request(`/api/admin/tutors/${tutor.id}/files/resume`)).status, 401);
  assert.equal((await f.request(`/api/tutors/${tutor.id}/files/resume`)).status, 404);
  const route = `/api/admin/tutors/${tutor.id}`;
  assert.equal((await f.request(route, "PUT", { name: "Updated QA Tutor" }, f.owner)).status, 200);
  assert.deepEqual(f.store.read().tutors[0].profilePhoto, tutor.profilePhoto);
  assert.equal((await f.request(route, "PUT", { tuitionPublished: false }, f.owner)).status, 200);
  assert.equal((await f.request(profile.photoUrl)).status, 404);
  assert.equal((await f.request(`${profile.photoUrl}?published=true&status=approved`)).status, 404);
  f.store.update((database) => {
    Object.assign(database.tutors[0], { tuitionPublished: true, applicationId: "qa-pending", applicationStatus: "pending" });
  });
  assert.equal((await f.request(profile.photoUrl)).status, 404);
  for (const file of [
    { storedFile: "../unsafe.png", type: "image/png" },
    { storedFile: `${crypto.randomUUID()}.pdf`, type: "application/pdf" },
    { storedFile: `${crypto.randomUUID()}.png`, type: "image/png" },
  ]) {
    f.store.update((database) => {
      Object.assign(database.tutors[0], { applicationStatus: "approved", profilePhoto: file });
    });
    assert.equal((await f.request(profile.photoUrl)).status, 404);
  }
  const linkedFile = `${crypto.randomUUID()}.png`;
  fs.symlinkSync(path.join(f.directory, "db.json"), path.join(f.applicationStoragePath, linkedFile));
  f.store.update((database) => { database.tutors[0].profilePhoto = { storedFile: linkedFile, type: "image/png" }; });
  assert.equal((await f.request(profile.photoUrl)).status, 404);
});

test("invalid photos and cross-site edits do not change records or leave uploaded files behind", async (context) => {
  const f = await fixture(context);
  const before = f.store.read();
  for (const profilePhoto of [
    { storedFile: "../unsafe.png" }, upload("bad.svg", Buffer.from("<svg/>"), "image/svg+xml"),
    upload("bad.png", Buffer.from("not an image"), "image/png"),
    upload("huge.png", Buffer.alloc(2 * 1024 * 1024 + 1), "image/png"),
  ]) {
    assert.equal((await f.request("/api/admin/tutors", "POST", { ...teachingDetails, profilePhoto }, f.owner)).status, 400);
  }
  assert.equal((await f.request("/api/admin/tutors", "POST", teachingDetails, f.owner, { Origin: "https://other.example.test" })).status, 403);
  assert.deepEqual(f.store.read(), before);
  assert.equal(fs.existsSync(f.applicationStoragePath), false);
  const response = await f.request("/api/admin/tutors", "POST", teachingDetails, f.owner);
  const tutor = (await response.json()).tutor;
  const originalRename = fs.renameSync;
  fs.renameSync = () => { throw new Error("Simulated tutor database save failure"); };
  try {
    assert.equal((await f.request(`/api/admin/tutors/${tutor.id}`, "PUT", {
      profilePhoto: upload("qa-photo.png", photoBytes, "image/png"),
    }, f.owner)).status, 500);
  } finally { fs.renameSync = originalRename; }
  assert.deepEqual(f.store.read().tutors[0], tutor);
  assert.deepEqual(fs.readdirSync(f.applicationStoragePath), []);
});

test("applications never self-publish and approval preserves the private CV and existing photo", async (context) => {
  const f = await fixture(context);
  const body = {
    ...teachingDetails, requestId: crypto.randomUUID(), consent: true, website: "",
    tuitionPublished: true, published: true,
    profilePhoto: upload("qa-photo.png", photoBytes, "image/png"),
    resume: upload("qa-cv.pdf", pdfFixture(1), "application/pdf"),
  };
  assert.equal((await f.request("/api/tutor-applications", "POST", body)).status, 201);
  const tutor = f.store.read().tutors[0];
  assert.equal(tutor.tuitionPublished, undefined);
  assert.deepEqual((await f.catalog()).tuitionTutors, []);
  assert.equal((await f.request(`/api/admin/tutors/${tutor.id}/application`, "PUT", { status: "approved" }, f.owner)).status, 200);
  assert.deepEqual((await f.catalog()).tuitionTutors, []);
  assert.equal((await f.request(`/api/admin/tutors/${tutor.id}`, "PUT", { tuitionPublished: true }, f.owner)).status, 200);
  assert.deepEqual(f.store.read().tutors[0].resume, tutor.resume);
  assert.deepEqual(f.store.read().tutors[0].profilePhoto, tutor.profilePhoto);
  const profile = (await f.catalog()).tuitionTutors[0];
  assert.equal(profile.resume, undefined);
  assert.equal(profile.applicationId, undefined);
  assert.equal((await f.request(profile.photoUrl)).status, 200);
  assert.equal((await f.request(`/api/admin/tutors/${tutor.id}/files/resume`, "GET", undefined, f.owner)).status, 200);
});

function ui() {
  const events = {};
  const elements = {};
  let markup = "";
  const requests = [];
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8").replace(/\nbootstrap\(\);\s*$/, "");
  const catalog = {
    plans: [], resources: [], subjects: [], homepage: {},
    tuitionTutors: [
      { id: "qa-physics", name: "QA Physics Tutor", role: "Teacher", initials: "QP", subjects: ["Physics", "Mathematics"], yearGroups: ["Year 10"], qualifications: "BSc Physics", experience: "Five years", photoUrl: "/api/tutors/qa-physics/photo" },
      { id: "qa-second", name: "<QA Second Tutor>", role: "Tutor", initials: "QS", subjects: ["Physics"], yearGroups: ["Year 11"], qualifications: 'MSc "<test>"', experience: "Tutoring\nsince 2020", photoUrl: "" },
      { id: "qa-science", name: "QA Science Tutor", subjects: ["Science"], yearGroups: [], photoUrl: "" },
      { id: "qa-additional", name: "QA Additional Tutor", subjects: ["Additional Mathematics"], yearGroups: [], photoUrl: "" },
    ],
  };
  const sandbox = {
    qaValidation: siteValidation, module: { exports: {} }, document: {
      querySelector: (selector) => elements[selector] ||= {},
      addEventListener: (name, callback) => {
        const previous = events[name];
        events[name] = previous ? (...args) => { previous(...args); return callback(...args); } : callback;
      },
      contains: () => true,
    },
    window: { addEventListener() {}, scrollTo() {} },
    FormData: class {
      constructor(form) { this.values = form.values; }
      get(key) { return this.values[key] ?? null; }
      getAll(key) { return Array.isArray(this.values[key]) ? this.values[key] : []; }
      has(key) { return Boolean(this.values[key]); }
      entries() { return Object.entries(this.values)[Symbol.iterator](); }
    },
    qaApi: async (route, options) => {
      if (options) requests.push({ route, body: JSON.parse(options.body) });
      if (route === "/api/enquiries") {
        const body = JSON.parse(options.body);
        return { enquiry: { ...body, tutorName: catalog.tuitionTutors.find((tutor) => tutor.id === body.tutorId)?.name } };
      }
      return catalog;
    },
    qaMarkup: (html) => { markup = html; },
  };
  vm.runInNewContext(`${source}
    api = qaApi; openModal = qaMarkup; closeModal = () => {};
    showToast = () => {}; loadAdminData = async () => {};
    fileToDataUrl = async () => "data:image/png;base64,dGVzdA==";
    module.exports = {
      state, loadCatalog, renderTuition, renderRequest, updateRequestTutorChoice,
      validateForm, openTutorEditor, renderAdminSection, openEnquirySubmission,
      renderTuitionPaper, tutorTextAttributes, openTuitionFormattingEditor,
      captureTuitionFormat, renderTuitionFormatControls, renderTuitionFormatPreview,
      enableValidation() {
        window.SiteValidation = qaValidation;
        clearFormErrors = () => {}; showFormError = () => {};
      },
      enableFormatting() {
        window.SiteValidation = qaValidation;
        clearFormErrors = () => {}; validateForm = () => {}; showFormError = () => {};
      },
    };
  `, sandbox);
  return { view: sandbox.module.exports, events, requests, catalog, elements, markup: () => markup };
}

test("tuition pages show all matching tutors with escaped readable details and no unrelated tutors", async () => {
  const f = ui();
  await f.view.loadCatalog();
  const physics = f.view.renderTuition(new URLSearchParams("subject=Physics"));
  assert.match(physics, /About the Tutor/);
  assert.match(physics, /<h2 id="tuition-profiles-heading">About the Tutor<\/h2>\s*<hr class="tuition-paper-divider"/);
  assert.equal((physics.match(/<article class="tuition-tutor-card"/g) || []).length, 2);
  for (const text of ["QA Physics Tutor", "&lt;QA Second Tutor&gt;", "BSc Physics", "Year 10", "Year 11", "MSc &quot;&lt;test&gt;&quot;"]) {
    assert.ok(physics.includes(text));
  }
  assert.match(physics, /src="\/api\/tutors\/qa-physics\/photo"/);
  assert.match(physics, /tuition-tutor-initials/);
  assert.match(physics, /#\/request\?subject=Physics/);
  assert.doesNotMatch(physics, /Tell us about|QA Science Tutor|QA Additional Tutor/);
  const maths = f.view.renderTuition(new URLSearchParams("subject=Mathematics"));
  assert.match(maths, /QA Physics Tutor/);
  assert.doesNotMatch(maths, /QA Additional Tutor/);
  const mixedCase = f.view.renderTuition(new URLSearchParams("subject=physics"));
  assert.match(mixedCase, /QA Physics Tutor/);
  const empty = f.view.renderTuition(new URLSearchParams("subject=Biology"));
  assert.match(empty, /Tutor details for Biology will be added soon/);
  assert.match(empty, /Request Biology tuition/);
  assert.doesNotMatch(empty, /QA Physics Tutor/);
});

test("tutor text follows the paper slant with readable body sizing and close line spacing", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "styles.css"), "utf8");
  assert.match(css, /\.tuition-profiles\s*\{[^}]*transform:\s*skewY\(-1\.25deg\)/);
  assert.doesNotMatch(css, /\.tuition-profiles\s*>\s*h2,\s*\.tuition-tutor-card\s*\{[^}]*transform:/);
  assert.match(css, /\.tuition-tutor-card p\s*\{[^}]*font-size:\s*1\.15rem;[^}]*line-height:\s*1\.65;/);
  assert.match(css, /\.tuition-tutor-details\s*\{[^}]*font-size:\s*1\.05rem;/);
  assert.match(css, /\.tuition-tutor-empty p \+ p\s*\{[^}]*margin-top:\s*4px;/);
});

test("the tutor paper grows with long details and retains the entire text", async () => {
  const f = ui();
  const longQualifications = "Teaching qualification.\n".repeat(180) + "Final qualification.";
  const longExperience = "Supports students with topic revision and exam practice.\n".repeat(80) + "Final experience.";
  f.catalog.tuitionTutors[0].qualifications = longQualifications;
  f.catalog.tuitionTutors[0].experience = longExperience;
  await f.view.loadCatalog();
  const html = f.view.renderTuition(new URLSearchParams("subject=Physics"));
  assert.ok(html.includes(longQualifications));
  assert.ok(html.includes(longExperience));
  const css = fs.readFileSync(path.join(__dirname, "..", "styles.css"), "utf8");
  const paper = css.match(/\.tuition-profiles\s*\{([^}]*)\}/)[1];
  assert.match(paper, /height:\s*auto;/);
  assert.match(paper, /max-height:\s*none;/);
  assert.match(paper, /overflow-wrap:\s*anywhere;/);
  assert.doesNotMatch(paper, /overflow(?:-y)?:\s*(?:hidden|clip|auto|scroll)/);
});

test("only owners can save About the Tutor formatting; it persists and resets without changing tutor records", async (context) => {
  const f = await fixture(context);
  const tutorRecords = JSON.stringify(f.store.read().tutors);
  const route = "/api/admin/tuition-formatting";
  const formats = {
    heading: { weight: "bold", size: "large", align: "center" },
    experience: { italic: true, underline: true, list: "bullet" },
  };
  for (const [cookie, status] of [["", 401], [f.customer, 403]]) {
    assert.equal((await f.request(route, "PUT", { formats }, cookie)).status, status);
  }
  f.store.update((database) => database.users.push({
    ...database.users.find((user) => user.role === "customer"),
    id: "format-test-tutor", role: "tutor", email: "format-tutor@example.test",
    tutorId: "format-test", name: "Format Test Tutor",
  }));
  const tutorLogin = await f.request("/api/auth/login", "POST", {
    email: "format-tutor@example.test", password: process.env.STAGING_CUSTOMER_PASSWORD,
  });
  assert.equal(tutorLogin.status, 200);
  assert.equal((await f.request(route, "PUT", { formats }, tutorLogin.headers.get("set-cookie").split(";")[0])).status, 403);
  assert.equal((await f.request(route, "PUT", { formats }, f.owner, { Origin: "https://other.example" })).status, 403);
  assert.deepEqual((await f.catalog()).tuitionTextFormats, {});
  assert.equal((await f.request(route, "PUT", { formats }, f.owner)).status, 200);
  const saved = siteValidation.normaliseTuitionFormats(formats);
  assert.deepEqual((await f.catalog()).tuitionTextFormats, saved);
  assert.deepEqual((await (await f.request("/api/admin/data", "GET", undefined, f.owner)).json()).tuitionTextFormats, saved);
  assert.deepEqual(createStore(f.dbPath, f.storagePath).read().tuitionTextFormats, saved);
  assert.equal(JSON.stringify(f.store.read().tutors), tutorRecords);
  assert.equal((await f.request(route, "PUT", { formats: {} }, f.owner)).status, 200);
  assert.deepEqual((await f.catalog()).tuitionTextFormats, {});
});

test("formatting rejects injected markup, CSS, unknown fields and malformed options before saving", async (context) => {
  const f = await fixture(context);
  for (const formats of [
    null, [], "bold", { email: {} }, { heading: null }, { heading: { html: "<script>bad</script>" } },
    { heading: { size: "1000px" } }, { name: { align: "left;background:url(test)" } },
    { name: { weight: "bold\" onclick=\"bad" } }, { role: { italic: "yes" } },
    { role: { underline: 1 } }, { heading: { list: "bullet" } }, { experience: { list: "html" } },
    JSON.parse('{"__proto__":{"weight":"bold"}}'),
  ]) {
    assert.equal((await f.request("/api/admin/tuition-formatting", "PUT", { formats }, f.owner)).status, 400);
  }
  assert.equal((await f.request("/api/admin/tuition-formatting", "PUT", {}, f.owner)).status, 400);
  assert.equal(f.store.read().tuitionTextFormats, undefined);
});

test("all parts of the tutor paper use safe formatting classes and escaped bullet lists", async () => {
  const f = ui();
  f.view.enableFormatting();
  f.catalog.tuitionTextFormats = Object.fromEntries(Object.keys(siteValidation.tuitionTextFields)
    .map((field) => [field, {
      weight: "bold", size: "large", align: "center", italic: true, underline: true,
      list: siteValidation.tuitionListFields.includes(field) ? "bullet" : "plain",
    }]));
  await f.view.loadCatalog();
  const html = f.view.renderTuition(new URLSearchParams("subject=Physics"));
  for (const token of ["tutor-weight-bold", "tutor-size-large", "tutor-align-center", "tutor-italic", "tutor-underline"]) {
    assert.ok(html.includes(token));
  }
  assert.match(html, /<ul class="tuition-text-list"><li>Physics<\/li><li>Mathematics<\/li>/);
  assert.match(html, /<li>MSc &quot;&lt;test&gt;&quot;<\/li>/);
  assert.match(html, /<li>Tutoring<\/li><li>since 2020<\/li>/);
  assert.doesNotMatch(html, /<test>|onclick=|<script>/);
  const attributes = f.view.tutorTextAttributes("name", { name: { size: 'large" onclick="bad', align: "evil", weight: "evil" } });
  assert.equal(attributes, ' class="tutor-formatted"');
  assert.match(f.view.renderTuition(new URLSearchParams("subject=Biology")), /tutor-size-large/);
});

test("the formatting editor previews all fields, keeps each field's draft and saves validated options", async () => {
  const f = ui();
  f.view.enableFormatting();
  f.view.state.adminData = { tutors: [], tuitionTextFormats: {} };
  f.view.openTuitionFormattingEditor();
  const editor = f.markup();
  for (const label of Object.values(siteValidation.tuitionTextFields)) assert.ok(editor.includes(label));
  assert.match(editor, /Save formatting|Reset to default/);
  assert.match(editor, /not individual words/);
  const form = {
    id: "admin-tuition-format-form", dataset: {}, querySelector: () => ({ disabled: false }),
    values: { weight: "bold", size: "large", align: "right", italic: true, underline: false },
  };
  f.view.captureTuitionFormat(form);
  f.view.state.tuitionFormattingField = "experience";
  form.values = { weight: "normal", size: "small", align: "left", italic: false, underline: true, list: "bullet" };
  f.view.captureTuitionFormat(form);
  assert.equal(f.view.state.tuitionFormattingDraft.heading.weight, "bold");
  assert.equal(f.view.state.tuitionFormattingDraft.experience.list, "bullet");
  assert.match(f.view.renderTuitionFormatPreview(), /<ul class="tuition-text-list">/);
  await f.events.submit({ target: form, preventDefault() {} });
  assert.equal(f.requests[0].route, "/api/admin/tuition-formatting");
  assert.equal(f.requests[0].body.formats.heading.align, "right");
  assert.equal(f.requests[0].body.formats.experience.underline, true);
  assert.equal(f.view.state.tuitionFormattingDraft, null);
});

test("owner editors manage optional photos and visibility and saving without a photo keeps it unchanged", async () => {
  const f = ui();
  f.view.state.adminData = { tutors: [{ ...teachingDetails, id: "qa-owner-tutor", tuitionPublished: true, profilePhoto: { storedFile: "private.png" } }] };
  f.view.openTutorEditor("qa-owner-tutor");
  const editor = f.markup();
  assert.match(editor, /Show profile on tuition pages/);
  assert.match(editor, /name="tuitionPublished" checked/);
  assert.match(editor, /Private contact details/);
  assert.match(editor, /Current tutor photo/);
  assert.doesNotMatch(editor.match(/<input[^>]*name="profilePhoto"[^>]*>/)[0], /\brequired\b/);
  const button = { disabled: false };
  const form = {
    id: "admin-tutor-form", dataset: { tutor: "qa-owner-tutor" }, querySelector: () => button,
    values: { ...teachingDetails, subjects: teachingDetails.subjects.join(", "), tuitionPublished: true, profilePhoto: { name: "", size: 0 } },
  };
  await f.events.submit({ target: form, preventDefault() {} });
  assert.equal(f.requests[0].body.tuitionPublished, true);
  assert.equal(f.requests[0].body.profilePhoto, undefined);
  form.values.profilePhoto = { name: "replacement.png", size: 100, type: "image/png" };
  await f.events.submit({ target: form, preventDefault() {} });
  assert.deepEqual(f.requests[1].body.profilePhoto, { name: "replacement.png", data: "data:image/png;base64,dGVzdA==" });
  for (const photo of [
    { name: "wrong.doc", size: 100, type: "application/msword" },
    { name: "empty.png", size: 0, type: "image/png" },
    { name: "oversized.png", size: 2 * 1024 * 1024 + 1, type: "image/png" },
  ]) {
    form.values.profilePhoto = photo;
    await f.events.submit({ target: form, preventDefault() {} });
    assert.equal(f.requests.length, 2);
  }
  assert.equal(button.disabled, false);
});

const enquiryDetails = {
  name: "QA Parent", email: "parent@example.test", phone: "+60 12 345 6789",
  year: "Year 10", subject: "Physics", time: "Tuesday after 6pm", notes: "",
};

test("a tutor request saves the matching published tutor's ID and server-resolved name for the owner", async (context) => {
  const f = await fixture(context);
  const create = await f.request("/api/admin/tutors", "POST", { ...teachingDetails, tuitionPublished: true }, f.owner);
  const tutor = (await create.json()).tutor;
  const response = await f.request("/api/enquiries", "POST", {
    ...enquiryDetails, subject: " physics ", tutorId: tutor.id, tutorName: "Forged name",
  });
  assert.equal(response.status, 201);
  const enquiry = (await response.json()).enquiry;
  assert.equal(enquiry.subject, "Physics");
  assert.equal(enquiry.tutorId, tutor.id);
  assert.equal(enquiry.tutorName, tutor.name);
  assert.equal(enquiry.tutor, undefined);
  assert.deepEqual(createStore(f.dbPath, f.storagePath).read().enquiries[0], enquiry);
  const ownerData = await (await f.request("/api/admin/data", "GET", undefined, f.owner)).json();
  assert.equal(ownerData.enquiries[0].tutorName, tutor.name);
  const catalog = JSON.stringify(await f.catalog());
  assert.equal(catalog.includes(enquiryDetails.email), false);
  assert.equal(catalog.includes(enquiry.id), false);
  assert.equal((await f.request("/api/admin/data", "GET", undefined, f.customer)).status, 403);
});

test("requests reject missing, forged, unrelated, unpublished and unapproved tutors without saving", async (context) => {
  const f = await fixture(context);
  const createTutor = async (details) => (await (await f.request("/api/admin/tutors", "POST", {
    ...teachingDetails, tuitionPublished: true, ...details,
  }, f.owner)).json()).tutor;
  const matching = await createTutor({});
  const unrelated = await createTutor({ subjects: ["Additional Mathematics"] });
  const hidden = await createTutor({ tuitionPublished: false });
  const pending = await createTutor({});
  f.store.update((database) => Object.assign(database.tutors.find((tutor) => tutor.id === pending.id), {
    applicationId: "pending-fixture", applicationStatus: "pending",
  }));
  const before = f.store.read();
  for (const tutorId of [undefined, "", "not-a-tutor", unrelated.id, hidden.id, pending.id, "<script>", {}, "x".repeat(101)]) {
    const response = await f.request("/api/enquiries", "POST", { ...enquiryDetails, tutorId });
    assert.equal(response.status, 400, JSON.stringify(tutorId));
    assert.equal((await response.json()).field, "tutorId");
    assert.deepEqual(f.store.read(), before);
  }
  assert.equal((await f.request("/api/enquiries", "POST", {
    ...enquiryDetails, subject: "Additional Mathematics", tutorId: matching.id,
  })).status, 400);
  f.store.update((database) => { database.tutors.find((tutor) => tutor.id === pending.id).applicationStatus = "declined"; });
  assert.equal((await f.request("/api/enquiries", "POST", { ...enquiryDetails, tutorId: pending.id })).status, 400);
});

test("subjects without profiles still accept general enquiries; Other needs notes and published custom subjects work", async (context) => {
  const f = await fixture(context);
  const response = await f.request("/api/enquiries", "POST", { ...enquiryDetails, tutor: "legacy-id" });
  assert.equal(response.status, 201);
  const general = (await response.json()).enquiry;
  assert.equal(general.tutorId, undefined);
  assert.equal(general.tutorName, undefined);
  assert.equal(general.tutor, undefined);
  for (const subject of ["Other", "other", " OTHER "]) {
    const response = await f.request("/api/enquiries", "POST", { ...enquiryDetails, subject });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).field, "notes");
  }
  assert.equal((await f.request("/api/enquiries", "POST", {
    ...enquiryDetails, subject: "other", notes: "Biology support, please.",
  })).status, 201);
  const create = await f.request("/api/admin/tutors", "POST", {
    ...teachingDetails, subjects: ["Biology"], tuitionPublished: true,
  }, f.owner);
  assert.equal(create.status, 201);
  const tutor = (await create.json()).tutor;
  assert.equal((await f.request("/api/enquiries", "POST", {
    ...enquiryDetails, subject: "Biology", tutorId: tutor.id,
  })).status, 201);
  assert.equal((await f.request("/api/enquiries", "POST", {
    ...enquiryDetails, subject: "Unavailable subject", tutorId: tutor.id,
  })).status, 400);
});

test("each tuition profile links to a preselected subject-filtered tutor dropdown", async () => {
  const f = ui();
  await f.view.loadCatalog();
  const tuition = f.view.renderTuition(new URLSearchParams("subject=Physics"));
  assert.match(tuition, /Choose a tutor below/);
  for (const id of ["qa-physics", "qa-second"]) {
    assert.ok(tuition.includes(`href="#/request?subject=Physics&amp;tutorId=${id}"`));
  }
  assert.doesNotMatch(f.view.renderTuitionPaper(f.catalog.tuitionTutors, "Physics", {}, true), /Request this tutor/);
  const form = f.view.renderRequest(new URLSearchParams("subject=Physics&tutorId=qa-second"));
  const tutorOptions = form.match(/<select[^>]*id="request-tutor"[^>]*>([\s\S]*?)<\/select>/)[1];
  assert.match(form, /id="request-tutor"[^>]*required/);
  assert.match(tutorOptions, /value="qa-second" selected>&lt;QA Second Tutor&gt;/);
  assert.match(tutorOptions, /QA Physics Tutor/);
  assert.doesNotMatch(tutorOptions, /QA Science Tutor|QA Additional Tutor/);
  const stale = f.view.renderRequest(new URLSearchParams("subject=Physics&tutorId=qa-science"));
  assert.match(stale, /That tutor is not available for this subject/);
  assert.doesNotMatch(stale, /value="qa-science" selected/);
  const empty = f.view.renderRequest(new URLSearchParams("subject=Other"));
  assert.match(empty, /id="request-tutor"[^>]*disabled/);
  assert.match(empty, /You can still send a general enquiry/);
});

function requestForm(subject = "Physics", tutorId = "qa-physics") {
  const controls = Object.fromEntries(Object.entries({ ...enquiryDetails, subject, tutorId })
    .map(([name, value]) => [name, { name, value, matches: () => false }]));
  controls.tutorId.disabled = false;
  const help = {}, link = {}, button = { disabled: false };
  const form = {
    id: "tutor-request-form", dataset: {},
    get values() {
      return Object.fromEntries(Object.entries(controls).filter(([, control]) => !control.disabled)
        .map(([name, control]) => [name, control.value]));
    },
    querySelector(selector) {
      if (selector === "#request-tutor-help") return help;
      if (selector === "#request-tutor-profiles") return link;
      if (selector === 'button[type="submit"]') return button;
      return controls[selector.match(/\[name="([^"]+)"\]/)?.[1]];
    },
  };
  for (const control of Object.values(controls)) control.form = form;
  return { form, controls, help, link, button };
}

test("changing subjects refreshes only tutor options and preserves typed details and profile-navigation drafts", async () => {
  const f = ui();
  await f.view.loadCatalog();
  const { form, controls, help, link } = requestForm();
  controls.subject.value = "Mathematics";
  await f.events.change({ target: controls.subject });
  assert.equal(controls.tutorId.value, "qa-physics", "Keep a tutor who teaches both subjects.");
  controls.subject.value = "Science";
  await f.events.change({ target: controls.subject });
  assert.equal(controls.tutorId.value, "");
  assert.equal(controls.tutorId.required, true);
  assert.match(controls.tutorId.innerHTML, /QA Science Tutor/);
  assert.doesNotMatch(controls.tutorId.innerHTML, /QA Physics Tutor/);
  assert.equal(controls.name.value, enquiryDetails.name);
  assert.equal(controls.time.value, enquiryDetails.time);
  assert.equal(link.href, "#/tuition?subject=Science");
  controls.notes.value = "Please focus on exam confidence.";
  f.events.input({ target: controls.notes });
  const restored = f.view.renderRequest(new URLSearchParams("subject=Science&tutorId=qa-science"));
  assert.match(restored, /value="QA Parent"/);
  assert.match(restored, /Please focus on exam confidence/);
  assert.match(restored, /value="qa-science" selected/);
  controls.subject.value = "Other";
  await f.events.change({ target: controls.subject });
  assert.equal(controls.tutorId.disabled, true);
  assert.equal(controls.tutorId.required, false);
  assert.equal(form.values.tutorId, undefined);
  assert.match(help.textContent, /general enquiry/);
});

test("browser validation requires a matching tutor and submission shows the server-resolved tutor name", async () => {
  const f = ui();
  await f.view.loadCatalog();
  f.view.enableValidation();
  const { form, controls, button } = requestForm("Physics", "");
  assert.throws(() => f.view.validateForm(form), (error) => error.field === "tutorId");
  controls.tutorId.value = "qa-science";
  assert.throws(() => f.view.validateForm(form), (error) => error.field === "tutorId");
  controls.tutorId.value = "qa-physics";
  assert.doesNotThrow(() => f.view.validateForm(form));
  f.view.state.tutorRequestDraft = { name: "Old draft" };
  await f.events.submit({ target: form, preventDefault() {} });
  assert.equal(f.requests[0].route, "/api/enquiries");
  assert.equal(f.requests[0].body.tutorId, "qa-physics");
  assert.equal(f.requests[0].body.tutorName, undefined);
  assert.equal(f.view.state.tutorRequestDraft, null);
  assert.match(f.elements["#main-content"].innerHTML, /Your Physics request for QA Physics Tutor is saved/);
  assert.equal(button.disabled, false);
});

test("owner enquiries show an escaped chosen tutor name and support older general enquiries", () => {
  const f = ui();
  f.view.state.adminData = { enquiries: [
    { ...enquiryDetails, id: "qa-enquiry", status: "new", tutorName: "<Chosen tutor>" },
    { ...enquiryDetails, id: "qa-general", status: "new" },
  ] };
  const html = f.view.renderAdminSection("enquiries");
  assert.match(html, /<th>Tutor<\/th>/);
  assert.match(html, /&lt;Chosen tutor&gt;/);
  assert.match(html, /General enquiry/);
  assert.doesNotMatch(html, /<Chosen tutor>/);
  assert.equal((html.match(/>View submission<\/button>/g) || []).length, 2);
  assert.match(html, /data-action="view-enquiry" data-enquiry="qa-enquiry"/);
});

test("view submission opens the selected full enquiry as escaped read-only details without changing records", async () => {
  const f = ui();
  const selected = {
    ...enquiryDetails, id: "qa-full", status: "new",
    name: '<Parent "name">', email: "parent@example.test", phone: "+60 12 345 6789",
    tutorName: "<Chosen tutor>", time: "Tuesday after 6pm",
    notes: "Fractions and revision.\n<script>alert('test')</script>",
  };
  f.view.state.user = { id: "qa-admin", role: "admin" };
  f.view.state.adminData = { enquiries: [
    { ...enquiryDetails, id: "qa-other", notes: "Another parent's private notes" },
    selected,
  ] };
  const before = JSON.stringify(f.view.state.adminData);
  const target = { dataset: { action: "view-enquiry", enquiry: "qa-full" } };
  await f.events.click({ target: { closest: () => target } });
  const html = f.markup();
  for (const detail of [
    "Tuition enquiry submission", "&lt;Parent &quot;name&quot;&gt;", "parent@example.test",
    "+60 12 345 6789", selected.year, selected.subject, "&lt;Chosen tutor&gt;",
    "Tuesday after 6pm", "Fractions and revision.\n&lt;script&gt;alert(&#039;test&#039;)&lt;/script&gt;",
  ]) assert.ok(html.includes(detail), `Missing submission detail: ${detail}`);
  assert.match(html, /class="application-details"/);
  assert.match(html, /aria-label="Close submission"/);
  assert.doesNotMatch(html, /<script>|<Parent|<Chosen tutor>|Another parent/);
  assert.doesNotMatch(html.split("</dl>")[0], /<form|<input|<textarea|<select|type="submit"/);
  assert.match(html, /data-action="quick-enquiry-reply"/);
  assert.match(html, /id="enquiry-reply-form"[^>]* hidden/);
  assert.equal(JSON.stringify(f.view.state.adminData), before);
  assert.deepEqual(f.requests, []);
});

test("submission viewer handles older general enquiries and ignores missing or non-admin access", () => {
  const f = ui();
  f.view.state.user = { role: "admin" };
  f.view.state.adminData = { enquiries: [{ ...enquiryDetails, id: "qa-legacy", phone: " ", notes: "" }] };
  f.view.openEnquirySubmission("qa-legacy");
  const html = f.markup();
  assert.match(html, /<dt>Preferred tutor<\/dt><dd>General enquiry<\/dd>/);
  assert.match(html, /<dt>Phone number<\/dt><dd>Not provided<\/dd>/);
  assert.match(html, /<dt>Learning goals or notes<\/dt><dd>No notes provided<\/dd>/);
  assert.doesNotMatch(html, /undefined|null/);
  f.view.openEnquirySubmission("missing");
  assert.equal(f.markup(), html);
  for (const user of [null, { role: "customer" }, { role: "tutor" }]) {
    f.view.state.user = user;
    f.view.openEnquirySubmission("qa-legacy");
    assert.equal(f.markup(), html);
  }
  assert.deepEqual(f.requests, []);
});
