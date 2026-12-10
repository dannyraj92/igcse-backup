require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createAppServer, createStore } = require("../server");

const tutorEmail = "reply-tutor@example.test";
const enquiry = (overrides = {}) => ({
  id: "enq_reply_fixture",
  name: "QA Enquiry Contact",
  email: "private-enquiry-contact@example.test",
  phone: "+60 12 345 6789",
  year: "Year 10",
  subject: "Physics",
  tutorId: "tutor_reply_fixture",
  tutorName: "QA Physics Tutor",
  time: "Friday after 6pm",
  notes: "Please discuss exam preparation.\nOnline lessons preferred.",
  status: "contacted",
  createdAt: "2026-12-01T08:30:00.000Z",
  ...overrides,
});
const replyBody = (overrides = {}) => ({
  requestId: crypto.randomUUID(),
  subject: "Your Physics tuition enquiry",
  message: "Hi QA Parent,\n\nWe can discuss Friday lessons.\n\nIGCSE Library",
  ...overrides,
});

async function fixture(context, injectedMailer) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-enquiry-replies-"));
  const dbPath = path.join(directory, "db.json");
  const storagePath = path.join(directory, "materials");
  const store = createStore(dbPath, storagePath);
  const calls = [];
  const mailer = injectedMailer || {
    configured: true,
    async send(message) {
      calls.push({ ...message });
      return "fixture-provider-accepted";
    },
  };
  store.update((database) => {
    database.enquiries = [enquiry()];
    database.users.push({
      ...database.users.find((user) => user.role === "customer"),
      id: "usr_reply_tutor",
      role: "tutor",
      email: tutorEmail,
      name: "QA Reply Tutor",
      tutorId: "tutor_reply_fixture",
    });
  });
  const f = { directory, dbPath, storagePath, store, calls, mailer };
  f.request = (route, method = "GET", body, cookie = "", headers = {}) => fetch(f.base + route, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  f.login = async (role = "admin") => {
    const email = role === "admin" ? process.env.STAGING_ADMIN_EMAIL :
      role === "tutor" ? tutorEmail : process.env.STAGING_CUSTOMER_EMAIL;
    const password = role === "admin" ? process.env.STAGING_ADMIN_PASSWORD :
      process.env.STAGING_CUSTOMER_PASSWORD;
    const response = await f.request("/api/auth/login", "POST", { email, password });
    assert.equal(response.status, 200);
    return response.headers.get("set-cookie").split(";")[0];
  };
  f.reply = (body, cookie = f.owner, id = "enq_reply_fixture", headers = {}) =>
    f.request(`/api/admin/enquiries/${id}/reply`, "POST", body, cookie, headers);
  f.savedEnquiry = () => store.read().enquiries.find((item) => item.id === "enq_reply_fixture");
  f.restart = async () => {
    if (f.server?.listening) await new Promise((resolve) => f.server.close(resolve));
    f.server = createAppServer({ dbPath, storagePath, mailer, emailWorker: false });
    await new Promise((resolve) => f.server.listen(0, "127.0.0.1", resolve));
    f.base = `http://127.0.0.1:${f.server.address().port}`;
    f.owner = await f.login();
  };
  context.after(async () => {
    if (f.server?.listening) await new Promise((resolve) => f.server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  await f.restart();
  return f;
}

function assertSummary(summary, body, status, recipient = enquiry().email) {
  assert.equal(summary.id, body.requestId);
  assert.equal(summary.to, recipient);
  assert.equal(summary.subject, body.subject);
  assert.equal(summary.status, status);
  assert.ok(Number.isFinite(Date.parse(summary.createdAt)));
  if (status === "sent") assert.ok(Number.isFinite(Date.parse(summary.sentAt)));
  else assert.ok(!summary.sentAt);
  assert.deepEqual(Object.keys(summary).sort(), [
    "createdAt", "id", "status", "subject", "to", ...(status === "sent" ? ["sentAt"] : []),
  ].sort());
}

function withoutReplies(record) {
  const { replies, ...fields } = record;
  return fields;
}

test("only admins can send enquiry replies or read private reply data", async (context) => {
  const f = await fixture(context);
  const customer = await f.login("customer");
  const tutor = await f.login("tutor");
  const before = f.savedEnquiry();
  const body = replyBody({
    subject: "PRIVATE_REPLY_SUBJECT_MARKER",
    message: "PRIVATE_REPLY_MESSAGE_MARKER",
  });
  assert.equal((await f.reply(body, "")).status, 401);
  assert.equal((await f.reply(body, customer)).status, 403);
  assert.equal((await f.reply(body, tutor)).status, 403);
  assert.equal((await f.reply(body, f.owner, before.id, {
    Origin: "https://unrelated.example.test",
  })).status, 403);
  assert.equal(f.calls.length, 0);
  assert.deepEqual(f.savedEnquiry(), before);

  assert.equal((await f.reply(body)).status, 200);
  assert.equal((await f.request("/api/admin/data")).status, 401);
  assert.equal((await f.request("/api/admin/data", "GET", undefined, customer)).status, 403);
  assert.equal((await f.request("/api/admin/data", "GET", undefined, tutor)).status, 403);
  const dataResponse = await f.request("/api/admin/data", "GET", undefined, f.owner);
  assert.equal(dataResponse.status, 200);
  const privateData = await dataResponse.json();
  assert.equal(privateData.enquiries.find((item) => item.id === before.id).replies[0].status, "sent");
  const catalogue = await (await f.request("/api/catalog")).json();
  assert.equal(catalogue.enquiries, undefined);
  for (const secret of [before.email, body.subject, body.message]) {
    assert.ok(!JSON.stringify(catalogue).includes(secret));
  }
  assert.equal((await f.request(`/api/admin/enquiries/${before.id}/reply`)).status, 401);
});

test("a reply is persisted before transport and sends only to the stored enquiry contact", async (context) => {
  const body = replyBody({
    subject: "Physics tuition — Friday availability",
    message: "Hi QA Parent,\n\nPlain text may contain <angle brackets> & symbols.\nFriday suits us.",
  });
  let f;
  let sends = 0;
  f = await fixture(context, {
    configured: true,
    async send(message) {
      sends++;
      const saved = f.savedEnquiry().replies[0];
      assert.equal(saved.id, body.requestId);
      assert.equal(saved.to, enquiry().email);
      assert.equal(saved.subject, body.subject);
      assert.equal(saved.message, body.message);
      assert.equal(saved.status, "sending");
      assert.equal(saved.adminId, "usr_admin");
      assert.ok(Number.isFinite(Date.parse(saved.createdAt)));
      assert.deepEqual(message, { to: saved.to, subject: body.subject, text: body.message });
      return "private-fixture-provider-id";
    },
  });
  const before = f.savedEnquiry();
  const response = await f.reply(body);
  assert.equal(response.status, 200);
  const result = await response.json();
  assertSummary(result.reply, body, "sent");
  assert.equal(typeof result.message, "string");
  assert.ok(result.message.trim());
  assert.equal(sends, 1);
  const saved = f.savedEnquiry();
  assert.deepEqual(withoutReplies(saved), before);
  assert.equal(saved.replies.length, 1);
  assert.equal(saved.replies[0].message, body.message);
  assert.equal(saved.replies[0].status, "sent");
  assert.equal(saved.replies[0].sentAt, result.reply.sentAt);
  assert.ok(!JSON.stringify(result).includes("private-fixture-provider-id"));
  assert.ok(!JSON.stringify(result).includes(body.message));
  assert.equal(f.store.read().mailOutbox.length, 0);
});

test("reply validation rejects forged recipients, malformed content and unknown fields before sending", async (context) => {
  const f = await fixture(context);
  const before = f.savedEnquiry();
  const invalid = [
    { requestId: undefined },
    { requestId: "not-a-uuid" },
    { requestId: null },
    { requestId: 123 },
    { subject: undefined },
    { subject: "" },
    { subject: " \t " },
    { subject: "x".repeat(161) },
    { subject: "Subject\nBcc: attacker@example.test" },
    { subject: "Subject\rBcc: attacker@example.test" },
    { subject: "Subject\twith tab" },
    { subject: "Subject\u0000with null" },
    { subject: "Subject\u007fwith delete" },
    { subject: "Subject\u0085with next line" },
    { subject: "Subject\u2028with line separator" },
    { subject: "Subject\u2029with paragraph separator" },
    { subject: 123 },
    { subject: {} },
    { message: undefined },
    { message: "" },
    { message: " \n\t " },
    { message: "x".repeat(5001) },
    { message: null },
    { message: ["Unexpected", "array"] },
    { message: { text: "Unexpected object" } },
    { to: "attacker@example.test" },
    { cc: "attacker@example.test" },
    { bcc: "attacker@example.test" },
    { from: "attacker@example.test" },
    { html: "<p>Injected HTML</p>" },
  ];
  for (const overrides of invalid) {
    const response = await f.reply(replyBody(overrides));
    assert.equal(response.status, 400, JSON.stringify(overrides));
  }
  for (const body of [null, [], "unexpected string"]) {
    assert.equal((await f.reply(body)).status, 400);
  }
  assert.equal(f.calls.length, 0);
  assert.deepEqual(f.savedEnquiry(), before);
});

test("reply limits accept the complete subject and multiline message without truncation", async (context) => {
  const f = await fixture(context);
  const body = replyBody({
    subject: "s".repeat(160),
    message: `${"a".repeat(2499)}\n${"b".repeat(2500)}`,
  });
  const response = await f.reply(body);
  assert.equal(response.status, 200);
  assertSummary((await response.json()).reply, body, "sent");
  assert.equal(f.calls[0].subject, body.subject);
  assert.equal(f.calls[0].text, body.message);
  assert.equal(f.savedEnquiry().replies[0].message, body.message);
});

test("unknown enquiries and invalid saved email addresses do not create replies or send mail", async (context) => {
  const f = await fixture(context);
  assert.equal((await f.reply(replyBody(), f.owner, "enq_missing")).status, 404);
  for (const email of ["", "invalid-email", "first@example.test,second@example.test",
    "Parent <parent@example.test>", "parent@example.test\r\nBcc:attacker@example.test"]) {
    f.store.update((database) => { database.enquiries[0].email = email; });
    const before = f.savedEnquiry();
    assert.equal((await f.reply(replyBody())).status, 400, email);
    assert.deepEqual(f.savedEnquiry(), before);
  }
  assert.equal(f.calls.length, 0);
});

test("missing mail configuration blocks new replies while sent duplicates remain idempotent after restart", async (context) => {
  const f = await fixture(context);
  f.mailer.configured = false;
  const body = replyBody();
  const before = f.savedEnquiry();
  assert.equal((await f.reply(body)).status, 503);
  assert.equal(f.calls.length, 0);
  assert.deepEqual(f.savedEnquiry(), before);

  f.mailer.configured = true;
  const accepted = await f.reply(body);
  assert.equal(accepted.status, 200);
  const original = (await accepted.json()).reply;
  f.mailer.configured = false;
  await f.restart();
  const duplicate = await f.reply(body);
  assert.equal(duplicate.status, 200);
  assert.deepEqual((await duplicate.json()).reply, original);
  assert.equal(f.calls.length, 1);
  assert.equal(f.savedEnquiry().replies.length, 1);
});

test("repeated sent replies send once and the same request ID cannot change the content", async (context) => {
  const f = await fixture(context);
  const body = replyBody();
  const first = await f.reply(body);
  assert.equal(first.status, 200);
  const original = (await first.json()).reply;
  const duplicate = await f.reply(body);
  assert.equal(duplicate.status, 200);
  assert.deepEqual((await duplicate.json()).reply, original);
  assert.equal((await f.reply({ ...body, subject: "A different subject" })).status, 409);
  assert.equal((await f.reply({ ...body, message: "A different message" })).status, 409);
  assert.equal(f.calls.length, 1);
  assert.equal(f.savedEnquiry().replies.length, 1);
});

test("concurrent retries return sending status and never start a second transport call", async (context) => {
  let enterTransport;
  const entered = new Promise((resolve) => { enterTransport = resolve; });
  let finishTransport;
  const heldTransport = new Promise((resolve) => { finishTransport = resolve; });
  let sends = 0;
  const f = await fixture(context, {
    configured: true,
    async send() {
      sends++;
      enterTransport();
      await heldTransport;
      return "fixture-provider-accepted";
    },
  });
  const body = replyBody();
  const first = f.reply(body);
  try {
    await Promise.race([
      entered,
      first.then((response) => {
        throw new Error(`Reply completed before entering transport: ${response.status}`);
      }),
    ]);
    const duplicates = await Promise.all([f.reply(body), f.reply(body)]);
    for (const response of duplicates) {
      assert.equal(response.status, 202);
      assertSummary((await response.json()).reply, body, "sending");
    }
    assert.equal((await f.reply({ ...body, message: "Changed while sending" })).status, 409);
    assert.equal(sends, 1);
    assert.equal(f.savedEnquiry().replies.length, 1);
    assert.equal(f.savedEnquiry().replies[0].status, "sending");
  } finally {
    finishTransport();
  }
  const response = await first;
  assert.equal(response.status, 200);
  assertSummary((await response.json()).reply, body, "sent");
  assert.equal(sends, 1);
});

test("provider errors stay private and unconfirmed replies are never automatically resent", async (context) => {
  const sensitiveError = "SMTP_PASSWORD=private-fixture-secret transport smtp.internal.example";
  let sends = 0;
  const f = await fixture(context, {
    configured: true,
    async send() {
      sends++;
      throw new Error(sensitiveError);
    },
  });
  const body = replyBody();
  const before = f.savedEnquiry();
  const logged = [];
  const originalError = console.error;
  const originalWarn = console.warn;
  let response;
  let result;
  try {
    console.error = (...items) => { logged.push(items.map(String).join(" ")); };
    console.warn = (...items) => { logged.push(items.map(String).join(" ")); };
    response = await f.reply(body);
    result = await response.json();
  } finally {
    console.error = originalError;
    console.warn = originalWarn;
  }
  assert.equal(response.status, 200);
  assertSummary(result.reply, body, "unconfirmed");
  assert.equal(typeof result.message, "string");
  assert.ok(result.message.trim());
  assert.equal(f.savedEnquiry().replies[0].status, "unconfirmed");
  assert.deepEqual(withoutReplies(f.savedEnquiry()), before);
  assert.ok(!JSON.stringify([result, f.store.read(), logged]).includes(sensitiveError));
  assert.equal(f.store.read().mailOutbox.length, 0);

  await f.restart();
  const duplicate = await f.reply(body);
  assert.equal(duplicate.status, 200);
  assertSummary((await duplicate.json()).reply, body, "unconfirmed");
  assert.equal((await f.reply({ ...body, message: "Changed after uncertainty" })).status, 409);
  assert.equal(sends, 1);
  assert.equal(f.savedEnquiry().replies.length, 1);
});

test("a failure to save before sending returns an error without contacting the provider", async (context) => {
  const f = await fixture(context);
  const before = f.savedEnquiry();
  const body = replyBody();
  const rename = fs.renameSync;
  let response;
  try {
    fs.renameSync = (source, destination) => {
      if (destination === f.dbPath) throw new Error("Simulated pre-send fixture save failure");
      return rename(source, destination);
    };
    response = await f.reply(body);
  } finally {
    fs.renameSync = rename;
  }
  assert.equal(response.status, 500);
  assert.equal(f.calls.length, 0);
  assert.deepEqual(f.savedEnquiry(), before);
  assert.equal((await f.reply(body)).status, 200);
  assert.equal(f.calls.length, 1);
});

test("accepted mail with a failed status save remains unconfirmed and cannot be resent after restart", async (context) => {
  let providerAccepted = false;
  let sends = 0;
  const f = await fixture(context, {
    configured: true,
    async send() {
      sends++;
      providerAccepted = true;
      return "fixture-provider-accepted";
    },
  });
  const body = replyBody();
  const before = f.savedEnquiry();
  const rename = fs.renameSync;
  let response;
  let result;
  try {
    fs.renameSync = (source, destination) => {
      if (destination === f.dbPath && providerAccepted) {
        throw new Error("Simulated accepted-email status save failure");
      }
      return rename(source, destination);
    };
    response = await f.reply(body);
    result = await response.json();
  } finally {
    fs.renameSync = rename;
  }
  assert.equal(response.status, 200);
  assertSummary(result.reply, body, "unconfirmed");
  assert.equal(f.savedEnquiry().replies.length, 1);
  assert.equal(f.savedEnquiry().replies[0].status, "sending");
  assert.deepEqual(withoutReplies(f.savedEnquiry()), before);
  assert.equal(f.store.read().mailOutbox.length, 0);

  const duplicate = await f.reply(body);
  assert.equal(duplicate.status, 202);
  assertSummary((await duplicate.json()).reply, body, "sending");
  await f.restart();
  const restarted = await f.reply(body);
  assert.equal(restarted.status, 202);
  assertSummary((await restarted.json()).reply, body, "sending");
  assert.equal(sends, 1);
});
