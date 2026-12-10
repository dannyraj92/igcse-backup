require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const validation = require("../site-validation");
const { createAppServer, createStore } = require("../server");

const samples = {
  login: { email: "qa@example.test", password: "old-pass" },
  signup: { name: "QA Customer", email: "qa@example.test", password: "Long signup password" },
  password: { currentPassword: "old-pass", newPassword: "A different long password", confirmPassword: "A different long password" },
  googleLink: { currentPassword: "old-pass" },
  annualDiscount: { percent: 20 },
  materialSubject: { stage: "KS3", year: "Year 7", enabled: true },
  profile: { name: "QA Customer", dateOfBirth: "2000-02-29", mobileNumber: "+60 12 345 6789", address: "Kuala Lumpur" },
  enquiry: { name: "QA Parent", email: "qa@example.test", year: "Year 7", subject: "Mathematics", time: "Tuesday after 6pm" },
  tutorLogin: { email: "qa@example.test", password: "Long tutor password" },
  homepage: { headline: "Learn with us", intro: "Browse the library.", bookCoverText: "STUDY\nLIBRARY", subjectsHeading: "Subjects", subjectsIntro: "Choose a subject." },
  tutor: { name: "QA Tutor", role: "Teacher", subjects: ["Physics"], yearGroups: ["Year 10"] },
  subject: { name: "Biology", symbol: "B", description: "Study biology.", status: "available", published: true },
  plan: { id: "qa-plan", name: "QA Plan", years: "Years 7–11", monthly: 100, annual: 1000, features: ["Worksheets"], featured: false, published: true },
  material: { title: "QA Material", stage: "KS3", year: "Year 7", subject: "Mathematics", type: "Worksheet", topic: "Algebra", description: "Practice algebra.", published: false },
  checkout: { planId: "complete", billing: "monthly" },
  access: { planId: "complete", billing: "annual", status: "active" },
  enquiryStatus: { status: "contacted" },
};

test("every website form accepts valid data and rejects missing, oversized and wrongly typed fields", () => {
  for (const [schema, sample] of Object.entries(samples)) {
    assert.deepEqual(validation.validate(schema, sample).errors, [], schema);
    for (const [field, rule] of Object.entries(validation.schemas[schema])) {
      if (rule.required) {
        const body = { ...sample };
        delete body[field];
        assert.ok(validation.validate(schema, body).errors.some((error) => error.field === field), `${schema}.${field} missing`);
        assert.ok(validation.validate(schema, { ...sample, [field]: null }).errors.some((error) => error.field === field), `${schema}.${field} null`);
      }
      if (rule.max && !["list", "price"].includes(rule.type)) {
        assert.ok(validation.validate(schema, { ...sample, [field]: "a".repeat(rule.max + 1) }).errors.some((error) => error.field === field), `${schema}.${field} oversized`);
      }
      assert.ok(validation.validate(schema, { ...sample, [field]: {} }).errors.some((error) => error.field === field), `${schema}.${field} object`);
    }
    for (const invalid of [null, [], "", 7]) assert.ok(validation.validate(schema, invalid).errors.length, schema);
  }
});

test("shared checks cover real dates, Malaysian phones, email formats, matching passwords and safe prices", () => {
  const checks = [
    ["signup", "email", ["a@b", "a..b@example.test", "a@example..test", "a@-example.test", " a@ example.test "]],
    ["signup", "name", [" ", "123", "!!!", "QA\nName"]],
    ["signup", "password", ["short", " ".repeat(20), "a".repeat(129)]],
    ["profile", "mobileNumber", ["123", "++60123456789", "+60+123456789", "03 (1234", "0000000000", "phone"]],
    ["profile", "dateOfBirth", ["2001-02-29", "2000-02-30", "2999-01-01", "1899-12-31", "23/11/2000"]],
    ["plan", "monthly", [-1, 1.5, "100", null, Number.MAX_SAFE_INTEGER + 1]],
    ["checkout", "billing", ["weekly", "", true]],
    ["access", "status", ["enabled", "", true]],
    ["subject", "published", ["false", 0, null]],
    ["material", "year", ["Year 12", "Year 11", ""]],
    ["materialSubject", "year", ["Year 12", "Year 11", 7]],
  ];
  for (const [schema, field, values] of checks) {
    for (const value of values) assert.ok(validation.validate(schema, { ...samples[schema], [field]: value }).errors.some((error) => error.field === field), `${schema}.${field}: ${value}`);
  }
  for (const mobileNumber of ["0123456789", "+60 12-345 6789", "03-1234 5678", "+44 20 1234 5678"]) {
    assert.deepEqual(validation.validate("profile", { ...samples.profile, mobileNumber }).errors, []);
  }
  assert.deepEqual(validation.validate("profile", { name: "李 小明", mobileNumber: "", dateOfBirth: "", address: "" }).errors, []);
  assert.deepEqual(validation.validate("signup", { ...samples.signup, name: "D’Silva", email: "qa+test@sub.example.test" }).errors, []);
  assert.ok(validation.validate("password", { ...samples.password, confirmPassword: "Another long password" }).errors.some((error) => error.field === "confirmPassword"));
  assert.ok(validation.validate("password", { ...samples.password, currentPassword: samples.password.newPassword }).errors.some((error) => error.field === "newPassword"));
  assert.ok(validation.validate("enquiry", { ...samples.enquiry, subject: "Other", notes: "" }).errors.some((error) => error.field === "notes"));
  assert.ok(validation.validate("plan", { ...samples.plan, features: Array.from({ length: 9 }, (_, i) => `Feature ${i}`) }).errors.some((error) => error.field === "features"));
  assert.ok(validation.validate("tutor", { ...samples.tutor, subjects: ["Physics", "physics"] }).errors.some((error) => error.field === "subjects"));
  assert.deepEqual(validation.validate("subject", { published: false }, { partial: true }).errors, []);
  assert.ok(validation.validate("subject", { name: "" }, { partial: true }).errors.length);
});

async function fixture(context) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-site-validation-"));
  const store = createStore(path.join(directory, "db.json"), path.join(directory, "materials"));
  const server = createAppServer({ dbPath: path.join(directory, "db.json"), storagePath: path.join(directory, "materials") });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (route, method, body, cookie = "") => fetch(base + route, {
    method, headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const login = async (email, password) => {
    const response = await request("/api/auth/login", "POST", { email, password });
    assert.equal(response.status, 200);
    return response.headers.get("set-cookie").split(";")[0];
  };
  return { base, store, request, login };
}

test("server blocks invalid public, customer, owner and tutor submissions before saving data", async (context) => {
  const { store, request, login } = await fixture(context);
  const owner = await login(process.env.STAGING_ADMIN_EMAIL, process.env.STAGING_ADMIN_PASSWORD);
  const customer = await login(process.env.STAGING_CUSTOMER_EMAIL, process.env.STAGING_CUSTOMER_PASSWORD);
  store.update((db) => db.users.push({ ...db.users.find((user) => user.role === "customer"), id: "usr_qa_tutor", role: "tutor", email: "qa-tutor@example.test" }));
  const tutor = await login("qa-tutor@example.test", process.env.STAGING_CUSTOMER_PASSWORD);
  const before = store.read();
  for (const [route, method, body, cookie, field] of [
    ["/api/auth/signup", "POST", { ...samples.signup, email: "qa@example" }, "", "email"],
    ["/api/auth/signup", "POST", { ...samples.signup, password: "12345678" }, "", "password"],
    ["/api/auth/login", "POST", { email: samples.login.email, password: "a".repeat(1025) }, "", "password"],
    ["/api/enquiries", "POST", { ...samples.enquiry, time: " " }, "", "time"],
    ["/api/enquiries", "POST", { ...samples.enquiry, phone: "++60123456789" }, "", "phone"],
    ["/api/enquiries", "POST", { ...samples.enquiry, subject: "Unlisted subject" }, "", "subject"],
    ["/api/account/profile", "PUT", { ...samples.profile, dateOfBirth: "2001-02-29" }, customer, "dateOfBirth"],
    ["/api/account/profile", "PUT", { ...samples.profile, mobileNumber: "+60+123456789" }, tutor, "mobileNumber"],
    ["/api/auth/change-password", "POST", { ...samples.password, confirmPassword: "Not matching password" }, customer, "confirmPassword"],
    ["/api/admin/homepage", "PUT", { ...samples.homepage, intro: "a".repeat(501) }, owner, "intro"],
    ["/api/admin/subjects", "POST", { ...samples.subject, published: "true" }, owner, "published"],
    ["/api/admin/tutors", "POST", { ...samples.tutor, email: "qa..tutor@example.test" }, owner, "email"],
    ["/api/admin/tutors/qa/login", "POST", { ...samples.tutorLogin, password: "short" }, owner, "password"],
    ["/api/admin/plans", "POST", { ...samples.plan, id: "../bad" }, owner, "id"],
    ["/api/admin/plans/ks3", "PUT", { monthly: -20 }, owner, "monthly"],
    ["/api/admin/plans/ks3", "PUT", { annual: "100" }, owner, "annual"],
    ["/api/admin/plans/ks3", "PUT", { name: " " }, owner, "name"],
    ["/api/admin/plans/ks3", "PUT", { id: "renamed-id" }, owner, "id"],
    ["/api/admin/materials", "POST", { ...samples.material, stage: "KS5" }, owner, "stage"],
    ["/api/staff/materials", "POST", { ...samples.material, year: "Year 11" }, tutor, "year"],
    ["/api/admin/materials", "POST", { ...samples.material, fileData: "" }, owner, "file"],
    ["/api/admin/customers/usr_parent/subscription", "PUT", { ...samples.access, status: "enabled" }, owner, "status"],
    ["/api/staging/activate-subscription", "POST", { ...samples.checkout, billing: "weekly" }, customer, "billing"],
  ]) {
    const response = await request(route, method, body, cookie);
    const result = await response.json();
    assert.equal(response.status, 400, `${route}: ${JSON.stringify(result)}`);
    assert.equal(result.field, field, route);
    assert.deepEqual(store.read(), before, route);
  }
  for (const body of [null, [], { name: ["Bad input"] }]) {
    const response = await request("/api/enquiries", "POST", body);
    assert.equal(response.status, 400);
    assert.deepEqual(store.read(), before);
  }
});

test("valid values persist; partial owner updates and older sign-in passwords still work", async (context) => {
  const { base, store, request, login } = await fixture(context);
  const owner = await login(process.env.STAGING_ADMIN_EMAIL, process.env.STAGING_ADMIN_PASSWORD);
  assert.equal((await request("/api/auth/signup", "POST", { ...samples.signup, email: " QA+new@Example.test " })).status, 201);
  assert.ok(store.read().users.some((user) => user.email === "qa+new@example.test"));
  assert.equal((await request("/api/enquiries", "POST", { ...samples.enquiry, phone: "", notes: "" })).status, 201);
  const oldPlan = store.read().plans.find((plan) => plan.id === "ks3");
  const update = await request("/api/admin/plans/ks3", "PUT", { monthly: 0 }, owner);
  assert.equal(update.status, 200);
  const updated = (await update.json()).plan;
  assert.equal(updated.monthly, 0);
  assert.equal(updated.annual, 0); // Annual prices now follow the edited monthly price.
  assert.deepEqual(updated.features, oldPlan.features);
  assert.equal((await request("/api/admin/subjects/mathematics", "PUT", { published: false }, owner)).status, 200);
  store.update((database) => {
    database.resources[0].subject = "A custom published subject";
    database.resources[0].published = true;
  });
  assert.equal((await request("/api/enquiries", "POST", { ...samples.enquiry, subject: "A custom published subject" })).status, 201);
  const js = await fetch(`${base}/site-validation.js`);
  assert.equal(js.status, 200);
  assert.match(js.headers.get("content-type"), /javascript/);
  assert.equal((await fetch(`${base}/.env`)).status, 404);
  const html = await (await fetch(base)).text();
  assert.ok(html.indexOf("/application-validation.js") < html.indexOf("/site-validation.js"));
  assert.ok(html.indexOf("/site-validation.js") < html.indexOf("/app.js"));
  // Existing sign-ins are not subjected to the new-account minimum length.
  assert.deepEqual(validation.validate("login", samples.login).errors, []);
});

test("browser API checks use the same rules and block bad input before making a request", async () => {
  let calls = 0;
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8").replace(/\nbootstrap\(\);\s*$/, "");
  const sandbox = {
    module: { exports: {} }, window: { SiteValidation: validation, addEventListener() {} },
    document: { querySelector: () => ({}), addEventListener() {} },
    fetch: async () => { calls++; return { ok: true, json: async () => ({ ok: true }) }; },
  };
  vm.runInNewContext(`${source}\nmodule.exports = { api, prepareForms, validateForm };`, sandbox);
  const { api } = sandbox.module.exports;
  for (const [route, body] of [
    ["/api/auth/signup", { ...samples.signup, email: "wrong" }],
    ["/api/admin/plans/ks3", { monthly: -1 }],
    ["/api/enquiries", { ...samples.enquiry, phone: "letters" }],
    ["/api/auth/change-password", { ...samples.password, confirmPassword: "Mismatch password" }],
  ]) {
    await assert.rejects(api(route, { method: route.includes("/plans/") ? "PUT" : "POST", body: JSON.stringify(body) }));
  }
  assert.equal(calls, 0);
  await api("/api/enquiries", { method: "POST", body: JSON.stringify(samples.enquiry) });
  assert.equal(calls, 1);
});

test("browser forms apply matching native limits and validate optional fields, checkboxes and disabled plan IDs", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8").replace(/\nbootstrap\(\);\s*$/, "");
  class TestFormData {
    constructor(form) { this.data = form.data; }
    get(name) { return this.data[name] ?? null; }
    getAll(name) { return Array.isArray(this.data[name]) ? this.data[name] : []; }
    has(name) { return Boolean(this.data[name]); }
  }
  const sandbox = {
    module: { exports: {} }, FormData: TestFormData,
    window: { SiteValidation: validation, addEventListener() {} },
    document: { querySelector: () => ({}), addEventListener() {}, createElement: () => ({}) },
  };
  vm.runInNewContext(`${source}\nmodule.exports = { prepareForms, validateForm };`, sandbox);
  const view = sandbox.module.exports;
  const forms = Object.entries(validation.formSchemas).map(([id, schema]) => {
    const data = { ...samples[schema] };
    if (schema === "plan") { data.id = null; data.monthly = "100"; data.annual = "1000"; }
    if (schema === "annualDiscount") data.percent = "20";
    if (schema === "material") data.file = { name: "qa.pdf", type: "application/pdf", size: 123 };
    if (data.subjects) data.subjects = data.subjects.join(",");
    if (data.features) data.features = data.features.join("\n");
    const fields = Object.fromEntries(Object.keys(validation.schemas[schema]).map((name) => [
      name, {
        name, type: validation.schemas[schema][name].type === "boolean" ? "checkbox" : "text",
        tagName: "INPUT", parentElement: { querySelector: () => ({}) },
        getAttribute: () => "", setAttribute() {}, insertAdjacentElement() {},
      },
    ]));
    fields.file = { required: true };
    return {
      id, schema, data, fields, dataset: { ...(schema === "plan" ? { plan: "qa-plan" } : {}), ...(schema === "checkout" ? { plan: "complete", billing: "monthly" } : {}) },
      querySelectorAll(selector) { const match = selector.match(/\[name="(.+)"\]/); return match && fields[match[1]] ? [fields[match[1]]] : []; },
      querySelector(selector) { const match = selector.match(/\[name="(.+)"\]/); return match ? fields[match[1]] : null; },
    };
  });
  view.prepareForms({ querySelectorAll: () => forms });
  for (const form of forms) view.validateForm(form);
  const tutorLogin = forms.find((form) => form.id === "tutor-login-form");
  assert.equal(tutorLogin.fields.password.minLength, 15);
  assert.equal(tutorLogin.fields.password.maxLength, 128);
  const requestForm = forms.find((form) => form.id === "tutor-request-form");
  assert.equal(requestForm.fields.phone.type, "tel");
  assert.equal(requestForm.fields.phone.required, undefined);
  assert.equal(forms.find((form) => form.id === "admin-tutor-form").fields.subjects.maxLength, 1619);
  requestForm.data.phone = "letters";
  assert.throws(() => view.validateForm(requestForm), (error) => error.field === "phone");
  const plan = forms.find((form) => form.id === "admin-plan-form");
  assert.equal(plan.fields.monthly.min, "0");
  assert.equal(plan.fields.monthly.step, "1");
  plan.data.monthly = "";
  assert.throws(() => view.validateForm(plan), (error) => error.field === "monthly");
  const material = forms.find((form) => form.id === "admin-material-form");
  material.data.file = { name: "", size: 0 };
  assert.throws(() => view.validateForm(material), (error) => error.field === "file");
  material.fields.file.required = false;
  assert.doesNotThrow(() => view.validateForm(material), "An existing material can be edited without a PDF.");
  for (const file of [
    { name: "empty.pdf", size: 0, type: "application/pdf" },
    { name: "wrong.doc", size: 100, type: "application/msword" },
    { name: "oversized.pdf", size: 8 * 1024 * 1024 + 1, type: "application/pdf" },
  ]) {
    material.data.file = file;
    assert.throws(() => view.validateForm(material), (error) => error.field === "file");
  }
  material.data.file = { name: "replacement.pdf", size: 100, type: "application/pdf" };
  assert.doesNotThrow(() => view.validateForm(material));
});
