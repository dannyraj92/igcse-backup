require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const vm = require("node:vm");
const { createCanvas } = require("@napi-rs/canvas");
const { createAppServer, createStore } = require("../server");
const {
  normaliseApplication, validatePhoto, validateResume, privateApplicationFile,
} = require("../tutor-applications");
const { applicationEmails, createMailer, createOutboxWorker } = require("../email-service");
const applicationValidation = require("../application-validation");

const photo = createCanvas(120, 120).toBuffer("image/png");
const pdf = fs.readFileSync(path.join(__dirname, "fixtures/renderer-sample.pdf"));
const upload = (name, bytes, type = "application/octet-stream") =>
  ({ name, data: `data:${type};base64,${bytes.toString("base64")}` });
const application = (overrides = {}) => ({
  requestId: crypto.randomUUID(), name: "QA Applicant", email: "applicant@example.test",
  mobileNumber: "+60 12 345 6789", qualifications: "BSc Physics\nTeaching qualification",
  experience: "Five years teaching IGCSE.", subjects: ["Mathematics", "Physics"],
  yearGroups: ["Year 7", "Year 11"], consent: true, website: "",
  profilePhoto: upload("qa-photo.png", photo, "image/png"),
  resume: upload("qa-cv.pdf", pdf, "application/pdf"), ...overrides,
});
async function request(base, route, method = "GET", body, cookie = "", headers = {}) {
  return fetch(base + route, {
    method, headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(cookie ? { Cookie: cookie } : {}), ...headers,
    }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
async function login(base, email, password) {
  const response = await request(base, "/api/auth/login", "POST", { email, password });
  assert.equal(response.status, 200);
  return response.headers.get("set-cookie").split(";")[0];
}
async function fixture(context, mailer = { configured: false }) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-applications-"));
  const dbPath = path.join(directory, "db.json");
  const storagePath = path.join(directory, "materials");
  const store = createStore(dbPath, storagePath);
  const server = createAppServer({ dbPath, storagePath, mailer, emailWorker: false });
  context.after(async () => {
    if (server.listening) await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { store, directory, dbPath, storagePath, server, base: `http://127.0.0.1:${server.address().port}` };
}

test("applications map to private tutor fields, persist uploads and require approval before access", async (context) => {
  const { store, directory, dbPath, storagePath, base } = await fixture(context);
  const original = store.read();
  const payload = application();
  const response = await request(base, "/api/tutor-applications", "POST", payload);
  assert.equal(response.status, 201);
  const receipt = await response.json();
  assert.match(receipt.message, /Thank you/);
  assert.equal(receipt.confirmationEmail, "pending");
  assert.equal(receipt.name, undefined);
  assert.equal(receipt.email, undefined);
  const saved = store.read();
  assert.equal(saved.tutors.length, 1);
  assert.equal(saved.mailOutbox.length, 2);
  const tutor = saved.tutors[0];
  for (const key of ["name", "email", "mobileNumber", "qualifications", "experience", "subjects", "yearGroups"]) {
    assert.deepEqual(tutor[key], payload[key]);
  }
  assert.equal(tutor.applicationStatus, "pending");
  assert.equal(tutor.applicationId, receipt.applicationId);
  assert.deepEqual(saved.users, original.users);
  for (const key of ["resources", "plans", "subscriptions", "homepage", "enquiries", "webhookEvents"]) {
    assert.deepEqual(saved[key], original[key], key);
  }
  const files = path.join(directory, "tutor-applications");
  assert.equal(fs.readdirSync(files).length, 2);
  assert.equal(fs.statSync(path.join(files, tutor.profilePhoto.storedFile)).mode & 0o777, 0o600);
  assert.equal(fs.statSync(files).mode & 0o777, 0o700);
  assert.deepEqual(fs.readFileSync(path.join(files, tutor.resume.storedFile)), pdf);
  const repeated = await request(base, "/api/tutor-applications", "POST", payload);
  assert.equal(repeated.status, 200);
  assert.equal((await repeated.json()).applicationId, tutor.applicationId);
  assert.equal(store.read().mailOutbox.length, 2);
  assert.equal(fs.readdirSync(files).length, 2);
  const duplicate = await request(base, "/api/tutor-applications", "POST", application());
  assert.equal(duplicate.status, 409);
  assert.equal(store.read().tutors.length, 1);
  const publicCatalogue = await (await request(base, "/api/catalog")).json();
  assert.equal(publicCatalogue.tutors, undefined);
  assert.doesNotMatch(JSON.stringify(publicCatalogue), /QA Applicant|applicant@example/);
  const owner = await login(base, process.env.STAGING_ADMIN_EMAIL, process.env.STAGING_ADMIN_PASSWORD);
  const customer = await login(base, process.env.STAGING_CUSTOMER_EMAIL, process.env.STAGING_CUSTOMER_PASSWORD);
  const fileRoute = `/api/admin/tutors/${tutor.id}/files/`;
  for (const kind of ["photo", "resume"]) {
    assert.equal((await request(base, fileRoute + kind)).status, 401);
    assert.equal((await request(base, fileRoute + kind, "GET", undefined, customer)).status, 403);
    const file = await request(base, fileRoute + kind, "GET", undefined, owner);
    assert.equal(file.status, 200);
    assert.match(file.headers.get("cache-control"), /no-store/);
    assert.equal(file.headers.get("x-content-type-options"), "nosniff");
    assert.match(file.headers.get("content-disposition"), kind === "resume" ? /attachment/ : /inline/);
    assert.ok((await file.arrayBuffer()).byteLength > 0);
  }
  const leaked = await request(base, `/storage/tutor-applications/${tutor.resume.storedFile}`);
  assert.match(leaked.headers.get("content-type"), /text\/html/);
  assert.equal((await request(base, "/api/admin/data", "GET", undefined, customer)).status, 403);
  const data = await (await request(base, "/api/admin/data", "GET", undefined, owner)).json();
  assert.equal(data.applicationEmailConfigured, false);
  assert.equal(data.applicationEmails[tutor.applicationId].admin.status, "pending");
  assert.equal((await request(base, `/api/admin/tutors/${tutor.id}/retry-emails`, "POST", {}, owner)).status, 503);
  const invalidPhotoEdit = await request(base, `/api/admin/tutors/${tutor.id}`, "PUT", {
    profilePhoto: { storedFile: "../unsafe.png" },
  }, owner);
  assert.equal(invalidPhotoEdit.status, 400);
  const edited = await request(base, `/api/admin/tutors/${tutor.id}`, "PUT", {
    name: "Reviewed QA Applicant", qualifications: "Updated qualifications", experience: "Updated experience",
    yearGroups: ["Year 10"], applicationStatus: "approved",
  }, owner);
  assert.equal(edited.status, 200);
  const editedTutor = (await edited.json()).tutor;
  assert.equal(editedTutor.applicationStatus, "pending");
  assert.deepEqual(editedTutor.profilePhoto, tutor.profilePhoto);
  assert.deepEqual(editedTutor.resume, tutor.resume);
  const reopened = createStore(dbPath, storagePath).read();
  assert.equal(reopened.tutors[0].qualifications, "Updated qualifications");
  assert.equal(reopened.tutors[0].experience, "Updated experience");
  assert.deepEqual(reopened.tutors[0].yearGroups, ["Year 10"]);
  assert.deepEqual(reopened.users, original.users);
  const loginBody = { email: "tutor-applicant@example.test", password: "TestOnlyNewTutor!2026" };
  assert.equal((await request(base, `/api/admin/tutors/${tutor.id}/login`, "POST", loginBody, owner)).status, 409);
  const decision = `/api/admin/tutors/${tutor.id}/application`;
  assert.equal((await request(base, decision, "PUT", { status: "approved" }, customer)).status, 403);
  assert.equal((await request(base, decision, "PUT", { status: "anything" }, owner)).status, 400);
  assert.equal((await request(base, decision, "PUT", { status: "approved" }, owner)).status, 200);
  assert.equal((await request(base, decision, "PUT", { status: "declined" }, owner)).status, 409);
  assert.equal(store.read().users.length, original.users.length);
  assert.equal((await request(base, `/api/admin/tutors/${tutor.id}/login`, "POST", loginBody, owner)).status, 201);
  const staff = await login(base, loginBody.email, loginBody.password);
  assert.equal((await request(base, fileRoute + "resume", "GET", undefined, staff)).status, 403);
  assert.equal((await request(base, "/api/admin/data", "GET", undefined, staff)).status, 403);
});

test("applications without a profile photo still save the private CV, queue emails and can be approved", async (context) => {
  const { store, directory, dbPath, storagePath, base } = await fixture(context);
  const files = path.join(directory, "tutor-applications");
  const owner = await login(base, process.env.STAGING_ADMIN_EMAIL, process.env.STAGING_ADMIN_PASSWORD);
  for (const [index, profilePhoto] of [undefined, null].entries()) {
    const payload = application({ email: `no-photo-${index}@example.test`, profilePhoto });
    const response = await request(base, "/api/tutor-applications", "POST", payload);
    assert.equal(response.status, 201);
    const receipt = await response.json();
    assert.match(receipt.message, /Thank you/);
    const tutor = store.read().tutors.find((item) => item.applicationId === receipt.applicationId);
    assert.equal(tutor.profilePhoto, null);
    assert.equal(tutor.applicationStatus, "pending");
    assert.deepEqual(fs.readFileSync(path.join(files, tutor.resume.storedFile)), pdf);
    assert.equal(fs.readdirSync(files).length, index + 1);
    assert.equal(fs.statSync(path.join(files, tutor.resume.storedFile)).mode & 0o777, 0o600);
    assert.equal((await request(base, `/api/admin/tutors/${tutor.id}/files/photo`, "GET", undefined, owner)).status, 404);
    assert.equal((await request(base, `/api/admin/tutors/${tutor.id}/files/resume`, "GET", undefined, owner)).status, 200);
    assert.equal((await request(base, "/api/tutor-applications", "POST", payload)).status, 200);
    assert.equal(fs.readdirSync(files).length, index + 1);
    assert.equal((await request(base, `/api/admin/tutors/${tutor.id}/application`, "PUT", { status: "approved" }, owner)).status, 200);
  }
  assert.equal(store.read().mailOutbox.length, 4);
  assert.equal(createStore(dbPath, storagePath).read().tutors.length, 2);
  const before = store.read();
  for (const changes of [
    { profilePhoto: null, resume: undefined },
    { profilePhoto: {} },
  ]) {
    assert.equal((await request(base, "/api/tutor-applications", "POST", application(changes))).status, 400);
  }
  assert.deepEqual(store.read(), before);
  assert.equal(fs.readdirSync(files).length, 2);
});

test("public application input, uploads, honeypot and attempt limits are validated before saving", async (context) => {
  const { store, base, directory } = await fixture(context);
  const before = store.read();
  const invalid = [
    { name: " " }, { email: "bad-email" }, { mobileNumber: "abc" }, { qualifications: "x".repeat(5001) },
    { subjects: ["Biology"] }, { yearGroups: [] }, { consent: false }, { website: "bot-spam" },
    { profilePhoto: upload("fake.png", Buffer.from("<svg/>"), "image/png") },
    { resume: upload("fake.pdf", Buffer.from("<script/>"), "application/pdf") },
  ];
  for (const changes of invalid) {
    const response = await request(base, "/api/tutor-applications", "POST", application(changes));
    assert.equal(response.status, 400);
  }
  const limited = await request(base, "/api/tutor-applications", "POST", application(), "", { "X-Forwarded-For": "fake-ip" });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "3600");
  assert.deepEqual(store.read(), before);
  assert.equal(fs.existsSync(path.join(directory, "tutor-applications")), false);
});

test("all required fields reject missing or invalid values before files or emails are saved", async (context) => {
  const { store, base, directory } = await fixture(context);
  const before = store.read();
  const invalid = [
    ["name", { name: " \t " }],
    ["email", { email: "applicant..name@example.test" }],
    ["mobileNumber", { mobileNumber: "++60 12 345 6789" }],
    ["qualifications", { qualifications: " \n " }],
    ["experience", { experience: "" }],
    ["subjects", { subjects: [] }],
    ["yearGroups", { yearGroups: [] }],
    ["consent", { consent: false }],
  ];
  for (const [field, changes] of invalid) {
    const response = await request(base, "/api/tutor-applications", "POST", application({ profilePhoto: null, ...changes }));
    assert.equal(response.status, 400, field);
    const error = await response.json();
    assert.equal(error.field, field);
    assert.ok(error.error.length > 0);
  }
  for (const resume of [undefined, upload("empty.pdf", Buffer.alloc(0), "application/pdf")]) {
    assert.equal((await request(base, "/api/tutor-applications", "POST", application({ profilePhoto: null, resume }))).status, 400);
  }
  assert.deepEqual(store.read(), before);
  assert.equal(fs.existsSync(path.join(directory, "tutor-applications")), false);
  const script = await request(base, "/application-validation.js");
  assert.match(script.headers.get("content-type"), /javascript/);
  assert.match(await script.text(), /validateApplicationFields/);
});

test("shared required-field, email and phone checks accept ordinary formats and reject malformed input", () => {
  for (const field of ["name", "email", "mobileNumber", "qualifications", "experience", "subjects", "yearGroups", "consent"]) {
    for (const value of [undefined, null, "", " \n "]) {
      const result = applicationValidation.validateApplicationFields(application({ [field]: value }));
      assert.ok(result.errors.some((error) => error.field === field), `${field}: ${String(value)}`);
      assert.throws(() => normaliseApplication(application({ [field]: value })), { statusCode: 400, field });
    }
  }
  for (const email of [
    "bad-email", "name@localhost", ".name@example.test", "name.@example.test",
    "name..test@example.test", "name@example..test", "name@-example.test",
    "name@example-.test", "name@exa_mple.test", "a b@example.test",
    "name@example.123", "a".repeat(65) + "@example.test",
    "name@" + "a".repeat(64) + ".test", "name@example.test,other@example.test",
  ]) {
    assert.throws(() => normaliseApplication(application({ email })), { statusCode: 400, field: "email" }, email);
  }
  for (const email of ["name@example.test", "Name+tag@sub.example.test", "o'neill@example.test", "name@xn--bcher-kva.test"]) {
    const result = normaliseApplication(application({ email: ` ${email} ` }));
    assert.equal(result.email, email.toLowerCase());
  }
  for (const mobileNumber of [
    "abc", "123456", "1234567890123456", "++60123456789", "6012+3456789",
    "+0123456789", "0000000000", "1111111111", "(60123456789",
    "60123456789)", "+60 ()123456789", "+60 ((12))3456789",
    "+60 12 345 6789 ext 2", "60123456789-", "6012\n3456789",
  ]) {
    assert.throws(() => normaliseApplication(application({ mobileNumber })), { statusCode: 400, field: "mobileNumber" }, mobileNumber);
  }
  for (const mobileNumber of ["0123456789", "+60 12 345 6789", "+60 (12) 345-6789", "03-1234 5678", "+44 20 7946 0958"]) {
    assert.equal(normaliseApplication(application({ mobileNumber })).mobileNumber, mobileNumber);
  }
  for (const name of ["李伟", "Nur Aisyah binti Ali", "O’Neill", "Jean-Luc Martin"]) {
    assert.equal(normaliseApplication(application({ name })).name, name);
  }
  for (const changes of [
    { name: "12345" }, { name: "\u0000Applicant" }, { name: "A".repeat(101) },
    { qualifications: "x".repeat(5001) }, { experience: "x".repeat(5001) },
    { subjects: ["Physics", "Physics"] }, { subjects: ["Biology"] },
    { yearGroups: ["Year 12"] }, { yearGroups: ["Year 7", "Year 7"] },
    { consent: "true" },
  ]) {
    assert.throws(() => normaliseApplication(application(changes)), { statusCode: 400 });
  }
});

test("cross-site submissions and declining applications cannot grant tutor access", async (context) => {
  const { store, base } = await fixture(context);
  assert.equal((await request(base, "/api/tutor-applications", "POST", application(), "", { Origin: "https://unrelated.example" })).status, 403);
  const response = await request(base, "/api/tutor-applications", "POST", application());
  assert.equal(response.status, 201);
  const owner = await login(base, process.env.STAGING_ADMIN_EMAIL, process.env.STAGING_ADMIN_PASSWORD);
  const tutor = store.read().tutors[0];
  assert.equal((await request(base, `/api/admin/tutors/${tutor.id}/application`, "PUT", { status: "declined" }, owner)).status, 200);
  assert.equal((await request(base, `/api/admin/tutors/${tutor.id}/login`, "POST", {
    email: tutor.email, password: "TestOnlyDeclined!2026",
  }, owner)).status, 409);
  assert.equal(store.read().users.length, 2);
});

function docxFixture(macro = false) {
  const entries = [
    ["[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
    ["word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>QA CV</w:t></w:r></w:p></w:body></w:document>'],
    ...(macro ? [["word/vbaProject.bin", "unsafe"]] : []),
  ];
  let offset = 0;
  const local = [], central = [];
  for (const [name, text] of entries) {
    const filename = Buffer.from(name), data = Buffer.from(text);
    const crc = require("node:zlib").crc32(data);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(filename.length, 26);
    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50, 0);
    directory.writeUInt16LE(20, 4);
    directory.writeUInt16LE(20, 6);
    directory.writeUInt32LE(crc, 16);
    directory.writeUInt32LE(data.length, 20);
    directory.writeUInt32LE(data.length, 24);
    directory.writeUInt16LE(filename.length, 28);
    directory.writeUInt32LE(offset, 42);
    local.push(header, filename, data);
    central.push(directory, filename);
    offset += header.length + filename.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(Buffer.concat(central).length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, ...central, end]);
}

test("raster photos are re-encoded and CV types, size and private file paths are checked", async () => {
  assert.equal(normaliseApplication(application()).mobileNumber, "+60 12 345 6789");
  const encoded = await validatePhoto(upload("portrait.png", photo));
  assert.equal(encoded.type, "image/png");
  assert.equal(encoded.extension, ".png");
  const jpg = createCanvas(100, 100).toBuffer("image/jpeg");
  assert.equal((await validatePhoto(upload("portrait.jpg", jpg))).extension, ".png");
  assert.equal((await validateResume(upload("cv.docx", docxFixture()))).type,
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  await assert.rejects(validateResume(upload("cv.docx", docxFixture(true))), /unsupported/);
  await assert.rejects(validateResume(upload("cv.docx", Buffer.from("PK not a Word file"))), { statusCode: 400 });
  await assert.rejects(validateResume(upload("cv.doc", Buffer.from("not a Word file"))), { statusCode: 400 });
  await assert.rejects(validatePhoto(upload("portrait.svg", Buffer.from("<svg/>"))), { statusCode: 400 });
  await assert.rejects(validatePhoto(upload("big.png", Buffer.alloc(2 * 1024 * 1024 + 1))), { statusCode: 400 });
  await assert.rejects(validateResume(upload("big.pdf", Buffer.alloc(5 * 1024 * 1024 + 1))), { statusCode: 400 });
  assert.throws(() => privateApplicationFile("/tmp", { storedFile: "../outside.pdf" }), { statusCode: 404 });
});

test("both emails are queued atomically and failed delivery can be retried without resending accepted emails", async (context) => {
  const { store, base } = await fixture(context);
  await request(base, "/api/tutor-applications", "POST", application());
  const jobs = store.read().mailOutbox;
  assert.equal(jobs.length, 2);
  assert.equal(jobs.find((job) => job.kind === "admin").to, process.env.STAGING_ADMIN_EMAIL);
  assert.equal(jobs.find((job) => job.kind === "applicant").to, "applicant@example.test");
  assert.match(jobs.find((job) => job.kind === "applicant").text, /confirms receipt only/);
  assert.equal(applicationEmails(store.read().tutors[0], "notifications@example.test", "https://library.example")[0].to,
    "notifications@example.test");
  const sent = [];
  let rejectApplicant = true;
  const worker = createOutboxWorker(store, {
    configured: true,
    async send(job) {
      if (job.kind === "applicant" && rejectApplicant) throw new Error("Do not expose secret SMTP fixture");
      sent.push(job.kind);
      return "provider-id";
    },
  });
  await worker.flush();
  assert.deepEqual(sent, ["admin"]);
  assert.equal(store.read().mailOutbox.find((job) => job.kind === "admin").status, "sent");
  assert.equal(store.read().mailOutbox.find((job) => job.kind === "applicant").status, "pending");
  assert.doesNotMatch(JSON.stringify(store.read().mailOutbox), /secret SMTP/);
  rejectApplicant = false;
  await worker.flush(jobs[0].applicationId, true);
  await worker.flush(jobs[0].applicationId, true);
  assert.deepEqual(sent, ["admin", "applicant"]);
  assert.equal(store.read().mailOutbox.every((job) => job.status === "sent"), true);
});

test("SMTP settings use TLS and report provider rejection instead of claiming delivery", async (context) => {
  assert.equal(createMailer({}).configured, false);
  const nodemailer = require("nodemailer");
  const original = nodemailer.createTransport;
  context.after(() => { nodemailer.createTransport = original; });
  const options = [], messages = [];
  let accepted = true;
  nodemailer.createTransport = (settings) => {
    options.push(settings);
    return { async sendMail(message) {
      messages.push(message);
      return { accepted: accepted ? [message.to] : [], messageId: "qa-smtp-message" };
    } };
  };
  const env = {
    SMTP_HOST: "smtp.example.test", SMTP_USER: "mailbox@example.test",
    SMTP_PASSWORD: "DummyTestPassword", MAIL_FROM: "mailbox@example.test",
  };
  const implicit = createMailer({ ...env, SMTP_PORT: "465" });
  assert.equal(implicit.configured, true);
  assert.equal(await implicit.send({ to: "applicant@example.test", subject: "QA", text: "QA receipt" }), "qa-smtp-message");
  assert.equal(options[0].secure, true);
  assert.equal(messages[0].from.address, env.MAIL_FROM);
  const startTls = createMailer({ ...env, SMTP_PORT: "587" });
  await startTls.send({ to: "applicant@example.test", subject: "QA", text: "QA" });
  assert.equal(options[1].secure, false);
  assert.equal(options[1].requireTLS, true);
  accepted = false;
  await assert.rejects(startTls.send({ to: "applicant@example.test", subject: "QA", text: "QA" }), /did not accept/);
});

test("a configured sender runs on submission and the owner retry endpoint sends only pending emails", async (context) => {
  const sent = [];
  let failApplicant = true;
  const { store, base } = await fixture(context, {
    configured: true,
    async send(job) {
      if (job.kind === "applicant" && failApplicant) throw new Error("Temporary test-provider failure");
      sent.push(job.kind);
      return "provider-accepted-fixture";
    },
  });
  assert.equal((await request(base, "/api/tutor-applications", "POST", application())).status, 201);
  for (let attempt = 0; attempt < 25 &&
      store.read().mailOutbox.some((job) => job.attempts === 0); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.deepEqual(sent, ["admin"]);
  const owner = await login(base, process.env.STAGING_ADMIN_EMAIL, process.env.STAGING_ADMIN_PASSWORD);
  const tutor = store.read().tutors[0];
  const data = await (await request(base, "/api/admin/data", "GET", undefined, owner)).json();
  assert.equal(data.applicationEmailConfigured, true);
  assert.equal(data.applicationEmails[tutor.applicationId].admin.status, "sent");
  assert.equal(data.applicationEmails[tutor.applicationId].applicant.status, "pending");
  failApplicant = false;
  const retry = await request(base, `/api/admin/tutors/${tutor.id}/retry-emails`, "POST", {}, owner);
  assert.equal(retry.status, 200);
  assert.equal((await retry.json()).emails.applicant.status, "sent");
  assert.deepEqual(sent, ["admin", "applicant"]);
});

test("application form and private review views keep pending applicant details private", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8")
    .replace(/\nbootstrap\(\);\s*$/, "");
  const modal = { innerHTML: "", querySelector: () => null };
  const sandbox = {
    module: { exports: {} }, document: {
      querySelector: (selector) => selector === "#modal-root" ? modal : {},
      addEventListener() {}, body: { classList: { add() {} } },
    },
    window: { addEventListener() {} },
  };
  vm.runInNewContext(`${source}\nmodule.exports = { state, renderTutorApplication, renderAdminSection, openApplicationReview };`, sandbox);
  const view = sandbox.module.exports;
  const html = view.renderTutorApplication();
  for (const name of ["name", "email", "mobileNumber", "qualifications", "experience", "subjects", "yearGroups", "profilePhoto", "resume"]) {
    assert.match(html, new RegExp(`name="${name}"`));
  }
  assert.equal((html.match(/name="subjects"/g) || []).length, 4);
  assert.equal((html.match(/name="yearGroups"/g) || []).length, 5);
  assert.match(html, /type="file"/);
  assert.match(html, /\.docx/);
  assert.match(html, /Profile photo <span>\(optional\)<\/span>/);
  assert.doesNotMatch(html.match(/<input[^>]*name="profilePhoto"[^>]*>/)[0], /\brequired\b/);
  assert.match(html.match(/<input[^>]*name="resume"[^>]*>/)[0], /\brequired\b/);
  assert.match(html, /All fields except the profile photo are required/);
  for (const name of ["name", "email", "mobileNumber", "qualifications", "experience", "resume", "consent"]) {
    assert.match(html.match(new RegExp(`<(?:input|textarea)[^>]*name="${name}"[^>]*>`))[0], /\brequired\b/, name);
  }
  assert.match(html, /Use a valid email address/);
  assert.match(html, /Use 7–15 digits/);
  assert.match(html, /Applying does not create a tutor account/);
  assert.match(html, /class="password-message password-error application-form-message" id="application-error" role="alert" hidden/);
  assert.doesNotMatch(html, /#\/tutors/);
  view.state.adminData = {
    tutors: [{ ...normaliseApplication(application()), name: "<unsafe>", id: "qa", applicationId: "qa-id", applicationStatus: "pending", appliedAt: new Date().toISOString(), profilePhoto: null, resume: { name: "qa-cv.pdf" } }],
    applicationEmailConfigured: false, applicationEmails: {},
  };
  const privateHtml = view.renderAdminSection("applications");
  assert.match(privateHtml, /&lt;unsafe&gt;/);
  assert.match(privateHtml, /Email sending is not connected/);
  assert.match(privateHtml, /View application/);
  assert.doesNotMatch(view.renderAdminSection("tutors"), /&lt;unsafe&gt;|qa-id/);
  view.openApplicationReview("qa");
  assert.match(modal.innerHTML, /No profile photo provided/);
  assert.match(modal.innerHTML, /class="admin-tutor-avatar"/);
  assert.doesNotMatch(modal.innerHTML, /<img|\/files\/photo/);
  view.state.adminData.tutors[0].profilePhoto = { storedFile: "qa.png" };
  view.openApplicationReview("qa");
  assert.match(modal.innerHTML, /<img[^>]+\/files\/photo/);
  assert.doesNotMatch(modal.innerHTML, /No profile photo provided/);
});

async function submitApplicationInBrowser(overrides = {}) {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8")
    .replace(/\nbootstrap\(\);\s*$/, "");
  const handlers = new Map();
  const payload = application();
  const fields = {
    ...payload, profilePhoto: { size: 0, name: "" },
    resume: { ...payload.resume, size: pdf.length }, consent: "on", ...overrides,
  };
  const button = { disabled: false, textContent: "Send application" };
  const error = { hidden: true, scrollIntoView() {} };
  const progress = { textContent: "" };
  let focused = false;
  let focusedField;
  const invalidFields = new Map();
  const fieldNodes = Object.fromEntries(Object.keys(fields).map((name) => [name, {
    getAttribute() { return null; },
    setAttribute(key, value) { if (key === "aria-invalid") invalidFields.set(name, value); },
    focus() { focusedField = name; },
  }]));
  const form = {
    id: "tutor-application-form", dataset: {}, innerHTML: "",
    querySelector: (selector) => ({
      'button[type="submit"]': button,
      "#application-error": error,
      "#application-progress": progress,
      ".application-success": { focus() { focused = true; } },
    }[selector] || fieldNodes[selector.match(/^\[name="([^"]+)"\]$/)?.[1]]),
  };
  const reads = [];
  const calls = [];
  const sandbox = {
    document: {
      querySelector: () => ({}), addEventListener: (name, handler) => handlers.set(name, handler),
      contains: () => true,
    },
    window: { addEventListener() {}, TutorApplicationValidation: applicationValidation }, crypto,
    FormData: class {
      get(key) { return fields[key]; }
      getAll(key) { return fields[key]; }
    },
    async readFile(file) { reads.push(file.name); return file.data; },
    async fetch(route, options) {
      calls.push({ route, payload: JSON.parse(options.body) });
      return { ok: true, json: async () => ({ message: "Thank you", applicationId: "qa-id", confirmationEmail: "pending" }) };
    },
  };
  vm.runInNewContext(`${source}\nfileToDataUrl = readFile;`, sandbox);
  await handlers.get("submit")({ target: form, preventDefault() {} });
  return { calls, reads, payload, error, form, focused, focusedField, invalidFields, button };
}

test("the application submit handler sends no photo when the optional file input is empty", async () => {
  const { calls, reads, payload, error, form, focused } = await submitApplicationInBrowser();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].route, "/api/tutor-applications");
  assert.equal(calls[0].payload.profilePhoto, null);
  assert.equal(calls[0].payload.resume.data, payload.resume.data);
  assert.deepEqual(reads, ["qa-cv.pdf"]);
  assert.equal(error.hidden, true);
  assert.match(form.innerHTML, /Application received/);
  assert.equal(focused, true);
});

test("browser submission checks each required field before reading files or contacting the server", async () => {
  for (const [field, invalid] of [
    ["name", " "], ["email", "name..test@example.test"], ["mobileNumber", "++60 12 345 6789"],
    ["qualifications", "\n "], ["experience", ""], ["subjects", []], ["yearGroups", []],
    ["consent", ""], ["resume", { name: "", size: 0 }],
    ["resume", { name: "cv.txt", size: 123 }], ["resume", { name: "cv.pdf", size: 5 * 1024 * 1024 + 1 }],
    ["profilePhoto", { name: "empty.png", size: 0 }],
  ]) {
    const result = await submitApplicationInBrowser({ [field]: invalid });
    assert.equal(result.calls.length, 0, field);
    assert.deepEqual(result.reads, [], field);
    assert.equal(result.error.hidden, false, field);
    assert.ok(result.error.textContent.length > 0, field);
    assert.equal(result.focusedField, field);
    assert.equal(result.invalidFields.get(field), "true");
    assert.equal(result.button.disabled, false);
  }
  const result = await submitApplicationInBrowser({
    name: "  QA Applicant  ", email: "  QA+Application@Example.test ",
    mobileNumber: " +60 (12) 345-6789 ", qualifications: " BSc Physics ", experience: " Five years ",
  });
  assert.equal(result.calls.length, 1);
  assert.equal(result.calls[0].payload.name, "QA Applicant");
  assert.equal(result.calls[0].payload.email, "qa+application@example.test");
  assert.equal(result.calls[0].payload.mobileNumber, "+60 (12) 345-6789");
});
