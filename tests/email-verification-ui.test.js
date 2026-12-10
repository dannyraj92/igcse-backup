const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { defaultMaintenance } = require("../maintenance");

const template = () => ({
  subject: "Welcome — verify your email",
  resendSubject: "Verify your email",
  greeting: "Hi {name},",
  message: "Welcome to the library.\nVerify before your first purchase.",
  buttonLabel: "Verify my email",
  footer: "Ignore this if you did not create an account.",
  supportEmail: "hello@example.test",
  googleSubject: "Welcome to IGCSE Library",
  googleMessage: "Welcome {name}.\nYour Google email is already verified.",
  googleButtonLabel: "Open My Library",
});

function fixture() {
  const calls = [], events = {}, replacements = [], toasts = [], routes = [], reloads = [], nodes = new Map();
  let renders = 0, preview = "", next = { status: 200, body: {} }, ids = 0;
  const location = { hash: "#/admin", reload() { reloads.push(location.hash); } };
  const sandbox = {
    module: { exports: {} }, URLSearchParams, location,
    document: {
      querySelector: (selector) => nodes.get(selector) || ({}), querySelectorAll: () => [], contains: () => true,
      addEventListener: (name, callback) => (events[name] ||= []).push(callback),
    },
    window: {
      addEventListener() {},
      history: { replaceState(_state, _title, url) { replacements.push(url); location.hash = url; } },
    },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    setTimeout() {},
    crypto: { randomUUID: () => `00000000-0000-4000-8000-${String(++ids).padStart(12, "0")}` },
    fetch: async (url, options = {}) => {
      calls.push({ url, method: options.method, body: options.body ? JSON.parse(options.body) : undefined });
      return { ok: next.status < 400, status: next.status, json: async () => next.body };
    },
    qaRender() { renders++; }, qaModal(content) { preview = content; },
    qaGo(route) { routes.push(route); }, qaToast(message) { toasts.push(message); },
  };
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8")
    .replace(/\nbootstrap\(\);\s*$/, "");
  vm.runInNewContext(`${source}
    render = qaRender; openModal = qaModal; go = qaGo; showToast = qaToast;
    module.exports = { state, api, renderEmailTemplateEditor, renderMaintenanceSettings,
      captureEmailTemplateForm, editEmailTemplate, renderEmailVerification,
      renderVerificationNotice, emailVerificationRequired, resendVerification,
      verifyEmail, startChapterCheckout, renderCheckout, checkMaintenance, selectMaintenanceTab };
  `, sandbox);
  const view = sandbox.module.exports;
  view.state.user = { id: "admin-one", role: "admin", email: "admin@example.test" };
  view.state.adminData = {
    maintenance: defaultMaintenance(), emailTemplate: template(),
    emailDelivery: { ready: true, configured: true, baseUrlReady: true,
      sender: "sender@example.test", senderName: "IGCSE Library" },
  };
  function form(values = template()) {
    const controls = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value }]));
    const status = { textContent: "" };
    return {
      getAttribute: (name) => name === "id" ? "admin-email-template-form" : null,
      reportValidity: () => true,
      elements: { namedItem: (name) => controls[name] || null },
      controls, status,
      querySelector: (selector) => selector === ".email-template-save-state" ? status : null,
      querySelectorAll: () => [],
    };
  }
  const pending = () => {
    view.state.user = { id: "parent-one", role: "customer", email: "parent@example.test",
      emailVerificationRequired: true, emailVerified: false };
  };
  function mountMaintenance() {
    view.state.adminSection = "pages";
    view.state.adminWebsitePage = "maintenance";
    const html = view.renderMaintenanceSettings();
    for (const match of html.matchAll(/<[^>]*id="admin-maintenance-(?:tab|panel)-[^"]+"[^>]*>/g)) {
      const attrs = Object.fromEntries([...match[0].matchAll(/([\w-]+)="([^"]*)"/g)].map((item) => [item[1], item[2]]));
      const node = {
        dataset: { action: attrs["data-action"], tab: attrs["data-tab"] },
        hidden: /\shidden(?:\s|>)/.test(match[0]),
        getAttribute: (name) => attrs[name] ?? null,
        setAttribute(name, value) { attrs[name] = String(value); },
        matches: (selector) => selector === "[data-action='admin-maintenance-tab']",
        closest: (selector) => selector === "[data-action]" ? node : null,
        focus() { sandbox.document.activeElement = node; },
      };
      nodes.set(`#${attrs.id}`, node);
    }
    return html;
  }
  return {
    ...view, calls, events, form, pending, replacements, toasts, routes, location, reloads, nodes,
    mountMaintenance, document: sandbox.document,
    preview: () => preview, renders: () => renders,
    respond(status, body) { next = { status, body }; },
    async input(field) { for (const listener of events.input || []) await listener({ target: field }); },
    async change(field) { for (const listener of events.change || []) await listener({ target: field }); },
    async click(target) { for (const listener of events.click || []) await listener({ target, preventDefault() {} }); },
    key(target, key) {
      let prevented = false;
      for (const listener of events.keydown || []) listener({ target, key, preventDefault() { prevented = true; } });
      return prevented;
    },
  };
}

test("Maintenance opens its page tab first and keeps email templates in a separate hidden panel", () => {
  const f = fixture(), html = f.mountMaintenance();
  assert.match(html, /role="tablist" aria-label="Maintenance settings"/);
  for (const [id, label] of [["page", "Maintenance Page"], ["email", "Email Templates"]]) {
    assert.match(html, new RegExp(`type="button" role="tab" id="admin-maintenance-tab-${id}"`));
    assert.ok(html.includes(`>${label}</button>`));
    assert.equal(f.nodes.get(`#admin-maintenance-tab-${id}`).getAttribute("aria-selected"), String(id === "page"));
    assert.equal(f.nodes.get(`#admin-maintenance-panel-${id}`).hidden, id !== "page");
  }
  assert.equal((html.match(/id="admin-maintenance-form"/g) || []).length, 1);
  assert.equal((html.match(/id="admin-email-template-form"/g) || []).length, 1);
});

test("Maintenance tab clicks preserve forms and both drafts without a render, save or API request", async () => {
  const f = fixture();
  f.mountMaintenance();
  f.state.maintenanceDraft = { ...defaultMaintenance(), enabled: true };
  f.state.emailTemplateDraft = { ...template(), subject: "Unsaved welcome subject" };
  const page = f.nodes.get("#admin-maintenance-panel-page"), email = f.nodes.get("#admin-maintenance-panel-email");
  await f.click(f.nodes.get("#admin-maintenance-tab-email"));
  assert.equal(f.state.adminMaintenanceTab, "email");
  assert.equal(page.hidden, true);
  assert.equal(email.hidden, false);
  await f.click(f.nodes.get("#admin-maintenance-tab-page"));
  assert.equal(page.hidden, false);
  assert.equal(email.hidden, true);
  assert.equal(f.state.maintenanceDraft.enabled, true);
  assert.equal(f.state.emailTemplateDraft.subject, "Unsaved welcome subject");
  assert.equal(f.renders(), 0);
  assert.equal(f.calls.length, 0);
});

test("Maintenance tabs support arrow, Home and End navigation with one focusable selected tab", () => {
  const f = fixture();
  f.mountMaintenance();
  for (const [from, key, selected] of [["page", "ArrowRight", "email"], ["email", "Home", "page"],
    ["page", "End", "email"], ["email", "ArrowLeft", "page"]]) {
    assert.equal(f.key(f.nodes.get(`#admin-maintenance-tab-${from}`), key), true);
    assert.equal(f.state.adminMaintenanceTab, selected);
    assert.equal(f.document.activeElement, f.nodes.get(`#admin-maintenance-tab-${selected}`));
    for (const id of ["page", "email"]) {
      const button = f.nodes.get(`#admin-maintenance-tab-${id}`);
      assert.equal(button.getAttribute("tabindex"), id === selected ? "0" : "-1");
      assert.equal(button.getAttribute("aria-selected"), String(id === selected));
    }
  }
  f.state.user = { role: "customer" };
  f.selectMaintenanceTab("email");
  assert.equal(f.state.adminMaintenanceTab, "page");
});

test("Maintenance keeps its own settings form and shows a separate, escaped email template editor", () => {
  const f = fixture();
  f.state.adminData.emailTemplate.message = '<script>not executable</script>\n{name}';
  const html = f.renderMaintenanceSettings();
  assert.match(html, /id="admin-maintenance-form"/);
  assert.match(html, /id="admin-email-template-form"/);
  assert.match(html, /Email Template/);
  for (const name of Object.keys(template())) assert.ok(html.includes(`name="${name}"`), name);
  assert.match(html, /&lt;script&gt;not executable&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>not executable/);
  for (const label of ["Save email template", "Preview email", "Send test email", "Restore default"]) assert.ok(html.includes(label));
  assert.match(html, /test email goes only to your signed-in admin address/);
});

test("email draft input survives re-rendering and test sending is disabled when delivery is unavailable", async () => {
  const f = fixture(), form = f.form({ ...template(), subject: "An unsaved subject" });
  await f.input({ name: "subject", form, matches: () => false });
  assert.equal(f.state.emailTemplateDraft.subject, "An unsaved subject");
  assert.equal(form.status.textContent, "Unsaved changes");
  f.state.adminData.emailTemplate.subject = "Server copy";
  f.state.adminData.emailDelivery.ready = false;
  const html = f.renderMaintenanceSettings();
  assert.match(html, /value="An unsaved subject"/);
  assert.match(html, /data-action="test-email-template" disabled/);
  assert.match(html, /Test sending is unavailable/);
});

test("Preview renders a sandboxed email from the current draft and never saves or sends it", async () => {
  const f = fixture();
  f.state.maintenanceDraft = { ...defaultMaintenance(), enabled: true };
  f.state.maintenanceDirty = true;
  f.respond(200, { subject: "Hello <sample>", html: '<html><p>Sample "text"</p></html>', text: "Sample <text>" });
  await f.editEmailTemplate("preview", f.form());
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].url, "/api/admin/email-template/preview");
  assert.equal(f.calls[0].body.subject, template().subject);
  assert.match(f.preview(), /sandbox=""/);
  assert.match(f.preview(), /srcdoc="&lt;html&gt;/);
  assert.match(f.preview(), /Hello &lt;sample&gt;/);
  assert.match(f.preview(), /Sample &lt;text&gt;/);
  assert.doesNotMatch(f.preview(), /allow-scripts|allow-same-origin/);
  assert.equal(f.state.emailTemplateDraft.message, template().message);
  assert.equal(f.state.maintenanceDraft.enabled, true);
  assert.equal(f.state.maintenanceDirty, true);
});

test("Google welcome has its own editable fields and previews the chosen email without leaking the selection into the template", async () => {
  const f = fixture(), draft = {
    ...template(), googleSubject: 'Hello "Google" customers',
    googleMessage: 'Welcome {name}.\n<script>unsafe</script>', previewMode: "google-welcome",
  };
  let html = f.renderEmailTemplateEditor();
  for (const group of ["Welcome and verification", "Google welcome", "Shared details"]) assert.ok(html.includes(`<h4>${group}</h4>`));
  assert.match(html, /name="googleSubject" maxlength="160"/);
  assert.match(html, /name="googleMessage" rows="5" maxlength="3000"/);
  assert.match(html, /name="googleButtonLabel" maxlength="60"/);
  assert.match(html, /name="previewMode"/);
  assert.match(html, /value="verification" selected/);
  f.respond(200, { subject: draft.googleSubject, html: "<html>Google welcome</html>", text: "Google welcome" });
  await f.editEmailTemplate("preview", f.form(draft));
  assert.equal(f.calls[0].url, "/api/admin/email-template/preview?mode=google-welcome");
  assert.equal(f.calls[0].body.googleMessage, draft.googleMessage);
  assert.equal("previewMode" in f.calls[0].body, false);
  assert.match(f.preview(), /<h2>Google welcome email preview<\/h2>/);
  assert.match(f.preview(), /title="Google welcome email preview"/);
  assert.equal(f.state.emailTemplateMode, "google-welcome");
  html = f.renderEmailTemplateEditor();
  assert.match(html, /value="google-welcome" selected/);
  assert.match(html, /&lt;script&gt;unsafe&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>unsafe/);
  assert.equal(f.state.adminData.emailTemplate.googleMessage, template().googleMessage);
});

test("choosing a preview type preserves the saved template and does not create unsaved edits", async () => {
  const f = fixture(), form = f.form({ ...template(), previewMode: "google-welcome" });
  const field = { name: "previewMode", value: "google-welcome", form, matches: () => false };
  await f.input(field);
  await f.change(field);
  assert.equal(f.state.emailTemplateMode, "google-welcome");
  assert.equal(f.state.emailTemplateDraft, null);
  assert.equal(form.status.textContent, "");
  assert.equal(f.calls.length, 0);
  f.state.user = { role: "customer" };
  await f.change({ ...field, value: "verification" });
  assert.equal(f.state.emailTemplateMode, "google-welcome");
});

test("Restore default changes only the editor; Save uses the exact template fields and clears its draft", async () => {
  const f = fixture(), defaults = { ...template(), subject: "The default subject" };
  f.respond(200, { template: template(), defaults });
  await f.editEmailTemplate("restore", f.form({ ...template(), subject: "Edited" }));
  assert.equal(f.calls[0].url, "/api/admin/email-template");
  assert.equal(f.calls[0].method, undefined);
  assert.equal(f.state.emailTemplateDraft.subject, defaults.subject);
  assert.equal(f.state.adminData.emailTemplate.subject, template().subject);
  assert.match(f.state.emailTemplateFeedback, /needs? saving|Select Save email template/);
  f.respond(200, { template: defaults });
  await f.editEmailTemplate("save", f.form(defaults));
  assert.equal(f.calls[1].method, "PUT");
  assert.deepEqual(Object.keys(f.calls[1].body).sort(), Object.keys(defaults).sort());
  assert.equal(f.state.adminData.emailTemplate.subject, defaults.subject);
  assert.equal(f.state.emailTemplateDraft, null);
});

test("Test email sends no editable recipient and retries an uncertain result using the same request ID", async () => {
  const f = fixture(), form = f.form();
  f.respond(502, { error: "Check email status before sending another copy." });
  await f.editEmailTemplate("test", form);
  const first = f.calls[0];
  assert.equal(first.url, "/api/admin/email-template/test");
  assert.deepEqual(Object.keys(first.body).sort(), ["requestId", "template"]);
  f.respond(200, { status: "unconfirmed", requestId: first.body.requestId, recipient: "admin@example.test",
    message: "Check your mailbox before sending another test." });
  await f.editEmailTemplate("test", form);
  assert.equal(f.calls[1].body.requestId, first.body.requestId);
  assert.equal(f.state.emailTemplateTest.status, "unconfirmed");
  assert.match(f.state.emailTemplateFeedback, /Check your mailbox/);
});

test("Google test emails keep their request ID on retry but use a fresh ID after switching email type", async () => {
  const f = fixture();
  f.respond(502, { error: "Email result is uncertain." });
  await f.editEmailTemplate("test", f.form({ ...template(), previewMode: "google-welcome" }));
  const google = f.calls[0].body;
  assert.equal(google.mode, "google-welcome");
  assert.deepEqual(Object.keys(google).sort(), ["mode", "requestId", "template"]);
  assert.equal("previewMode" in google.template, false);
  await f.editEmailTemplate("test", f.form({ ...template(), previewMode: "google-welcome" }));
  assert.equal(f.calls[1].body.requestId, google.requestId);
  await f.editEmailTemplate("test", f.form({ ...template(), previewMode: "verification" }));
  assert.notEqual(f.calls[2].body.requestId, google.requestId);
  assert.equal("mode" in f.calls[2].body, false);
  assert.equal(f.state.emailTemplateTest.status, "unconfirmed");
});

test("non-admin or busy template actions cannot call the API", async () => {
  const f = fixture(), form = f.form();
  f.pending();
  await f.editEmailTemplate("save", form);
  await f.editEmailTemplate("test", form);
  assert.equal(f.calls.length, 0);
  f.state.user = { id: "admin-one", role: "admin" };
  f.state.emailTemplateBusy = true;
  await f.editEmailTemplate("preview", form);
  assert.equal(f.calls.length, 0);
  assert.match(f.renderEmailTemplateEditor(), /name="message"[^>]*disabled/);
});

test("only required customer verification blocks new checkout; legacy and Google accounts need no extra notice", async () => {
  const f = fixture();
  for (const user of [null, { role: "admin" },
    { role: "customer", emailVerified: false, emailVerificationRequired: false },
    { role: "customer", emailVerified: true, emailVerificationRequired: false }]) {
    f.state.user = user;
    assert.equal(f.renderVerificationNotice(), "");
  }
  f.pending();
  assert.match(f.renderVerificationNotice(), /parent@example.test/);
  assert.match(f.renderVerificationNotice(), /keep browsing/);
  await f.startChapterCheckout();
  assert.deepEqual(f.routes, ["verify-email"]);
  assert.equal(f.calls.length, 0);
});

test("opening a verification link only shows an explicit confirmation button without consuming it", () => {
  const f = fixture(), token = "a".repeat(64);
  f.state.user = null;
  const html = f.renderEmailVerification(new URLSearchParams({ token }));
  assert.match(html, /id="email-verification-form"/);
  assert.match(html, /Verify my email/);
  assert.match(html, /24 hours/);
  assert.equal(f.calls.length, 0);
  assert.match(f.renderEmailVerification(new URLSearchParams({ token: "<bad>" })), /incomplete/);
});

test("explicit verification posts the token once, updates only the matching session and removes it from the URL", async () => {
  const f = fixture(), token = "b".repeat(64);
  f.pending();
  f.location.hash = `#/verify-email?token=${token}`;
  f.respond(200, { verified: true, message: "Email verified.", user: {
    ...f.state.user, emailVerified: true, emailVerificationRequired: false,
  } });
  await f.verifyEmail(f.form({ token }));
  assert.deepEqual(f.calls[0], { url: "/api/auth/verify-email", method: "POST", body: { token } });
  assert.equal(f.state.user.emailVerified, true);
  assert.deepEqual(f.replacements, ["#/verify-email"]);
  assert.match(f.renderEmailVerification(new URLSearchParams()), /Email verified/);
  f.pending();
  f.respond(200, { verified: true, user: null });
  await f.verifyEmail(f.form({ token }));
  assert.equal(f.state.user.id, "parent-one");
  assert.equal(f.state.user.emailVerificationRequired, true);
  assert.match(f.renderEmailVerification(new URLSearchParams()), /signed-in account.*still needs verification/);
});

test("expired verification links leave a readable error, remove the token and offer resend to the signed-in customer", async () => {
  const f = fixture();
  f.pending();
  f.location.hash = `#/verify-email?token=${"c".repeat(64)}`;
  f.respond(400, { error: "This verification link has expired. Request a new email." });
  await f.verifyEmail(f.form({ token: "c".repeat(64) }));
  assert.equal(f.state.user.emailVerificationRequired, true);
  assert.equal(f.state.verificationBusy, false);
  const html = f.renderEmailVerification(new URLSearchParams());
  assert.match(html, /has expired/);
  assert.match(html, /Resend verification email/);
  assert.deepEqual(f.replacements, ["#/verify-email"]);
});

test("a verification response cannot replace a route the customer has already left", async () => {
  const f = fixture();
  f.location.hash = "#/materials";
  f.respond(200, { verified: true, user: null, message: "Email verified." });
  await f.verifyEmail(f.form({ token: "d".repeat(64) }));
  assert.equal(f.location.hash, "#/materials");
  assert.deepEqual(f.replacements, []);
});

test("maintenance polling leaves the explicit verification page open but reloads normal browsing", async () => {
  const f = fixture();
  f.pending();
  f.state.adminData = null;
  f.location.hash = "#/verify-email?token=" + "e".repeat(64);
  f.respond(200, { maintenance: { ...defaultMaintenance(), enabled: true }, bypass: false });
  await f.checkMaintenance();
  assert.deepEqual(f.reloads, []);
  assert.equal(f.calls.length, 1);
  f.location.hash = "#/materials";
  await f.checkMaintenance();
  assert.deepEqual(f.reloads, ["#/materials"]);
});

test("resend uses the current session without an editable email, and preserves rate-limit feedback", async () => {
  const f = fixture();
  await f.resendVerification();
  assert.equal(f.calls.length, 0);
  f.pending();
  f.respond(429, { error: "Please wait before requesting another verification email." });
  await f.resendVerification();
  assert.deepEqual(f.calls[0], { url: "/api/auth/resend-verification", method: "POST", body: {} });
  assert.match(f.state.verificationError, /Please wait/);
  assert.equal(f.state.verificationBusy, false);
  f.respond(200, { message: "Your account can already make purchases.", verification: { required: false } });
  await f.resendVerification();
  assert.equal(f.state.user.emailVerificationRequired, false);
  assert.equal(f.state.user.emailVerified, true);
});

test("API checkout errors preserve the verification code and mark only the signed-in customer pending", async () => {
  const f = fixture();
  f.state.user = { role: "customer", id: "parent-one" };
  f.respond(403, { code: "EMAIL_VERIFICATION_REQUIRED", error: "Verify your email before paying." });
  await assert.rejects(f.api("/api/payments/chapters/checkout", { method: "POST", body: "{}" }),
    (error) => error.code === "EMAIL_VERIFICATION_REQUIRED" && error.status === 403);
  assert.equal(f.state.user.emailVerificationRequired, true);
  assert.equal(f.state.user.emailVerified, false);
});
