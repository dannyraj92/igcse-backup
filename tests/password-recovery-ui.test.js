const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { defaultMaintenance } = require("../maintenance");

function fixture() {
  const calls = [], events = {}, windowEvents = {}, replacements = [], routes = [], reloads = [], storage = [], nodes = new Map();
  let renders = 0, formResets = 0;
  let next = { status: 200, body: { message: "If that email belongs to an eligible account, we’ll send a password-reset link." } };
  const location = { hash: "#/forgot-password", pathname: "/", reload() { reloads.push(location.hash); } };
  const sandbox = {
    module: { exports: {} }, URLSearchParams, location,
    document: {
      querySelector: (selector) => nodes.get(selector) || ({}), querySelectorAll: () => [], contains: () => true,
      addEventListener: (name, callback) => (events[name] ||= []).push(callback),
    },
    window: {
      addEventListener: (name, callback) => (windowEvents[name] ||= []).push(callback),
      history: { replaceState(_state, _title, url) { replacements.push(url); location.hash = url; } },
    },
    localStorage: {
      getItem(key) { storage.push(["get", key]); return null; },
      setItem(key, value) { storage.push(["set", key, value]); },
      removeItem(key) { storage.push(["remove", key]); },
    },
    setTimeout() {},
    fetch: async (url, options = {}) => {
      calls.push({ url, method: options.method, body: options.body ? JSON.parse(options.body) : undefined });
      const result = await next;
      return { ok: result.status < 400, status: result.status, json: async () => result.body };
    },
    qaRender() { renders++; }, qaGo(route) { routes.push(route); }, qaModal() {},
  };
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8").replace(/\nbootstrap\(\);\s*$/, "");
  vm.runInNewContext(`${source}
    render = qaRender; go = qaGo; closeModal = qaModal;
    module.exports = { state, renderSignIn, renderAdmin, renderForgotPassword, renderResetPassword,
      requestPasswordReset, resetForgottenPassword, clearPasswordRecovery, checkMaintenance };
  `, sandbox);
  const view = sandbox.module.exports;
  const form = (values = {}) => ({
    elements: { namedItem: (name) => Object.hasOwn(values, name) ? { value: values[name] } : null },
    reset() { formResets++; },
  });
  return {
    ...view, calls, events, replacements, routes, reloads, storage, location, form,
    renders: () => renders, formResets: () => formResets,
    respond(status, body) { next = { status, body }; },
    pending() {
      let resolve;
      next = new Promise((done) => { resolve = done; });
      return (status, body) => resolve({ status, body });
    },
    hash(route) {
      location.hash = route;
      for (const listener of windowEvents.hashchange || []) listener();
    },
  };
}
const token = "a".repeat(64);
const password = "A new safe password!2026";
function openReset(f, value = token) {
  f.location.hash = `#/reset-password?token=${value}`;
  return f.renderResetPassword(new URLSearchParams({ token: value }));
}

test("customer/tutor sign-in offers recovery while admin sign-in stays focused on administrator access", () => {
  const f = fixture();
  assert.match(f.renderSignIn(new URLSearchParams()), /href="#\/forgot-password">Forgot password\?/);
  assert.doesNotMatch(f.renderAdmin(), /href="#\/forgot-password">Forgot password\?/);
  assert.doesNotMatch(f.renderSignIn(new URLSearchParams({ mode: "signup" })), /Forgot password\?/);
});

test("recovery form is readable, labelled, bounded and offers Google guidance without identifying accounts", () => {
  const f = fixture();
  f.state.passwordRecovery.email = '\"><script>bad()</script>';
  const html = f.renderForgotPassword();
  assert.match(html, /id="forgot-password-form" aria-busy="false"/);
  assert.match(html, /label for="recovery-email"/);
  assert.match(html, /name="email" type="email" autocomplete="email" maxlength="254"/);
  assert.match(html, /30 minutes/);
  assert.match(html, /If you use Google, continue signing in with Google/);
  assert.match(html, /eligible account/);
  assert.doesNotMatch(html, /<script>/);
});

test("request validates email locally and posts only its normalized address", async () => {
  const f = fixture();
  await f.requestPasswordReset(f.form({ email: "not an email" }));
  assert.equal(f.calls.length, 0);
  assert.match(f.state.passwordRecovery.error, /valid email/);
  await f.requestPasswordReset(f.form({ email: "  PARENT@EXAMPLE.TEST  " }));
  assert.deepEqual(f.calls[0], { url: "/api/auth/forgot-password", method: "POST", body: { email: "parent@example.test" } });
  assert.equal(f.state.user, null);
  assert.match(f.renderForgotPassword(), /role="status"/);
});

test("pending requests disable both input and submit and duplicate clicks send only once", async () => {
  const f = fixture(), resolve = f.pending(), form = f.form({ email: "parent@example.test" });
  const first = f.requestPasswordReset(form);
  await f.requestPasswordReset(form);
  assert.equal(f.calls.length, 1);
  const html = f.renderForgotPassword();
  assert.match(html, /aria-busy="true"/);
  assert.match(html, /name="email"[^>]*disabled/);
  assert.match(html, /type="submit" disabled>Sending/);
  resolve(200, { message: "If eligible, check your inbox." });
  await first;
  assert.equal(f.state.passwordRecovery.busy, false);
  assert.equal(f.state.passwordRecovery.message, "If eligible, check your inbox.");
});

test("request rate limits or mail failures remain inline and HTML is escaped", async () => {
  const f = fixture();
  f.respond(429, { error: '<script>wait</script> Please wait before trying again.' });
  await f.requestPasswordReset(f.form({ email: "parent@example.test" }));
  assert.equal(f.state.passwordRecovery.busy, false);
  const html = f.renderForgotPassword();
  assert.match(html, /role="alert"/);
  assert.match(html, /&lt;script&gt;wait&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>/);
});

test("opening reset keeps a valid token in memory, strips its URL and never consumes it", () => {
  const f = fixture(), html = openReset(f);
  assert.equal(f.state.passwordRecovery.token, token);
  assert.deepEqual(f.replacements, ["#/reset-password"]);
  assert.equal(f.calls.length, 0);
  assert.equal(f.storage.length, 0);
  assert.match(html, /id="reset-password-form"/);
  assert.equal((html.match(/autocomplete="new-password" minlength="15" maxlength="128"/g) || []).length, 2);
  assert.equal(html.includes(token), false);
  assert.match(f.renderResetPassword(new URLSearchParams()), /id="reset-password-form"/);
});

test("malformed, missing and duplicate tokens show a new-link option without inserting their contents", () => {
  const f = fixture();
  for (const raw of ["<script>bad()</script>", "b".repeat(63), "A".repeat(64), ""]) {
    const html = openReset(f, raw);
    assert.equal(f.state.passwordRecovery.token, "");
    assert.doesNotMatch(html, /id="reset-password-form"|<script>/);
    assert.match(html, /Request a new reset link/);
  }
  f.renderResetPassword(new URLSearchParams(`token=${token}&token=${"b".repeat(64)}`));
  assert.equal(f.state.passwordRecovery.token, "");
  assert.equal(f.calls.length, 0);
});

test("reset validates password bounds and confirmation before any API call", async () => {
  const f = fixture();
  openReset(f);
  for (const [newPassword, confirmPassword, message] of [
    ["short", "short", /between 15 and 128/],
    ["x".repeat(129), "x".repeat(129), /between 15 and 128/],
    [password, password + "different", /do not match/],
  ]) {
    await f.resetForgottenPassword(f.form({ newPassword, confirmPassword }));
    assert.match(f.state.passwordRecovery.error, message);
  }
  assert.equal(f.calls.length, 0);
});

test("successful reset posts once, clears private cached state and leaves the user signed out", async () => {
  const f = fixture();
  openReset(f);
  f.state.user = { id: "customer-one", role: "customer" };
  f.state.adminData = { private: "previous account data" };
  f.state.staffData = { private: "staff account data" };
  f.state.chapters = { resourceIds: [1], resources: [{ id: 1 }], orders: ["private-order"], pending: null };
  f.respond(200, { message: "Your password has been reset. Sign in with your new password." });
  await f.resetForgottenPassword(f.form({ newPassword: password, confirmPassword: password }));
  assert.deepEqual(f.calls[0], { url: "/api/auth/reset-password", method: "POST", body: { token, newPassword: password, confirmPassword: password } });
  assert.equal(f.state.user, null);
  assert.equal(f.state.adminData, null);
  assert.equal(f.state.staffData, null);
  assert.equal(f.state.chapters.orders.length, 0);
  assert.equal(f.state.passwordRecovery.token, "");
  assert.equal(f.state.passwordRecovery.complete, true);
  assert.equal(f.formResets(), 1);
  const html = f.renderResetPassword(new URLSearchParams());
  assert.match(html, /Password reset/);
  assert.match(html, /href="#\/signin"/);
  assert.doesNotMatch(html, /href="#\/admin"/);
  assert.doesNotMatch(html, /id="reset-password-form"/);
  assert.equal(f.routes.length, 0);
  assert.equal(f.storage.some((entry) => entry.includes(token) || entry.includes(password)), false);
});

test("invalid/used links are discarded while password field errors allow another attempt", async () => {
  const f = fixture();
  openReset(f);
  f.respond(400, { error: "Use a different password.", field: "newPassword" });
  await f.resetForgottenPassword(f.form({ newPassword: password, confirmPassword: password }));
  assert.equal(f.state.passwordRecovery.token, token);
  assert.match(f.renderResetPassword(new URLSearchParams()), /id="reset-password-form"/);
  f.respond(400, { error: "This reset link is invalid, expired or already used.", field: "token" });
  await f.resetForgottenPassword(f.form({ newPassword: password, confirmPassword: password }));
  assert.equal(f.state.passwordRecovery.token, "");
  const html = f.renderResetPassword(new URLSearchParams());
  assert.match(html, /expired or already used/);
  assert.doesNotMatch(html, /id="reset-password-form"/);
  assert.match(html, /Request a new reset link/);
});

test("reset pending state blocks repeat submissions and an older response cannot replace a newer link", async () => {
  const f = fixture();
  openReset(f);
  const resolve = f.pending(), form = f.form({ newPassword: password, confirmPassword: password });
  const first = f.resetForgottenPassword(form);
  await f.resetForgottenPassword(form);
  assert.equal(f.calls.length, 1);
  assert.match(f.renderResetPassword(new URLSearchParams()), /type="submit" disabled>Saving/);
  openReset(f, "b".repeat(64));
  resolve(400, { error: "Old token failure", field: "token" });
  await first;
  assert.equal(f.state.passwordRecovery.token, "b".repeat(64));
  assert.equal(f.state.passwordRecovery.error, "");
  assert.equal(f.state.passwordRecovery.busy, false);
});

test("leaving recovery clears its token and an in-flight request cannot replace the new page", async () => {
  const f = fixture(), resolve = f.pending();
  const first = f.requestPasswordReset(f.form({ email: "parent@example.test" }));
  f.hash("#/materials");
  const renders = f.renders();
  resolve(200, { message: "Old response" });
  await first;
  assert.equal(f.renders(), renders);
  assert.equal(f.state.passwordRecovery.message, "");
  openReset(f);
  f.hash("#/materials");
  assert.equal(f.state.passwordRecovery.token, "");
});

test("maintenance polling keeps both recovery routes available while protecting browsing", async () => {
  const f = fixture();
  f.respond(200, { maintenance: { ...defaultMaintenance(), enabled: true }, bypass: false });
  for (const route of ["#/forgot-password", "#/reset-password"]) {
    f.location.hash = route;
    await f.checkMaintenance();
  }
  assert.deepEqual(f.reloads, []);
  f.location.hash = "#/materials";
  await f.checkMaintenance();
  assert.deepEqual(f.reloads, ["#/materials"]);
});
