require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { removeTutorIdentity } = require("../scripts/remove-tutor-identity");

test("identity cleanup removes the targeted tutor while retaining accounts and business data", () => {
  const fixture = {
    users: [
      { id: "usr_admin", name: "Retired Tutor", email: "owner@example.test", hash: "fixture-hash", salt: "fixture-salt", role: "admin" },
      { id: "usr_staff", name: "QA Staff", email: "staff@example.test", hash: "staff-hash", salt: "staff-salt", role: "tutor", tutorId: "retired-tutor" },
    ],
    homepage: { headline: "Keep this title", intro: "Tuition with Retired Tutor." },
    tutors: [
      { id: "retired-tutor", name: "Retired Tutor", bio: "Retired biography", photo: "private-photo" },
      { id: "current-tutor", name: "Current Tutor", role: "Tutor" },
    ],
    tutorPage: { headline: "Old page" },
    enquiries: [
      { id: "enquiry-1", name: "QA Parent", tutor: "retired-tutor", tutorName: "Retired Tutor", notes: "Ask Retired about maths." },
      { id: "enquiry-2", tutor: "current-tutor", tutorName: "Current Tutor" },
    ],
    activity: [{ detail: "Retired Tutor updated materials." }],
    resources: [{ id: 1, createdBy: "usr_admin", storedFile: "1-private.pdf", title: "Keep my material" }],
    subscriptions: [{ id: "subscription-1", userId: "usr_staff", status: "active" }],
    plans: [{ id: "ks4", monthly: 130 }],
    webhookEvents: ["keep-payment-event"],
  };
  const original = structuredClone(fixture);
  const cleaned = removeTutorIdentity(fixture, "Retired Tutor");
  assert.equal(cleaned.removedTutors, 1);
  assert.deepEqual(cleaned.database.tutors, [original.tutors[1]]);
  assert.equal(cleaned.database.users[0].name, "Library Owner");
  assert.equal(cleaned.database.users[1].tutorId, undefined);
  assert.equal(cleaned.database.tutorPage, undefined);
  assert.equal(cleaned.database.homepage.headline, original.homepage.headline);
  assert.equal(cleaned.database.enquiries.length, original.enquiries.length);
  assert.equal(cleaned.database.enquiries[0].tutor, undefined);
  assert.equal(cleaned.database.enquiries[0].tutorName, undefined);
  assert.equal(cleaned.database.enquiries[0].name, original.enquiries[0].name);
  assert.deepEqual(cleaned.database.enquiries[1], original.enquiries[1]);
  assert.doesNotMatch(JSON.stringify(cleaned.database), /retired/i);
  for (const field of ["resources", "subscriptions", "plans", "webhookEvents"]) {
    assert.deepEqual(cleaned.database[field], original[field]);
  }
  for (let index = 0; index < original.users.length; index++) {
    for (const field of ["id", "email", "hash", "salt", "role"]) {
      assert.equal(cleaned.database.users[index][field], original.users[index][field]);
    }
  }
  assert.equal(removeTutorIdentity(cleaned.database, "Retired Tutor").removedTutors, 0);
  assert.throws(() => removeTutorIdentity({ users: [{ email: "retired@example.test" }] }, "Retired Tutor"),
    /login email contains this identity/);
});

test("old standalone tutor pages stay removed while subject tuition pages show published teaching profiles", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8")
    .replace(/\nbootstrap\(\);\s*$/, "");
  const elements = new Map();
  const location = { hash: "#/home" };
  const document = {
    title: "",
    body: { classList: { toggle() {} } },
    querySelector(selector) {
      if (!elements.has(selector)) elements.set(selector, { innerHTML: "" });
      return elements.get(selector);
    },
    querySelectorAll: () => [],
    addEventListener() {},
  };
  const sandbox = {
    module: { exports: {} }, document, location,
    window: { addEventListener() {}, scrollTo() {} },
    URLSearchParams, setInterval: () => 0, clearInterval() {},
  };
  vm.runInNewContext(`${source}
    homepage = { headline: "Study with the library", intro: "Tuition support and resources", bookCoverText: "IGCSE\\nLIBRARY" };
    subjects = [{ name: "Mathematics", status: "available", published: true }];
    module.exports = { state, renderHeader, renderFooter, renderHome, renderTuition, renderRequest, renderInfo, render, renderAdminSection };
  `, sandbox);
  const view = sandbox.module.exports;
  view.renderHeader();
  view.renderFooter();
  const pages = [
    elements.get("#site-header").innerHTML, elements.get("#site-footer").innerHTML,
    view.renderHome(),
    view.renderInfo("about"),
  ];
  for (const page of pages) {
    assert.doesNotMatch(page, /#\/tutors|Tutor profiles?|tutor-card|Meet (?:your|the) tutor|request-tutor/i);
  }
  const tuition = view.renderTuition(new URLSearchParams("subject=Physics"));
  assert.match(tuition, /About the Tutor/);
  assert.match(tuition, /Tutor details for Physics will be added soon/);
  assert.doesNotMatch(tuition, /Tell us about|#\/tutors/);
  const request = view.renderRequest(new URLSearchParams("subject=Physics"));
  assert.match(request, /id="tutor-request-form"/);
  assert.match(request, /value="Physics" selected/);
  assert.match(request, /enquiry to the library/);
  assert.match(request, /Preferred tutor/);
  assert.match(request, /No tutor profiles available yet/);
  const legacyRequest = view.renderRequest(new URLSearchParams("subject=Physics&tutor=retired-staff"));
  assert.doesNotMatch(legacyRequest, /retired-staff|#\/tutors/);
  location.hash = "#/tutors";
  view.render();
  assert.match(elements.get("#main-content").innerHTML, /Page not found/);
  assert.equal(document.title, "Page not found · IGCSE Library");
  view.state.adminData = { tutors: [] };
  const privateManagement = view.renderAdminSection("tutors");
  assert.match(privateManagement, /Tutor management/);
  assert.match(privateManagement, /Add tutor/);
  assert.doesNotMatch(privateManagement, /tutor-page|#\/tutors|toggle-tutor|Tutor profiles?/i);
});
