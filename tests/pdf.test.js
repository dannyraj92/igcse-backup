require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const vm = require("node:vm");
const { createAppServer, createStore } = require("../server");
const { validatePdfUpload, renderPdfPage, privatePdfPath } = require("../pdf-service");
const { pdfFixture } = require("./helpers/pdf-fixture");

const sample = fs.readFileSync(path.join(__dirname, "fixtures/renderer-sample.pdf"));
const fileData = `data:application/pdf;base64,${sample.toString("base64")}`;
const material = {
  title: "PDF renderer QA", stage: "KS3", year: "Year 7", subject: "Mathematics",
  type: "Revision", topic: "PDF practice", description: "Isolated PDF test.", published: true,
  fileData, fileName: "sample.pdf", content: "This legacy text must not be used as the PDF.",
};
async function request(base, route, method = "GET", body, cookie = "") {
  return fetch(base + route, {
    method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
async function login(base, email, password) {
  const response = await request(base, "/api/auth/login", "POST", { email, password });
  assert.equal(response.status, 200);
  return response.headers.get("set-cookie").split(";")[0];
}

test("PDF uploads validate and render actual watermarked page images", async (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-pdf-render-"));
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const upload = await validatePdfUpload({ fileData });
  assert.equal(upload.pageCount, 14);
  for (const invalid of [
    "data:application/pdf;base64,aGVsbG8=",
    `data:application/pdf;base64,${Buffer.from("%PDF-1.7\nnot a PDF").toString("base64")}`,
    "data:text/plain;base64,aGVsbG8=",
  ]) {
    await assert.rejects(validatePdfUpload({ fileData: invalid }), { statusCode: 400 });
  }
  fs.writeFileSync(path.join(directory, "1-qa.pdf"), sample, { mode: 0o600 });
  const resource = { storedFile: "1-qa.pdf" };
  const first = await renderPdfPage(directory, resource, 1, "watermark@example.test");
  const second = await renderPdfPage(directory, resource, 2, "watermark@example.test");
  assert.equal(first.pageCount, 14);
  assert.match(first.text, /Trace-based Just-in-Time/);
  assert.notEqual(first.image, second.image);
  assert.equal(first.image.startsWith("data:image/png;base64,"), true);
  const imageBytes = Buffer.from(first.image.split(",")[1], "base64");
  assert.deepEqual([...imageBytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.ok(first.width <= 2000);
  assert.ok(first.height < 2900);
  // The personalised watermark is baked into the pixels, not just a removable label.
  const otherUser = await renderPdfPage(directory, resource, 1, "another@example.test");
  assert.notEqual(first.image, otherUser.image);
  await assert.rejects(renderPdfPage(directory, resource, 15, "qa@example.test"), { statusCode: 404 });
  for (const storedFile of ["../private.pdf", "/tmp/private.pdf", "1-qa.txt", "missing.pdf"]) {
    assert.throws(() => privatePdfPath(directory, { storedFile }), { statusCode: 404 });
  }
});

test("tutors own their uploads and live subscription checks protect every PDF page", async (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-pdf-access-"));
  const dbPath = path.join(directory, "db.json");
  const storagePath = path.join(directory, "materials");
  const store = createStore(dbPath, storagePath);
  store.update((database) => { database.subscriptionsEnabled = true; });
  const server = createAppServer({ dbPath, storagePath });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const owner = await login(base, "owner@fixture.example.test", "TestOnlyOwner!2026");
  const customer = await login(base, "customer@fixture.example.test", "TestOnlyCustomer!2026");
  const profileResponse = await request(base, "/api/admin/tutors", "POST", {
    name: "QA Tutor", role: "Tutor", bio: "Temporary test tutor.", subjects: [],
    qualifications: "", experience: "", photo: "",
  }, owner);
  const tutorProfile = (await profileResponse.json()).tutor;
  const initialPassword = "TutorTestPassword!2026";
  const loginResponse = await request(base, `/api/admin/tutors/${tutorProfile.id}/login`, "POST", {
    email: "tutor@example.test", password: initialPassword,
  }, owner);
  assert.equal(loginResponse.status, 201);
  const tutorUser = (await loginResponse.json()).user;
  assert.equal(tutorUser.role, "tutor");
  assert.equal(tutorUser.hash, undefined);
  assert.equal(fs.readFileSync(dbPath, "utf8").includes(initialPassword), false);
  assert.equal((await request(base, `/api/admin/tutors/${tutorProfile.id}/login`, "POST", {
    email: "again@example.test", password: initialPassword,
  }, owner)).status, 409);
  assert.equal((await request(base, `/api/admin/tutors/${tutorProfile.id}/login`, "POST", {
    email: "other@example.test", password: initialPassword,
  }, customer)).status, 403);
  const tutor = await login(base, "tutor@example.test", initialPassword);
  assert.equal((await request(base, "/api/staff/materials")).status, 401);
  assert.equal((await request(base, "/api/staff/materials", "POST", material, customer)).status, 403);
  assert.equal((await request(base, "/api/admin/data", "GET", undefined, tutor)).status, 403);
  assert.equal((await request(base, "/api/staff/materials", "POST", {
    ...material, fileData: undefined, storedFile: "other.pdf",
  }, tutor)).status, 400);
  const uploadResponse = await request(base, "/api/staff/materials", "POST", {
    ...material, createdBy: "usr_admin", storedFile: "../stolen.pdf",
  }, tutor);
  assert.equal(uploadResponse.status, 201);
  const uploaded = (await uploadResponse.json()).resource;
  assert.equal(uploaded.createdBy, tutorUser.id);
  assert.equal(uploaded.pageCount, 14);
  assert.notEqual(uploaded.storedFile, "../stolen.pdf");
  assert.ok(fs.existsSync(path.join(storagePath, uploaded.storedFile)));
  const own = (await (await request(base, "/api/staff/materials", "GET", undefined, tutor)).json()).resources;
  assert.equal(own.length, 1);
  assert.equal(own[0].id, uploaded.id);
  assert.equal((await request(base, "/api/staff/materials/1", "PUT", { title: "Not mine" }, tutor)).status, 404);
  assert.equal((await request(base, `/api/staff/materials/${uploaded.id}`, "PUT", {
    title: "Edited QA PDF", storedFile: "stolen.pdf", fileName: "spoof.pdf", createdBy: "usr_admin",
  }, tutor)).status, 200);
  const saved = store.read().resources.find((item) => item.id === uploaded.id);
  assert.equal(saved.storedFile, uploaded.storedFile);
  assert.equal(saved.fileName, "sample.pdf");
  const replacementResponse = await request(base, `/api/staff/materials/${uploaded.id}`, "PUT", {
    fileData, fileName: "replacement.pdf",
  }, tutor);
  assert.equal(replacementResponse.status, 200);
  const replacement = (await replacementResponse.json()).resource;
  assert.notEqual(replacement.storedFile, uploaded.storedFile);
  assert.equal(replacement.createdBy, tutorUser.id);
  assert.equal(replacement.pageCount, 14);
  assert.equal(replacement.fileName, "replacement.pdf");
  assert.ok(fs.existsSync(path.join(storagePath, uploaded.storedFile)));
  assert.ok(fs.existsSync(path.join(storagePath, replacement.storedFile)));
  const viewerRoute = `/api/materials/${uploaded.id}/viewer`;
  const pageRoute = `/api/materials/${uploaded.id}/pages/1`;
  const anonymous = await (await request(base, viewerRoute)).json();
  assert.equal(anonymous.pageCount, 14);
  assert.equal(anonymous.printPageCount, 2);
  assert.equal(anonymous.previewPolicy, "first-page-and-half");
  assert.equal(anonymous.accessMode, "sample");
  assert.equal((await request(base, pageRoute, "GET", undefined, customer)).status, 200);
  await request(base, "/api/staging/activate-subscription", "POST", { planId: "ks4", billing: "monthly" }, customer);
  assert.equal((await (await request(base, viewerRoute, "GET", undefined, customer)).json()).accessMode, "sample");
  await request(base, "/api/staging/activate-subscription", "POST", { planId: "ks3", billing: "monthly" }, customer);
  const metadata = await request(base, viewerRoute, "GET", undefined, customer);
  assert.equal(metadata.status, 200);
  assert.equal((await metadata.json()).pageCount, 14);
  const firstPage = await request(base, pageRoute, "GET", undefined, customer);
  assert.equal(firstPage.status, 200);
  assert.equal(firstPage.headers.get("cache-control"), "no-store");
  const page = await firstPage.json();
  assert.match(page.text, /Trace-based Just-in-Time/);
  assert.equal(page.text.includes(material.content), false);
  const directFile = await fetch(`${base}/storage/materials/${uploaded.storedFile}`, { headers: { Cookie: customer } });
  assert.equal(directFile.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal((await request(base, `/api/materials/${uploaded.id}/pdf`, "GET", undefined, customer)).status, 404);
  assert.equal((await request(base, `/api/materials/${uploaded.id}/pages/99`, "GET", undefined, customer)).status, 404);
  const catalog = (await (await request(base, "/api/catalog")).json()).resources.find((item) => item.id === uploaded.id);
  assert.equal(catalog.hasPdf, true);
  for (const key of ["storedFile", "fileName", "createdBy", "content"]) assert.equal(key in catalog, false);
  store.update((database) => { database.resources.find((item) => item.id === uploaded.id).published = false; });
  assert.equal((await request(base, pageRoute, "GET", undefined, customer)).status, 404);
  store.update((database) => {
    database.resources.find((item) => item.id === uploaded.id).published = true;
    database.subscriptions.forEach((item) => { item.currentPeriodEnd = new Date(Date.now() - 1000).toISOString(); });
  });
  assert.equal((await request(base, pageRoute, "GET", undefined, customer)).status, 200);
  assert.equal((await (await request(base, viewerRoute, "GET", undefined, customer)).json()).accessMode, "sample");
  const expiredPage = await (await request(base, `/api/materials/${uploaded.id}/pages/3`, "GET", undefined, customer)).json();
  assert.equal(expiredPage.visibleFraction, 0);
  assert.equal(expiredPage.text, "");
  assert.equal((await request(base, "/api/account/profile", "GET", undefined, customer)).status, 200);
  const reopened = createStore(dbPath, storagePath).read().resources.find((item) => item.id === uploaded.id);
  assert.deepEqual(reopened, store.read().resources.find((item) => item.id === uploaded.id));
});

test("owners and authoring tutors can remove PDFs without removing material records", async (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-pdf-removal-"));
  const dbPath = path.join(directory, "db.json");
  const storagePath = path.join(directory, "materials");
  const store = createStore(dbPath, storagePath);
  store.update((database) => {
    database.subscriptionsEnabled = true;
    const seed = database.users.find((user) => user.role === "customer");
    for (const number of [1, 2]) database.users.push({
      ...seed, id: `removal_tutor_${number}`, role: "tutor", email: `tutor${number}@example.test`,
    });
  });
  const server = createAppServer({ dbPath, storagePath });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const owner = await login(base, "owner@fixture.example.test", "TestOnlyOwner!2026");
  const customer = await login(base, "customer@fixture.example.test", "TestOnlyCustomer!2026");
  const tutor = await login(base, "tutor1@example.test", "TestOnlyCustomer!2026");
  const otherTutor = await login(base, "tutor2@example.test", "TestOnlyCustomer!2026");
  const uploaded = (await (await request(base, "/api/staff/materials", "POST", material, tutor)).json()).resource;
  const staffRoute = `/api/staff/materials/${uploaded.id}/pdf`;
  const adminRoute = `/api/admin/materials/${uploaded.id}/pdf`;
  assert.equal((await request(base, staffRoute, "DELETE")).status, 401);
  assert.equal((await request(base, staffRoute, "DELETE", undefined, customer)).status, 403);
  assert.equal((await request(base, staffRoute, "DELETE", undefined, otherTutor)).status, 404);
  assert.equal((await request(base, adminRoute, "DELETE", undefined, tutor)).status, 403);
  assert.equal((await request(base, "/api/staff/materials/99999/pdf", "DELETE", undefined, tutor)).status, 404);
  const crossSite = await fetch(base + staffRoute, {
    method: "DELETE", headers: { Cookie: tutor, Origin: "https://another.example.test" },
  });
  assert.equal(crossSite.status, 403);
  assert.ok(fs.existsSync(path.join(storagePath, uploaded.storedFile)));

  await request(base, "/api/staging/activate-subscription", "POST", { planId: "ks3", billing: "monthly" }, customer);
  const removedResponse = await request(base, staffRoute, "DELETE", undefined, tutor);
  assert.equal(removedResponse.status, 200);
  const removed = (await removedResponse.json()).resource;
  assert.equal(removed.storedFile, "");
  assert.equal(removed.fileName, "");
  assert.equal(removed.pageCount, 0);
  for (const key of ["id", "title", "description", "published", "createdBy", "content", "stage", "year"]) {
    assert.equal(removed[key], uploaded[key]);
  }
  assert.equal(fs.existsSync(path.join(storagePath, uploaded.storedFile)), false);
  const archive = path.join(storagePath, ".removed");
  const archivedFiles = fs.readdirSync(archive);
  assert.equal(archivedFiles.length, 1);
  assert.deepEqual(fs.readFileSync(path.join(archive, archivedFiles[0])), sample);
  assert.equal((await request(base, `/api/materials/${uploaded.id}/viewer`, "GET", undefined, customer)).status, 404);
  assert.equal((await request(base, `/api/materials/${uploaded.id}/pages/1`, "GET", undefined, customer)).status, 404);
  const catalog = (await (await request(base, "/api/catalog")).json()).resources.find((item) => item.id === uploaded.id);
  assert.equal(catalog.hasPdf, false);
  assert.equal(catalog.storedFile, undefined);
  const archiveResponse = await fetch(`${base}/storage/materials/.removed/${archivedFiles[0]}`);
  assert.equal(archiveResponse.headers.get("content-type"), "text/html; charset=utf-8");
  const activityCount = store.read().activity.length;
  assert.equal((await request(base, staffRoute, "DELETE", undefined, tutor)).status, 200);
  assert.equal(store.read().activity.length, activityCount);
  assert.equal(fs.readdirSync(archive).length, 1);

  const replacement = (await (await request(base, `/api/staff/materials/${uploaded.id}`, "PUT", {
    fileData, fileName: "reuploaded.pdf",
  }, tutor)).json()).resource;
  assert.ok(replacement.storedFile);
  assert.equal((await request(base, `/api/materials/${uploaded.id}/viewer`, "GET", undefined, customer)).status, 200);
  // If saving the detached record fails, the original is put back.
  const originalRename = fs.renameSync;
  try {
    fs.renameSync = (from, to) => {
      if (to === dbPath) throw new Error("Simulated database save failure");
      return originalRename(from, to);
    };
    assert.equal((await request(base, adminRoute, "DELETE", undefined, owner)).status, 500);
  } finally {
    fs.renameSync = originalRename;
  }
  assert.equal(store.read().resources.find((item) => item.id === uploaded.id).storedFile, replacement.storedFile);
  assert.ok(fs.existsSync(path.join(storagePath, replacement.storedFile)));
  assert.equal(fs.readdirSync(archive).length, 1);
  assert.equal((await request(base, adminRoute, "DELETE", undefined, owner)).status, 200);
  assert.equal(fs.readdirSync(archive).length, 2);
  const reopened = createStore(dbPath, storagePath).read().resources.find((item) => item.id === uploaded.id);
  assert.equal(reopened.storedFile, "");
  assert.equal(reopened.fileName, "");
  assert.equal(reopened.pageCount, 0);
  assert.equal(reopened.createdBy, uploaded.createdBy);
});

async function previewFixture(context) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-pdf-previews-"));
  const dbPath = path.join(directory, "db.json");
  const storagePath = path.join(directory, "materials");
  const store = createStore(dbPath, storagePath);
  let afterRender = null;
  let renders = 0;
  const server = createAppServer({ dbPath, storagePath, renderPdfPage: async (...args) => {
    renders++;
    const result = await renderPdfPage(...args);
    if (afterRender) {
      const callback = afterRender;
      afterRender = null;
      callback();
    }
    return result;
  } });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const owner = await login(base, process.env.STAGING_ADMIN_EMAIL, process.env.STAGING_ADMIN_PASSWORD);
  const customer = await login(base, process.env.STAGING_CUSTOMER_EMAIL, process.env.STAGING_CUSTOMER_PASSWORD);
  async function upload(stage, count = 4, published = true) {
    const response = await request(base, "/api/admin/materials", "POST", {
      ...material, stage, year: stage === "KS3" ? "Year 7" : "Year 10", published,
      title: `${stage} actual PDF ${count} pages`,
      fileData: `data:application/pdf;base64,${pdfFixture(count).toString("base64")}`,
    }, owner);
    assert.equal(response.status, 201);
    return (await response.json()).resource;
  }
  const ks3 = await upload("KS3");
  const ks4 = await upload("KS4");
  const setPlan = (planId, { status = "active", expired = false, cancelAtPeriodEnd = false } = {}) => {
    store.update((database) => {
      database.subscriptions = planId ? [{
        id: "test_subscription", userId: "usr_parent", planId, provider: "stripe", status,
        billing: "monthly", cancelAtPeriodEnd,
        currentPeriodEnd: new Date(Date.now() + (expired ? -1000 : 86400000)).toISOString(),
      }] : [];
    });
  };
  return { base, owner, customer, store, ks3, ks4, upload, setPlan,
    renders: () => renders, afterRender: (callback) => { afterRender = callback; } };
}

test("visitors, unpaid customers and each subscription tier see only their permitted actual PDF pages", async (context) => {
  const f = await previewFixture(context);
  const cases = [
    { name: "visitor", cookie: "", plan: null, full: [] },
    { name: "unpaid customer", cookie: f.customer, plan: null, full: [] },
    { name: "KS3", cookie: f.customer, plan: "ks3", full: ["KS3"] },
    { name: "KS4", cookie: f.customer, plan: "ks4", full: ["KS4"] },
    { name: "Complete", cookie: f.customer, plan: "complete", full: ["KS3", "KS4"] },
    { name: "cancelled renewal before expiry", cookie: f.customer, plan: "ks3", cancelAtPeriodEnd: true, full: ["KS3"] },
    { name: "expired Complete", cookie: f.customer, plan: "complete", expired: true, full: [] },
    { name: "cancelled Complete", cookie: f.customer, plan: "complete", status: "cancelled", full: [] },
    { name: "pending payment", cookie: f.customer, plan: "complete", status: "pending", full: [] },
    { name: "unpaid renewal", cookie: f.customer, plan: "complete", status: "past_due", expired: true, full: [] },
  ];
  for (const entry of cases) {
    f.setPlan(entry.plan, entry);
    const original = f.store.read();
    for (const resource of [f.ks3, f.ks4]) {
      const full = entry.full.includes(resource.stage);
      const metadataResponse = await request(f.base, `/api/materials/${resource.id}/viewer`, "GET", undefined, entry.cookie);
      assert.equal(metadataResponse.status, 200, entry.name);
      const metadata = await metadataResponse.json();
      assert.equal(metadata.accessMode, full ? "full" : "sample", `${entry.name}/${resource.stage}`);
      assert.equal(metadata.pageCount, 4);
      assert.equal(metadata.totalPageCount, 4);
      assert.equal(metadata.printPageCount, full ? 4 : 2);
      assert.equal(metadata.previewPolicy, full ? null : "first-page-and-half");
      assert.equal(Boolean(metadata.currentPeriodEnd), full);
      for (const privateKey of ["storedFile", "fileName", "userId", "email", "stripeSubscriptionId"]) {
        assert.equal(Object.hasOwn(metadata, privateKey), false);
      }
      const first = await (await request(f.base, `/api/materials/${resource.id}/pages/1`, "GET", undefined, entry.cookie)).json();
      assert.match(first.text, /Actual uploaded PDF - test page 1/);
      assert.equal(first.text.includes(material.content), false);
      assert.equal(first.pageCount, 4);
      assert.equal(first.visibleFraction, 1);
      const second = await (await request(f.base, `/api/materials/${resource.id}/pages/2`, "GET", undefined, entry.cookie)).json();
      assert.equal(second.visibleFraction, full ? 1 : 0.5);
      assert.match(second.text, /Actual uploaded PDF - test page 2/);
      if (full) assert.match(second.text, /Private answer 2/);
      else assert.doesNotMatch(second.text, /Private answer|Boundary-adjacent/);
      const last = await request(f.base, `/api/materials/${resource.id}/pages/4`, "GET", undefined, entry.cookie);
      assert.equal(last.status, 200, `${entry.name}/${resource.stage}/page4`);
      const lastPage = await last.json();
      assert.equal(lastPage.visibleFraction, full ? 1 : 0);
      if (full) assert.match(lastPage.text, /test page 4/);
      else assert.equal(lastPage.text, "");
    }
    assert.deepEqual(f.store.read(), original);
  }
});

test("sample limits cannot be bypassed through query parameters, legacy content, raw files or publication status", async (context) => {
  const f = await previewFixture(context);
  f.setPlan("ks3");
  for (const cookie of ["", f.customer]) {
    const before = f.renders();
    for (const query of ["", "?preview=false&accessMode=full&planId=complete", "?userId=usr_admin&customer=someoneelse", "?page=1"]) {
      const response = await request(f.base, `/api/materials/${f.ks4.id}/pages/3${query}`, "GET", undefined, cookie);
      assert.equal(response.status, 200);
      const locked = await response.json();
      assert.equal(locked.visibleFraction, 0);
      assert.equal(locked.text, "");
      assert.equal(locked.previewPolicy, "first-page-and-half");
    }
    assert.equal(f.renders() - before, 4, "Every locked-page request must use the server-side sample rendering policy.");
    assert.equal((await request(f.base, `/api/materials/${f.ks4.id}/content`, "GET", undefined, cookie)).status, cookie ? 403 : 401);
    const raw = await request(f.base, `/storage/materials/${f.ks4.storedFile}`, "GET", undefined, cookie);
    assert.notEqual(raw.headers.get("content-type"), "application/pdf");
    assert.equal((await request(f.base, `/api/materials/${f.ks4.id}/pdf`, "GET", undefined, cookie)).status, 404);
  }
  const second = await (await request(f.base, `/api/materials/${f.ks4.id}/pages/2`)).json();
  assert.match(second.text, /Actual uploaded PDF - test page 2/);
  assert.equal(second.pageCount, 4);
  assert.equal(second.visibleFraction, 0.5);
  assert.doesNotMatch(second.text, /Private answer|Boundary-adjacent/);
  const anonymous = await (await request(f.base, `/api/materials/${f.ks4.id}/pages/1`)).json();
  const customer = await (await request(f.base, `/api/materials/${f.ks4.id}/pages/1`, "GET", undefined, f.customer)).json();
  assert.notEqual(anonymous.image, customer.image, "Signed-in sample pages retain the email watermark.");
  f.store.update((database) => { database.resources.find((item) => item.id === f.ks4.id).published = false; });
  f.setPlan("complete");
  for (const cookie of ["", f.customer]) {
    for (const suffix of ["viewer", "pages/1", "pages/2", "pages/3"]) {
      assert.equal((await request(f.base, `/api/materials/${f.ks4.id}/${suffix}`, "GET", undefined, cookie)).status, 404);
    }
  }
});

test("one-page samples are readable; two-page samples still hide page two's lower half", async (context) => {
  const f = await previewFixture(context);
  for (const count of [1, 2]) {
    const resource = await f.upload("KS3", count);
    const metadata = await (await request(f.base, `/api/materials/${resource.id}/viewer`)).json();
    assert.equal(metadata.pageCount, count);
    assert.equal(metadata.totalPageCount, count);
    assert.equal(metadata.accessMode, "sample");
    assert.equal(metadata.printPageCount, count);
    const last = await (await request(f.base, `/api/materials/${resource.id}/pages/${count}`)).json();
    assert.equal(last.visibleFraction, count === 1 ? 1 : 0.5);
    if (count === 2) assert.doesNotMatch(last.text, /Private answer|Boundary-adjacent/);
    assert.equal((await request(f.base, `/api/materials/${resource.id}/pages/3`)).status, 404);
    if (count === 1) assert.equal((await request(f.base, `/api/materials/${resource.id}/pages/2`)).status, 404);
  }
  assert.equal((await request(f.base, "/api/materials/1/viewer")).status, 404);
  assert.equal((await request(f.base, "/api/materials/1/pages/1")).status, 404);
});

test("sample pixels are reduced on the server and inaccessible PDF text is not sent", async (context) => {
  const { createCanvas, loadImage } = require("@napi-rs/canvas");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-pdf-blur-"));
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  fs.writeFileSync(path.join(directory, "blur.pdf"), pdfFixture(4), { mode: 0o600 });
  const resource = { storedFile: "blur.pdf" };
  async function pixels(result, x, y, width, height) {
    const image = await loadImage(Buffer.from(result.image.split(",")[1], "base64"));
    const canvas = createCanvas(result.width, result.height);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0);
    return Buffer.from(ctx.getImageData(x, y, width, height).data);
  }
  const readable = await renderPdfPage(directory, resource, 2, "preview@example.test");
  const partial = await renderPdfPage(directory, resource, 2, "preview@example.test", { preview: true });
  assert.equal(partial.visibleFraction, 0.5);
  assert.equal(partial.pageCount, 4);
  assert.match(readable.text, /Private answer 2|Boundary-adjacent confidential/);
  assert.match(partial.text, /Actual uploaded PDF - test page 2/);
  assert.doesNotMatch(partial.text, /Private answer|Boundary-adjacent/);
  assert.deepEqual(await pixels(partial, 100, 100, 300, 300), await pixels(readable, 100, 100, 300, 300),
    "The readable upper half must stay sharp.");
  const bottomY = Math.floor(partial.contentHeight * 0.7);
  assert.notDeepEqual(await pixels(partial, 100, bottomY, 300, 300), await pixels(readable, 100, bottomY, 300, 300),
    "The lower-half pixels must be replaced, not blurred with browser CSS.");
  const locked = await renderPdfPage(directory, resource, 3, null, { preview: true });
  const full = await renderPdfPage(directory, resource, 3, null);
  assert.equal(locked.visibleFraction, 0);
  assert.equal(locked.text, "");
  assert.notEqual(locked.image, full.image);
  assert.notDeepEqual(await pixels(locked, 100, 100, 300, 300), await pixels(full, 100, 100, 300, 300));
  for (const number of [3, 4]) {
    const result = await renderPdfPage(directory, resource, number, "preview@example.test", { preview: true });
    assert.equal(result.text, "");
    assert.equal(result.visibleFraction, 0);
  }
});

test("page two's readable-text boundary follows the rendered page rotation", async (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-pdf-rotated-blur-"));
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  for (const rotation of [90, 180, 270]) {
    const filename = `rotated-${rotation}.pdf`;
    fs.writeFileSync(path.join(directory, filename), pdfFixture(3, { rotation }), { mode: 0o600 });
    const resource = { storedFile: filename };
    const full = await renderPdfPage(directory, resource, 2, null);
    const partial = await renderPdfPage(directory, resource, 2, null, { preview: true });
    assert.equal(partial.visibleFraction, 0.5);
    assert.equal(partial.landscape, rotation !== 180);
    assert.match(full.text, /Mathematics practice|Rotated hidden line/);
    if (rotation === 90) assert.doesNotMatch(partial.text, /Rotated hidden line/);
    else assert.doesNotMatch(partial.text, /Mathematics practice/);
    const locked = await renderPdfPage(directory, resource, 3, null, { preview: true });
    assert.equal(locked.visibleFraction, 0);
    assert.equal(locked.text, "");
  }
});

test("access, publication and PDF identity are rechecked after asynchronous rendering", async (context) => {
  const f = await previewFixture(context);
  f.setPlan("complete");
  f.afterRender(() => f.setPlan("complete", { expired: true }));
  const expired = await request(f.base, `/api/materials/${f.ks3.id}/pages/3`, "GET", undefined, f.customer);
  assert.equal(expired.status, 409);
  assert.equal(Object.hasOwn(await expired.json(), "image"), false);
  assert.equal((await (await request(f.base, `/api/materials/${f.ks3.id}/viewer`, "GET", undefined, f.customer)).json()).accessMode, "sample");
  f.afterRender(() => f.store.update((database) => { database.resources.find((item) => item.id === f.ks3.id).published = false; }));
  assert.equal((await request(f.base, `/api/materials/${f.ks3.id}/pages/1`)).status, 404);
  f.afterRender(() => f.store.update((database) => { database.resources.find((item) => item.id === f.ks4.id).storedFile = "replaced.pdf"; }));
  const replaced = await request(f.base, `/api/materials/${f.ks4.id}/pages/1`);
  assert.equal(replaced.status, 409);
  assert.equal(Object.hasOwn(await replaced.json(), "image"), false);
});

test("catalogue and customer dashboard label full materials and samples by the current tier", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8").replace(/\nbootstrap\(\);\s*$/, "");
  const sandbox = { module: { exports: {} }, document: { querySelector: () => ({}), addEventListener() {} },
    window: { addEventListener() {} }, setTimeout() {} };
  vm.runInNewContext(`${source}\nresources.forEach(item => item.hasPdf = true);\nmodule.exports = { state, resources, materialViewerButton, renderLibrary, resourceCard };`, sandbox);
  const view = sandbox.module.exports;
  const ks3 = view.resources.find((item) => item.stage === "KS3");
  const ks4 = view.resources.find((item) => item.stage === "KS4");
  assert.match(view.resourceCard(ks3), /View sample/);
  view.state.user = { id: "qa", name: "Test Parent", role: "customer", email: "parent@example.test" };
  for (const planId of ["ks3", "ks4", "complete"]) {
    view.state.subscription = { planId, status: "active", billing: "monthly", currentPeriodEnd: new Date(Date.now() + 86400000).toISOString() };
    assert.match(view.materialViewerButton(ks3), planId === "ks4" ? /View sample/ : /Open in viewer/);
    assert.match(view.materialViewerButton(ks4), planId === "ks3" ? /View sample/ : /Open in viewer/);
    const library = view.renderLibrary();
    if (planId === "complete") assert.doesNotMatch(library, /id="sample-materials-title"/);
    else assert.match(library, /Sample materials/);
  }
  view.state.subscription.currentPeriodEnd = new Date(Date.now() - 1000).toISOString();
  assert.match(view.materialViewerButton(ks3), /View sample/);
  assert.match(view.renderLibrary(), /Sample materials/);
  assert.doesNotMatch(view.materialViewerButton({ ...ks3, hasPdf: false }), /View sample/);
  assert.match(view.materialViewerButton({ ...ks3, hasPdf: false }), /disabled/);
  assert.match(view.resourceCard({ ...ks3, title: "<script>unsafe</script>" }), /&lt;script&gt;/);
});
