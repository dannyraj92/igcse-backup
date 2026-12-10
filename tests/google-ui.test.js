const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function ui(intent = "signin", { withLibrary = true } = {}) {
  const callbacks = [];
  const requests = [];
  const renders = [];
  const success = [];
  const button = { inert: false, replaceChildren() {} };
  const message = { textContent: "", classList: { toggle() {} }, setAttribute() {} };
  const retry = { hidden: true };
  const root = {
    dataset: { googleIntent: intent }, isConnected: true,
    querySelector: (selector) => ({ ".google-button": button, ".google-feedback": message, ".google-retry": retry })[selector],
    getBoundingClientRect: () => ({ width: 310 }),
  };
  let script;
  const google = {
    initialize: (options) => callbacks.push(options),
    renderButton: (_host, options) => renders.push(options),
  };
  const sandbox = {
    window: withLibrary ? { google: { accounts: { id: google } } } : {},
    document: { createElement: () => ({ remove() {} }), head: { append(value) { script = value; } } },
    setTimeout, clearTimeout,
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "google-signin.js"), "utf8"), sandbox);
  const options = {
    async api(endpoint, request) {
      requests.push({ endpoint, body: JSON.parse(request.body) });
      if (endpoint.endsWith("/challenge")) return { nonce: "server-nonce", clientId: "configured-client" };
      return { user: { id: "existing-customer" } };
    },
    onSuccess: (result) => success.push(result),
  };
  return { api: sandbox.window.GoogleSignIn, root, options, callbacks, requests, renders, success, button, message, retry, getScript: () => script };
}

test("Google button uses the server's client ID and nonce, sends only the credential and ignores duplicate callbacks", async () => {
  const view = ui();
  await view.api.mount(view.root, view.options);
  assert.equal(view.callbacks[0].client_id, "configured-client");
  assert.equal(view.callbacks[0].nonce, "server-nonce");
  assert.equal(view.callbacks[0].auto_select, false);
  assert.equal(view.callbacks[0].ux_mode, "popup");
  assert.equal(view.renders[0].text, "continue_with");
  assert.equal(view.renders[0].locale, "en");
  assert.equal(view.renders[0].width, 310);
  await Promise.all([1, 2].map(() => view.callbacks[0].callback({ credential: "test-only-token", email: "ignored" })));
  assert.equal(view.requests.filter((request) => request.endpoint.endsWith("/credential")).length, 1);
  assert.deepEqual(view.requests[1].body, { credential: "test-only-token" });
  assert.equal(view.success.length, 1);
});

test("Google callbacks from old routes and disconnected forms cannot change the account", async () => {
  const view = ui();
  await view.api.mount(view.root, view.options);
  view.api.reset();
  await view.callbacks[0].callback({ credential: "stale-token" });
  assert.equal(view.requests.length, 1);
  await view.api.mount(view.root, view.options);
  view.root.isConnected = false;
  await view.callbacks[1].callback({ credential: "stale-token" });
  assert.equal(view.requests.length, 2);
  assert.equal(view.success.length, 0);
});

test("linking uses only the password-verified server challenge and asks for reauthentication if it fails", async () => {
  const view = ui("link");
  view.options.challenge = { nonce: "reauthenticated-nonce", clientId: "configured-client" };
  view.options.api = async (endpoint, request) => {
    view.requests.push({ endpoint, body: JSON.parse(request.body) });
    throw new Error("Google sign-in has expired.");
  };
  await view.api.mount(view.root, view.options);
  assert.equal(view.requests.length, 0);
  assert.equal(view.callbacks[0].nonce, "reauthenticated-nonce");
  assert.equal(view.renders[0].locale, "en");
  await view.callbacks[0].callback({ credential: "test-token" });
  assert.match(view.message.textContent, /Verify your website password again/);
  assert.equal(view.retry.hidden, true);
  assert.equal(view.success.length, 0);
});

test("blocked Google scripts show a readable error and keep a retry available", async () => {
  const view = ui("signin", { withLibrary: false });
  const pending = view.api.mount(view.root, view.options);
  assert.equal(view.getScript().src, "https://accounts.google.com/gsi/client?hl=en");
  view.getScript().onerror();
  await pending;
  assert.match(view.message.textContent, /internet connection or use email and password/);
  assert.equal(view.retry.hidden, false);
  assert.equal(view.requests.length, 0);
});
