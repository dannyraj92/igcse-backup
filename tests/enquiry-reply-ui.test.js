const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function attributes(markup = "") {
  const result = {};
  for (const match of markup.matchAll(/([a-z][\w-]*)(?:="([^"]*)")?/gi)) {
    result[match[1]] = (match[2] || "").replace(/&(amp|lt|gt|quot|#039);/g,
      (_, entity) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#039": "'" })[entity]);
  }
  return result;
}

function ui({ configured = true, enquiry = {} } = {}) {
  const events = {}, windowEvents = {}, requests = [], toasts = [];
  let markup = "", form = null, quickReply = null, randomIds = 0, formDataCalls = 0;
  let respond = async () => ({
    reply: { id: "reply-one", status: "sent", to: "saved@example.test", subject: "Availability" },
    message: "Email sent.",
  });
  let document;
  const node = (attrs = {}) => {
    const saved = { ...attrs };
    const value = {
      dataset: {}, hidden: Object.hasOwn(attrs, "hidden"), disabled: Object.hasOwn(attrs, "disabled"),
      readOnly: Object.hasOwn(attrs, "readonly"), isConnected: true, textContent: "", value: attrs.value || "",
      getAttribute: (name) => saved[name] ?? null,
      setAttribute(name, content) {
        saved[name] = String(content);
        if (name === "aria-expanded") this.ariaExpanded = String(content);
      },
      removeAttribute(name) { delete saved[name]; },
      focus() { document.activeElement = this; },
      classList: { add() {}, remove() {}, toggle() {} },
      closest(selector) {
        if (selector === "[data-action]") return this.dataset.action ? this : null;
        if (selector === "form" || selector === "#enquiry-reply-form") return this.form || null;
        if (selector === ".modal") return modal;
        return null;
      },
    };
    for (const [name, content] of Object.entries(attrs)) {
      if (name.startsWith("data-")) {
        value.dataset[name.slice(5).replace(/-([a-z])/g, (_, char) => char.toUpperCase())] = content;
      }
    }
    if (attrs.id) value.id = attrs.id;
    if (attrs.name) value.name = attrs.name;
    if (attrs.type) value.type = attrs.type;
    return value;
  };
  const feedback = (attrs) => {
    const value = node(attrs);
    Object.defineProperty(value, "innerHTML", {
      set() { assert.fail("Reply feedback must be assigned with textContent."); },
    });
    return value;
  };
  const opener = node(), closeButton = node();
  const modal = {
    get innerHTML() { return markup; },
    set innerHTML(value) {
      if (form) {
        form.isConnected = false;
        for (const item of form.nodes) item.isConnected = false;
      }
      markup = value;
      form = null;
      quickReply = null;
      const formMatch = value.match(/<form\b([^>]*\bid="enquiry-reply-form"[^>]*)>([\s\S]*?)<\/form>/);
      if (!formMatch) return;
      form = node(attributes(formMatch[1]));
      const controls = {};
      for (const match of formMatch[2].matchAll(/<input\b([^>]*)>|<textarea\b([^>]*)>([\s\S]*?)<\/textarea>/g)) {
        const attrs = attributes(match[1] || match[2]);
        const control = node(attrs);
        if (match[2]) control.value = match[3].replace(/&(amp|lt|gt|quot|#039);/g,
          (_, entity) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#039": "'" })[entity]);
        if (attrs.name) controls[attrs.name] = control;
        else if (attrs.id) controls[attrs.id] = control;
      }
      const buttonMatch = formMatch[2].match(/<button\b([^>]*\btype="submit"[^>]*)>([\s\S]*?)<\/button>/);
      const submit = node(attributes(buttonMatch?.[1]));
      submit.textContent = buttonMatch?.[2] || "";
      const newMatch = formMatch[2].match(/<button\b([^>]*\bdata-action="new-enquiry-reply"[^>]*)>/);
      const another = node(attributes(newMatch?.[1]));
      const statusMatch = formMatch[2].match(/<(?:p|span|div|small)\b([^>]*\bid="enquiry-reply-status"[^>]*)>/);
      const errorMatch = formMatch[2].match(/<(?:p|span|div|small)\b([^>]*\bid="enquiry-reply-error"[^>]*)>/);
      const status = feedback(attributes(statusMatch?.[1])), error = feedback(attributes(errorMatch?.[1]));
      form.controls = controls;
      form.submit = submit;
      form.status = status;
      form.error = error;
      form.another = another;
      form.nodes = [...Object.values(controls), submit, another, status, error];
      for (const control of form.nodes) control.form = form;
      form.elements = Object.assign(Object.values(controls), {
        namedItem: (name) => controls[name] || null,
      });
      form.querySelector = (selector) => {
        if (/button\[type=["']submit["']\]/.test(selector)) return submit;
        if (selector === "#enquiry-reply-status") return status;
        if (selector === "#enquiry-reply-error") return error;
        if (/data-action=["']new-enquiry-reply["']/.test(selector)) return another;
        const named = selector.match(/\[name=["']([^"']+)["']\]/);
        if (named) return controls[named[1]] || null;
        if (selector.startsWith("#")) return Object.values(controls).find((item) => item.id === selector.slice(1)) || null;
        return null;
      };
      form.querySelectorAll = (selector) => selector.includes("input") || selector.includes("textarea")
        ? Object.values(controls) : [];
      form.reset = () => Object.values(controls).forEach((control) => { control.value = control.getAttribute("value") || ""; });
      const quickMatch = value.match(/<button\b([^>]*\bdata-action="quick-enquiry-reply"[^>]*)>/);
      quickReply = node(attributes(quickMatch?.[1]));
    },
    querySelector(selector) {
      if (selector === "#enquiry-reply-form") return form;
      if (selector.includes("quick-enquiry-reply")) return quickReply;
      if (selector.startsWith("#enquiry-reply-")) return form?.querySelector(selector);
      return closeButton;
    },
    querySelectorAll: () => [],
    contains: (value) => value === form || Boolean(form?.nodes.includes(value)),
  };
  document = {
    activeElement: opener,
    body: { classList: { add() {}, remove() {} } },
    querySelector: (selector) => selector === "#modal-root" ? modal :
      selector === "#enquiry-reply-form" ? form : selector.includes("quick-enquiry-reply") ? quickReply : {},
    querySelectorAll: () => [],
    contains: (value) => Boolean(value?.isConnected),
    addEventListener: (name, callback) => (events[name] ||= []).push(callback),
  };
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8")
    .replace(/\nbootstrap\(\);\s*$/, "");
  const sandbox = {
    module: { exports: {} }, document, URLSearchParams, setTimeout() {},
    crypto: { randomUUID: () => `00000000-0000-4000-8000-${String(++randomIds).padStart(12, "0")}` },
    window: { addEventListener: (name, callback) => (windowEvents[name] ||= []).push(callback) },
    localStorage: { getItem: () => null, removeItem() {}, setItem() {} },
    location: { hash: "#/admin" },
    FormData: class {
      constructor() {
        formDataCalls++;
        throw new Error("The reply form must bypass generic FormData handling.");
      }
    },
    qaApi: async (route, options) => {
      requests.push({ route, method: options?.method, body: options?.body ? JSON.parse(options.body) : undefined });
      return respond(route, options);
    },
    qaToast: (message) => toasts.push(message),
  };
  vm.runInNewContext(`${source}
    api = qaApi; showToast = qaToast; render = () => {};
    module.exports = { state, openEnquirySubmission, sendEnquiryReply, closeModal, openModal };
  `, sandbox);
  const view = sandbox.module.exports;
  view.state.user = { id: "fixture-admin", role: "admin" };
  view.state.adminData = { enquiryEmailConfigured: configured, enquiries: [{
    id: "enquiry-one", name: "Saved parent", email: "saved@example.test", subject: "Physics",
    year: "Year 10", notes: "Saved learning goals", status: "new", ...enquiry,
  }] };
  const dispatch = async (name, target) => {
    for (const callback of events[name] || []) await callback({ target, preventDefault() {} });
  };
  return {
    view, requests, toasts, document,
    markup: () => markup,
    get form() { return form; },
    get quickReply() { return quickReply; },
    ids: () => randomIds,
    formDataCalls: () => formDataCalls,
    respond: (handler) => { respond = handler; },
    open: () => view.openEnquirySubmission(view.state.adminData.enquiries[0].id),
    clickQuick: () => dispatch("click", quickReply),
    clickAnother: () => dispatch("click", form.another),
    submit: (target = form) => dispatch("submit", target),
  };
}

function draft(f, subject = "Availability", message = "Can we arrange a lesson?\nThank you.") {
  f.open();
  f.form.controls.subject.value = subject;
  f.form.controls.message.value = message;
  return f.form;
}

function reply(status, message) {
  return { reply: { id: "reply-one", status, to: "saved@example.test", subject: "Availability" }, message };
}

test("the submission keeps saved details escaped and offers an explicit, initially hidden Quick reply form", async () => {
  const f = ui({ enquiry: {
    email: 'parent+"><img src=x onerror="bad()">@example.test',
    name: "<script>bad()</script>", notes: "<img src=x onerror=bad()>",
  } });
  f.open();
  assert.match(f.markup(), /class="application-details"/);
  assert.doesNotMatch(f.markup(), /<script>|<img/);
  assert.match(f.markup(), /&lt;script&gt;bad\(\)&lt;\/script&gt;/);
  assert.match(f.markup(), /parent\+&quot;&gt;&lt;img src=x onerror=&quot;bad\(\)&quot;&gt;@example\.test/);
  assert.match(f.markup(), /Quick reply/);
  assert.equal(f.form.hidden, true);
  assert.match(f.markup(), /To: <strong>parent\+&quot;&gt;&lt;img src=x onerror=&quot;bad\(\)&quot;&gt;@example\.test<\/strong>/);
  assert.doesNotMatch(f.markup(), /<(?:input|textarea)[^>]*name="(?:to|recipient|email)"/);
  assert.ok(f.form.controls.subject);
  assert.ok(f.form.controls.message);
  assert.deepEqual(f.requests, []);
  await f.clickQuick();
  assert.equal(f.form.hidden, false);
  assert.equal(f.quickReply.getAttribute("aria-expanded"), "true");
  assert.deepEqual(f.requests, []);
});

test("reply submission bypasses generic forms and sends only the request ID, subject and message", async () => {
  const f = ui({ enquiry: { id: "enquiry/with?characters" } });
  const form = draft(f);
  form.controls.to = { value: "forged-recipient@example.test" };
  form.dataset.to = "another-forged-recipient@example.test";
  await f.submit();
  assert.equal(f.formDataCalls(), 0);
  assert.equal(f.requests.length, 1);
  assert.equal(f.requests[0].route, "/api/admin/enquiries/enquiry%2Fwith%3Fcharacters/reply");
  assert.equal(f.requests[0].method, "POST");
  assert.deepEqual(f.requests[0].body, {
    requestId: "00000000-0000-4000-8000-000000000001",
    subject: "Availability", message: "Can we arrange a lesson?\nThank you.",
  });
  assert.equal(f.ids(), 1);
});

test("a double submit sends once and locks the draft until the response returns", async () => {
  const f = ui(), form = draft(f);
  let finish;
  f.respond(() => new Promise((resolve) => { finish = resolve; }));
  const first = f.submit();
  assert.equal(f.requests.length, 1);
  assert.equal(form.submit.disabled, true);
  assert.equal(form.controls.subject.readOnly, true);
  assert.equal(form.controls.message.readOnly, true);
  await f.submit();
  assert.equal(f.requests.length, 1);
  assert.equal(f.ids(), 1);
  finish(reply("sent", "Email sent."));
  await first;
  assert.equal(form.submit.hidden, true);
  assert.equal(form.another.hidden, false);
});

test("a network failure preserves the draft and request ID for an identical status check", async () => {
  const f = ui(), form = draft(f);
  f.respond(async () => { throw new Error("The connection was lost."); });
  await f.submit();
  const original = structuredClone(f.requests[0].body);
  assert.equal(form.controls.subject.value, original.subject);
  assert.equal(form.controls.message.value, original.message);
  assert.equal(form.error.hidden, false);
  assert.match(form.error.textContent, /could not be confirmed[\s\S]*Check email status/i);
  assert.equal(form.submit.disabled, false);
  assert.match(form.submit.textContent, /check.*(?:email|status)|(?:email|status).*check/i);
  assert.equal(form.controls.subject.readOnly, true);
  assert.equal(form.controls.message.readOnly, true);
  assert.equal(form.another.hidden, true);
  // Even a programmatic edit cannot change the payload of an uncertain send.
  form.controls.subject.value = "A different subject";
  form.controls.message.value = "A different message";
  f.respond(async () => reply("sent", "Email sent."));
  await f.submit();
  assert.equal(f.requests.length, 2);
  assert.deepEqual(f.requests[1].body, original);
  assert.equal(f.ids(), 1);
  assert.equal(form.submit.hidden, true);
});

test("an accepted sending reply offers a status check using the same payload", async () => {
  const f = ui(), form = draft(f);
  f.respond(async () => reply("sending", "Email sending is still in progress."));
  await f.submit();
  assert.equal(form.status.hidden, false);
  assert.equal(form.status.textContent, "Email sending is still in progress.");
  assert.match(form.submit.textContent, /check.*(?:email|status)|(?:email|status).*check/i);
  assert.equal(form.submit.hidden, false);
  assert.equal(form.submit.disabled, false);
  assert.equal(form.another.hidden, true);
  f.respond(async () => reply("sent", "Email sent."));
  await f.submit();
  assert.deepEqual(f.requests[1].body, f.requests[0].body);
  assert.equal(f.ids(), 1);
  assert.equal(form.submit.hidden, true);
  assert.equal(form.another.hidden, false);
  assert.equal(f.view.state.adminData.enquiries[0].replies.length, 1);
  assert.equal(f.view.state.adminData.enquiries[0].replies[0].status, "sent");
});

test("server validation preserves editable draft text, focuses its field and permits a corrected new request", async () => {
  const f = ui(), form = draft(f, "Availability", "Original draft text");
  f.respond(async () => {
    throw Object.assign(new Error("Please shorten the message."), { status: 400, field: "message" });
  });
  await f.submit();
  assert.equal(form.controls.subject.value, "Availability");
  assert.equal(form.controls.message.value, "Original draft text");
  assert.equal(form.controls.subject.readOnly, false);
  assert.equal(form.controls.message.readOnly, false);
  assert.ok(!form.replyPayload);
  assert.equal(form.submit.disabled, false);
  assert.equal(form.error.hidden, false);
  assert.equal(form.error.textContent, "Please shorten the message.");
  assert.equal(f.document.activeElement, form.controls.message);
  form.controls.message.value = "Shorter draft";
  f.respond(async () => reply("sent", "Email sent."));
  await f.submit();
  assert.notEqual(f.requests[1].body.requestId, f.requests[0].body.requestId);
  assert.equal(f.requests[1].body.message, "Shorter draft");
});

test("sent and unconfirmed results show their distinct plain-text feedback and require an explicit new composition", async () => {
  for (const [status, message] of [
    ["sent", "Email sent. <img src=x onerror=bad()>"],
    ["unconfirmed", "Delivery could not be confirmed. Check your mail service before composing another email."],
  ]) {
    const f = ui(), form = draft(f);
    f.respond(async () => reply(status, message));
    await f.submit();
    assert.equal(form.status.hidden, false);
    assert.equal(form.status.textContent, message);
    assert.equal(form.error.hidden, true);
    assert.equal(form.submit.hidden, true);
    assert.equal(form.another.hidden, false);
    assert.equal(form.controls.subject.readOnly, true);
    assert.equal(form.controls.message.readOnly, true);
    assert.equal(form.controls.message.value, "Can we arrange a lesson?\nThank you.");
    await f.clickAnother();
    assert.equal(f.requests.length, 1);
    assert.equal(form.controls.subject.readOnly, false);
    assert.equal(form.controls.message.readOnly, false);
    assert.equal(form.controls.message.value, "");
    assert.ok(!form.replyPayload);
    assert.equal(form.submit.hidden, false);
    assert.equal(form.another.hidden, true);
    form.controls.subject.value = "Another question";
    form.controls.message.value = "A separate email";
    await f.submit();
    assert.notEqual(f.requests[1].body.requestId, f.requests[0].body.requestId);
    assert.equal(f.requests[1].body.message, "A separate email");
  }
});

test("missing email configuration explains the problem and blocks even a direct submit", async () => {
  const f = ui({ configured: false }), form = draft(f);
  assert.equal(form.submit.disabled, true);
  assert.match(f.markup(), /(?:email|mail)[\s\S]*(?:not configured|unavailable|not set up|configure)/i);
  await f.submit();
  assert.deepEqual(f.requests, []);
  assert.equal(f.formDataCalls(), 0);
  assert.equal(form.controls.message.value, "Can we arrange a lesson?\nThank you.");
  assert.equal(form.submit.disabled, true);
});

test("only an admin can open or submit a reply", async () => {
  for (const user of [null, { id: "fixture-customer", role: "customer" }, { id: "fixture-tutor", role: "tutor" }]) {
    const f = ui();
    f.view.state.user = user;
    f.open();
    assert.equal(f.markup(), "");
    const admin = ui(), form = draft(admin);
    admin.view.state.user = user;
    await admin.submit(form);
    assert.deepEqual(admin.requests, []);
  }
});

test("responses arriving after sign-out or an account change cannot restore private data or feedback", async () => {
  for (const rejects of [false, true]) {
    for (const replacement of [null, { id: "another-admin", role: "admin" }, { id: "fixture-admin", role: "customer" }]) {
      const f = ui(), form = draft(f);
      let finish, fail;
      f.respond(() => new Promise((resolve, reject) => { finish = resolve; fail = reject; }));
      const pending = f.submit();
      const feedbackBefore = { status: form.status.textContent, error: form.error.textContent };
      f.view.state.user = replacement;
      f.view.state.adminData = null;
      if (rejects) fail(Object.assign(new Error("Late private error"), { status: 400, field: "message" }));
      else finish(reply("sent", "Late private response"));
      await pending;
      assert.equal(f.view.state.adminData, null);
      assert.deepEqual(f.toasts, []);
      assert.equal(form.status.textContent, feedbackBefore.status);
      assert.equal(form.error.textContent, feedbackBefore.error);
      assert.equal(form.submit.disabled, true);
      assert.equal(form.controls.subject.readOnly, true);
      assert.equal(form.controls.message.readOnly, true);
    }
  }
});

test("closing or replacing the modal prevents a late response from changing either dialog's feedback", async () => {
  for (const replace of [false, true]) {
    const f = ui(), form = draft(f);
    let finish;
    f.respond(() => new Promise((resolve) => { finish = resolve; }));
    const pending = f.submit();
    const feedbackBefore = { status: form.status.textContent, error: form.error.textContent };
    if (replace) f.view.openModal("<p>A different dialog</p>");
    else f.view.closeModal();
    const currentMarkup = f.markup();
    finish(reply("sent", "Late private response"));
    await pending;
    assert.equal(f.markup(), currentMarkup);
    assert.equal(form.status.textContent, feedbackBefore.status);
    assert.equal(form.error.textContent, feedbackBefore.error);
    assert.deepEqual(f.toasts, []);
  }
});
