require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { createAppServer, createStore } = require("../server");

function request(baseUrl, pathname, options = {}, cookie = "") {
  return fetch(`${baseUrl}${pathname}`, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...(options.headers || {}),
    },
  });
}

async function login(baseUrl, email, password) {
  const response = await request(baseUrl, "/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  const cookie = response.headers.get("set-cookie")?.split(";")[0] || "";
  return { response, cookie, body: await response.json() };
}

test("dashboard views show the countdown, correct inactive copy and role-specific Profile fields", () => {
  const fixedNow = Date.UTC(2026, 10, 20, 0);
  class FixedDate extends Date {
    constructor(value = fixedNow) { super(value); }
    static now() { return fixedNow; }
  }
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8")
    .replace(/\nbootstrap\(\);\s*$/, "");
  const sandbox = {
    module: { exports: {} }, Date: FixedDate,
    document: { querySelector: () => ({}), addEventListener() {} },
    window: { addEventListener() {} },
    setTimeout() {},
  };
  vm.runInNewContext(`${source}\nmodule.exports = { state, renderLibrary, renderProfileForm, countdownText, subscriptionIsCurrent };`, sandbox);
  const view = sandbox.module.exports;
  view.state.subscriptionsEnabled = true;
  view.state.user = { id: "qa", role: "customer", name: "<QA> Customer", email: "qa@example.test" };
  const future = new Date(fixedNow + (86400 + 3600 + 60 + 2) * 1000).toISOString();
  view.state.subscription = { planId: "complete", status: "active", currentPeriodEnd: future, billing: "monthly" };
  assert.equal(view.countdownText(future), "1d 1h 1m 2s");
  assert.equal(view.countdownText(new Date(fixedNow - 1).toISOString()), "Subscription ended");
  assert.equal(view.countdownText("invalid"), "End date unavailable");
  const library = view.renderLibrary();
  assert.match(library, /Time left in your paid period/);
  assert.match(library, /1d 1h 1m 2s/);
  assert.match(library, /renews automatically unless you cancel/);
  assert.match(library, /&lt;QA&gt;/);
  assert.match(library, /View and edit profile/);
  view.state.subscription.status = "cancelled";
  assert.equal(view.subscriptionIsCurrent(), false);
  const inactive = view.renderLibrary();
  assert.match(inactive, /No active subscription/);
  assert.doesNotMatch(inactive, /last paid period ended/);
  assert.match(inactive, /View and edit profile/);
  view.state.subscription.currentPeriodEnd = new Date(fixedNow - 1).toISOString();
  assert.match(view.renderLibrary(), /Your subscription has ended/);
  for (const role of ["customer", "admin", "tutor"]) {
    view.state.user.role = role;
    const profile = view.renderProfileForm();
    for (const field of ["Name", "Email", "Date of birth", "Mobile number"]) assert.ok(profile.includes(field));
    assert.match(profile, role === "customer" ? />Billing address<\/label>/ : />Address<\/label>/);
    assert.match(profile, /id="profile-email"[^>]*readonly/);
    assert.match(profile, /value="&lt;QA&gt; Customer"/);
  }
});

test("private profiles persist for every account role without changing identity or leaking tutor details", async (context) => {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-private-profile-"));
  const dbPath = path.join(temporaryRoot, "staging-db.json");
  const storagePath = path.join(temporaryRoot, "materials");
  const store = createStore(dbPath, storagePath);
  store.update((database) => {
    database.users.push({
      ...database.users.find((user) => user.role === "customer"),
      id: "usr_test_tutor", email: "tutor@example.test", role: "tutor", name: "QA Tutor",
    });
  });
  const originalUsers = store.read().users;
  const server = createAppServer({ dbPath, storagePath });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const details = {
    name: "QA Updated Name", dateOfBirth: "2001-05-17",
    address: "123 QA Street\nKuala Lumpur", mobileNumber: "+60 12-345 6789",
  };
  assert.equal((await request(baseUrl, "/api/account/profile")).status, 401);
  assert.equal((await request(baseUrl, "/api/account/profile", {
    method: "PUT", body: JSON.stringify(details),
  })).status, 401);
  for (const [email, password, role] of [
    ["customer@fixture.example.test", "TestOnlyCustomer!2026", "customer"],
    ["owner@fixture.example.test", "TestOnlyOwner!2026", "admin"],
    ["tutor@example.test", "TestOnlyCustomer!2026", "tutor"],
  ]) {
    const account = await login(baseUrl, email, password);
    assert.equal(account.response.status, 200);
    const original = originalUsers.find((user) => user.email === email);
    const ownDetails = { ...details, name: `${role} QA` };
    const save = await request(baseUrl, "/api/account/profile", {
      method: "PUT",
      body: JSON.stringify({
        ...ownDetails, email: "hijack@example.test", role: "admin",
        id: "usr_admin", stripeCustomerId: "cus_spoof", hash: "spoof", salt: "spoof",
      }),
    }, account.cookie);
    assert.equal(save.status, 200);
    const savedUser = (await save.json()).user;
    for (const [key, value] of Object.entries(ownDetails)) assert.equal(savedUser[key], value);
    assert.equal(savedUser.email, email);
    assert.equal(savedUser.role, role);
    assert.equal(savedUser.id, original.id);
    assert.equal(savedUser.hash, undefined);
    assert.equal(savedUser.salt, undefined);
    const persisted = store.read().users.find((user) => user.id === original.id);
    for (const field of ["id", "role", "email", "hash", "salt", "stripeCustomerId"]) {
      assert.equal(persisted[field], original[field]);
    }
    const read = await request(baseUrl, "/api/account/profile", {}, account.cookie);
    assert.deepEqual((await read.json()).user, savedUser);
    const status = await request(baseUrl, "/api/status", {}, account.cookie);
    assert.deepEqual((await status.json()).user, savedUser);
    const crossSite = await request(baseUrl, "/api/account/profile", {
      method: "PUT", headers: { Origin: "https://other.example" }, body: JSON.stringify(details),
    }, account.cookie);
    assert.equal(crossSite.status, 403);
    const nonJson = await request(baseUrl, "/api/account/profile", {
      method: "PUT", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(details),
    }, account.cookie);
    assert.equal(nonJson.status, 415);
    for (const invalid of [
      null, [], { ...details, name: "" }, { ...details, name: "a".repeat(101) },
      { ...details, dateOfBirth: "2001-02-29" }, { ...details, dateOfBirth: "2999-01-01" },
      { ...details, dateOfBirth: "1899-01-01" }, { ...details, dateOfBirth: "17/05/2001" },
      { ...details, mobileNumber: "123" }, { ...details, mobileNumber: "phone letters" },
      { ...details, mobileNumber: "1".repeat(16) }, { ...details, address: "a".repeat(501) },
    ]) {
      const response = await request(baseUrl, "/api/account/profile", {
        method: "PUT", body: JSON.stringify(invalid),
      }, account.cookie);
      assert.equal(response.status, 400);
      assert.deepEqual(store.read().users.find((user) => user.id === original.id), persisted);
    }
    if (role !== "admin") {
      assert.equal((await request(baseUrl, "/api/admin/data", {}, account.cookie)).status, 403);
    }
  }
  const owner = await login(baseUrl, "owner@fixture.example.test", "TestOnlyOwner!2026");
  const tutorSave = await request(baseUrl, "/api/admin/tutors", {
    method: "POST", body: JSON.stringify({
      ...details, role: "Tutor", subjects: [], email: "private-tutor@example.test",
    }),
  }, owner.cookie);
  assert.equal(tutorSave.status, 201);
  const ownerData = (await (await request(baseUrl, "/api/admin/data", {}, owner.cookie)).json());
  const tutor = ownerData.tutors[0];
  assert.equal(tutor.email, "private-tutor@example.test");
  assert.equal(tutor.dateOfBirth, details.dateOfBirth);
  assert.equal(tutor.address, details.address);
  assert.equal(tutor.mobileNumber, details.mobileNumber);
  const publicCatalog = (await (await request(baseUrl, "/api/catalog")).json());
  assert.equal(publicCatalog.tutors, undefined);
  assert.equal(publicCatalog.tutorPage, undefined);
  assert.equal(JSON.stringify(publicCatalog).includes("private-tutor@example.test"), false);
  const invalidTutorEmail = await request(baseUrl, `/api/admin/tutors/${tutor.id}`, {
    method: "PUT", body: JSON.stringify({ email: "invalid" }),
  }, owner.cookie);
  assert.equal(invalidTutorEmail.status, 400);
  const reopened = createStore(dbPath, storagePath).read();
  assert.deepEqual(reopened.users, store.read().users);
  assert.deepEqual(reopened.tutors, store.read().tutors);
  assert.equal((await (await request(baseUrl, "/api/status")).json()).user, null);
});

test("expired and cancelled subscriptions cannot open materials but keep an account end date", async (context) => {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-expiry-"));
  const dbPath = path.join(temporaryRoot, "staging-db.json");
  const storagePath = path.join(temporaryRoot, "materials");
  const server = createAppServer({ dbPath, storagePath });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  });
  const store = createStore(dbPath, storagePath);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  store.update((database) => { database.subscriptionsEnabled = true; });
  const customer = await login(baseUrl, "customer@fixture.example.test", "TestOnlyCustomer!2026");
  const activate = await request(baseUrl, "/api/staging/activate-subscription", {
    method: "POST", body: JSON.stringify({ planId: "complete", billing: "monthly" }),
  }, customer.cookie);
  assert.equal(activate.status, 201);
  assert.equal((await request(baseUrl, "/api/materials/1/content", {}, customer.cookie)).status, 200);
  // Scheduled cancellation retains access until the period actually ends.
  store.update((database) => { database.subscriptions[0].cancelAtPeriodEnd = true; });
  assert.equal((await request(baseUrl, "/api/materials/1/content", {}, customer.cookie)).status, 200);
  const end = new Date(Date.now() - 1000).toISOString();
  for (const status of ["active", "trialing", "past_due", "cancelled"]) {
    store.update((database) => {
      Object.assign(database.subscriptions[0], { status, currentPeriodEnd: end });
    });
    assert.equal((await request(baseUrl, "/api/materials/1/content", {}, customer.cookie)).status, 403);
    for (const pathname of ["/api/status", "/api/account/subscription"]) {
      const subscription = (await (await request(baseUrl, pathname, {}, customer.cookie)).json()).subscription;
      assert.equal(subscription.currentPeriodEnd, end);
      assert.equal(subscription.status, status);
    }
  }
  store.update((database) => {
    Object.assign(database.subscriptions[0], {
      status: "cancelled", currentPeriodEnd: new Date(Date.now() + 86400000).toISOString(),
    });
  });
  assert.equal((await request(baseUrl, "/api/materials/1/content", {}, customer.cookie)).status, 403);
  assert.equal((await request(baseUrl, "/api/account/profile", {}, customer.cookie)).status, 200);
});

test("functional staging API protects and persists core workflows", async (context) => {
  const previousAdminEmail = process.env.STAGING_ADMIN_EMAIL;
  const previousAdminPassword = process.env.STAGING_ADMIN_PASSWORD;
  const previousCustomerPassword = process.env.STAGING_CUSTOMER_PASSWORD;
  process.env.STAGING_ADMIN_EMAIL = "owner@fixture.example.test";
  process.env.STAGING_ADMIN_PASSWORD = "TestOnlyOwner!2026";
  process.env.STAGING_CUSTOMER_PASSWORD = "TestOnlyCustomer!2026";
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-staging-"));
  createStore(path.join(temporaryRoot, "staging-db.json"), path.join(temporaryRoot, "materials"))
    .update((database) => { database.subscriptionsEnabled = true; });
  const server = createAppServer({
    dbPath: path.join(temporaryRoot, "staging-db.json"),
    storagePath: path.join(temporaryRoot, "materials"),
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
    if (previousAdminEmail === undefined) delete process.env.STAGING_ADMIN_EMAIL;
    else process.env.STAGING_ADMIN_EMAIL = previousAdminEmail;
    if (previousAdminPassword === undefined) delete process.env.STAGING_ADMIN_PASSWORD;
    else process.env.STAGING_ADMIN_PASSWORD = previousAdminPassword;
    if (previousCustomerPassword === undefined) delete process.env.STAGING_CUSTOMER_PASSWORD;
    else process.env.STAGING_CUSTOMER_PASSWORD = previousCustomerPassword;
  });
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const page = await request(baseUrl, "/");
  const html = await page.text();
  assert.match(html, /rel="icon"[^>]*href="\/assets\/favicon\.png"/);
  assert.match(html, /rel="icon"[^>]*href="\/favicon\.ico"/);
  for (const [pathname, contentType, signature] of [
    ["/assets/igcse-logo.png", "image/png", Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])],
    ["/assets/favicon.png", "image/png", Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])],
    ["/favicon.ico", "image/x-icon", Buffer.from([0, 0, 1, 0])],
  ]) {
    const asset = await request(baseUrl, pathname);
    assert.equal(asset.status, 200);
    assert.equal(asset.headers.get("content-type"), contentType);
    const bytes = Buffer.from(await asset.arrayBuffer());
    assert.ok(bytes.subarray(0, signature.length).equals(signature));
  }
  const privateDatabase = await request(baseUrl, "/data/staging-db.json");
  assert.equal(privateDatabase.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal((await privateDatabase.text()).includes('"hash"'), false);

  const unauthorised = await request(baseUrl, "/api/admin/data");
  assert.equal(unauthorised.status, 401);

  const customerLogin = await login(baseUrl, "customer@fixture.example.test", "TestOnlyCustomer!2026");
  assert.equal(customerLogin.response.status, 200);
  assert.equal(customerLogin.body.user.role, "customer");

  const lockedMaterial = await request(
    baseUrl,
    "/api/materials/4/content",
    {},
    customerLogin.cookie,
  );
  assert.equal(lockedMaterial.status, 403);

  const activation = await request(
    baseUrl,
    "/api/staging/activate-subscription",
    {
      method: "POST",
      body: JSON.stringify({ planId: "ks4", billing: "annual" }),
    },
    customerLogin.cookie,
  );
  assert.equal(activation.status, 201);
  assert.equal((await activation.json()).subscription.status, "active");

  const unlockedMaterial = await request(
    baseUrl,
    "/api/materials/4/content",
    {},
    customerLogin.cookie,
  );
  assert.equal(unlockedMaterial.status, 200);

  const enquiry = await request(baseUrl, "/api/enquiries", {
    method: "POST",
    body: JSON.stringify({
      name: "Staging Parent",
      email: "staging-customer@fixture.example.test",
      year: "Year 10",
      subject: "Physics",
      time: "Wednesday evening",
    }),
  });
  assert.equal(enquiry.status, 201);
  const enquiryBody = await enquiry.json();
  assert.equal(enquiryBody.enquiry.tutor, undefined);
  assert.equal(enquiryBody.enquiry.tutorName, undefined);

  const adminLogin = await login(
    baseUrl,
    "owner@fixture.example.test",
    "TestOnlyOwner!2026",
  );
  assert.equal(adminLogin.response.status, 200);
  assert.equal(adminLogin.body.user.role, "admin");
  assert.equal(adminLogin.body.user.name, "Library Owner");

  const adminData = await request(
    baseUrl,
    "/api/admin/data",
    {},
    adminLogin.cookie,
  );
  assert.equal(adminData.status, 200);
  const dashboard = await adminData.json();
  assert.equal(dashboard.metrics.activeSubscriptions, 1);
  assert.ok(dashboard.enquiries.some((item) => item.email === "staging-customer@fixture.example.test"));

  const enquiryUpdate = await request(
    baseUrl,
    `/api/admin/enquiries/${enquiryBody.enquiry.id}`,
    {
      method: "PUT",
      body: JSON.stringify({ status: "contacted" }),
    },
    adminLogin.cookie,
  );
  assert.equal(enquiryUpdate.status, 200);
  assert.equal((await enquiryUpdate.json()).enquiry.status, "contacted");

  const planUpdate = await request(
    baseUrl,
    "/api/admin/plans/ks3",
    {
      method: "PUT",
      body: JSON.stringify({
        name: "KS3 Library",
        years: "Years 7–9",
        monthly: 105,
        annual: 1100,
        featured: false,
        published: true,
        features: ["All KS3 subjects"],
      }),
    },
    adminLogin.cookie,
  );
  assert.equal(planUpdate.status, 200);
  assert.equal((await planUpdate.json()).plan.monthly, 105);

  const accessUpdate = await request(
    baseUrl,
    "/api/admin/customers/usr_parent/subscription",
    {
      method: "PUT",
      body: JSON.stringify({
        planId: "complete",
        billing: "monthly",
        status: "past_due",
      }),
    },
    adminLogin.cookie,
  );
  assert.equal(accessUpdate.status, 200);
  assert.equal((await accessUpdate.json()).subscription.planId, "complete");

  const material = await request(
    baseUrl,
    "/api/admin/materials",
    {
      method: "POST",
      body: JSON.stringify({
        title: "Staging chemistry notes",
        stage: "KS4",
        year: "Year 10",
        subject: "Science",
        type: "Revision",
        topic: "Chemistry",
        description: "A persisted staging material.",
        content: "Staging protected content.",
        answers: true,
        published: true,
        fileName: "renderer-sample.pdf",
        fileData: `data:application/pdf;base64,${fs.readFileSync(path.join(__dirname, "fixtures/renderer-sample.pdf")).toString("base64")}`,
      }),
    },
    adminLogin.cookie,
  );
  assert.equal(material.status, 201);

  const catalogue = await request(baseUrl, "/api/catalog");
  const catalogueBody = await catalogue.json();
  assert.equal(catalogueBody.tutors, undefined);
  assert.equal(catalogueBody.tutorPage, undefined);
  assert.equal(catalogueBody.homepage.bookCoverText, "IGCSE\nLIBRARY");
  const publicMaterial = catalogueBody.resources.find(
    (item) => item.title === "Staging chemistry notes",
  );
  assert.ok(publicMaterial);
  assert.equal(publicMaterial.content, undefined);

  const homepage = {
    headline: "Your next chapter starts here.",
    intro: "Study at your pace with the IGCSE Library.",
    bookCoverText: "MY STUDY\nLIBRARY",
    subjectsHeading: "Explore current and upcoming subjects",
    subjectsIntro: "Choose a subject to see what is ready.",
  };
  for (const [pathname, method, body] of [
    ["/api/admin/homepage", "PUT", homepage],
    ["/api/admin/subjects", "POST", {}],
    ["/api/admin/subjects/science", "PUT", { published: false }],
    ["/api/admin/subjects/order", "PUT", { ids: [] }],
  ]) {
    const anonymous = await request(baseUrl, pathname, {
      method,
      body: JSON.stringify(body),
    });
    assert.equal(anonymous.status, 401);
    const customer = await request(baseUrl, pathname, {
      method,
      body: JSON.stringify(body),
    }, customerLogin.cookie);
    assert.equal(customer.status, 403);
  }

  const homepageUpdate = await request(baseUrl, "/api/admin/homepage", {
    method: "PUT",
    body: JSON.stringify(homepage),
  }, adminLogin.cookie);
  assert.equal(homepageUpdate.status, 200);
  assert.deepEqual((await homepageUpdate.json()).homepage, homepage);

  const invalidHomepage = await request(baseUrl, "/api/admin/homepage", {
    method: "PUT",
    body: JSON.stringify({ ...homepage, headline: " " }),
  }, adminLogin.cookie);
  assert.equal(invalidHomepage.status, 400);

  for (const bookCoverText of [" ", null, 123, "a".repeat(41), "ONE\nTWO\nTHREE"]) {
    const invalidCover = await request(baseUrl, "/api/admin/homepage", {
      method: "PUT",
      body: JSON.stringify({ ...homepage, bookCoverText }),
    }, adminLogin.cookie);
    assert.equal(invalidCover.status, 400);
  }
  const unchangedHomepage = await (await request(baseUrl, "/api/catalog")).json();
  assert.deepEqual(unchangedHomepage.homepage, homepage);

  const windowsLineBreaks = await request(baseUrl, "/api/admin/homepage", {
    method: "PUT",
    body: JSON.stringify({ ...homepage, bookCoverText: "MY STUDY\r\nLIBRARY" }),
  }, adminLogin.cookie);
  assert.equal(windowsLineBreaks.status, 200);
  assert.deepEqual((await windowsLineBreaks.json()).homepage, homepage);

  const legacyHomepage = { ...homepage };
  delete legacyHomepage.bookCoverText;
  const legacyHomepageUpdate = await request(baseUrl, "/api/admin/homepage", {
    method: "PUT",
    body: JSON.stringify(legacyHomepage),
  }, adminLogin.cookie);
  assert.equal(legacyHomepageUpdate.status, 200);
  assert.deepEqual((await legacyHomepageUpdate.json()).homepage, homepage);
  const updatedCatalogue = await (await request(baseUrl, "/api/catalog")).json();
  assert.deepEqual(updatedCatalogue.homepage, homepage);

  const draftSubject = {
    name: "Biology",
    symbol: "🧬",
    description: "Cells, living systems and practical skills.",
    status: "coming-soon",
    published: false,
  };
  const subjectCreate = await request(baseUrl, "/api/admin/subjects", {
    method: "POST",
    body: JSON.stringify(draftSubject),
  }, adminLogin.cookie);
  assert.equal(subjectCreate.status, 201);
  const newSubject = (await subjectCreate.json()).subject;
  const draftCatalogue = await (await request(baseUrl, "/api/catalog")).json();
  assert.deepEqual(draftCatalogue.homepage, homepage);
  assert.equal(draftCatalogue.subjects.some((item) => item.id === newSubject.id), false);

  const duplicateSubject = await request(baseUrl, "/api/admin/subjects", {
    method: "POST",
    body: JSON.stringify({ ...draftSubject, name: "biology" }),
  }, adminLogin.cookie);
  assert.equal(duplicateSubject.status, 409);

  const invalidSubject = await request(baseUrl, "/api/admin/subjects", {
    method: "POST",
    body: JSON.stringify({ ...draftSubject, name: "Chemistry", status: "live" }),
  }, adminLogin.cookie);
  assert.equal(invalidSubject.status, 400);

  const publishSubject = await request(baseUrl, `/api/admin/subjects/${newSubject.id}`, {
    method: "PUT",
    body: JSON.stringify({ published: true, description: "Biology is on the way." }),
  }, adminLogin.cookie);
  assert.equal(publishSubject.status, 200);
  const hiddenScience = await request(baseUrl, "/api/admin/subjects/science", {
    method: "PUT",
    body: JSON.stringify({ published: false }),
  }, adminLogin.cookie);
  assert.equal(hiddenScience.status, 200);
  const ids = [newSubject.id, "science", "physics", "additional-mathematics", "mathematics"];
  const orderUpdate = await request(baseUrl, "/api/admin/subjects/order", {
    method: "PUT",
    body: JSON.stringify({ ids }),
  }, adminLogin.cookie);
  assert.equal(orderUpdate.status, 200);
  const invalidOrder = await request(baseUrl, "/api/admin/subjects/order", {
    method: "PUT",
    body: JSON.stringify({ ids: ["physics", "physics"] }),
  }, adminLogin.cookie);
  assert.equal(invalidOrder.status, 400);
  const staleOrder = await request(baseUrl, "/api/admin/subjects/order", {
    method: "PUT",
    body: JSON.stringify({ ids: ["physics"] }),
  }, adminLogin.cookie);
  assert.equal(staleOrder.status, 409);

  const editedCatalogue = await (await request(baseUrl, "/api/catalog")).json();
  assert.deepEqual(editedCatalogue.subjects.map((item) => item.id), [
    newSubject.id, "physics", "additional-mathematics", "mathematics",
  ]);
  assert.equal(editedCatalogue.subjects[0].status, "coming-soon");
  assert.equal(editedCatalogue.subjects[0].description, "Biology is on the way.");
  // Hiding a homepage card must not remove its published learning materials.
  assert.ok(editedCatalogue.resources.some((item) => item.subject === "Science"));
  const editedAdmin = await (await request(baseUrl, "/api/admin/data", {}, adminLogin.cookie)).json();
  assert.deepEqual(editedAdmin.subjects.map((item) => item.id), ids);
  assert.ok(editedAdmin.activity.some((item) => item.type === "homepage"));
  assert.ok(editedAdmin.activity.some((item) => item.type === "subject"));

  const makeAvailable = await request(baseUrl, `/api/admin/subjects/${newSubject.id}`, {
    method: "PUT",
    body: JSON.stringify({ status: "available", name: "Biology & Life Science", symbol: "B" }),
  }, adminLogin.cookie);
  assert.equal(makeAvailable.status, 200);
  const savedStore = createStore(
    path.join(temporaryRoot, "staging-db.json"),
    path.join(temporaryRoot, "materials"),
  ).read();
  assert.deepEqual(savedStore.homepage, homepage);
  assert.equal(savedStore.subjects[0].status, "available");
  assert.equal(savedStore.subjects[0].name, "Biology & Life Science");
  assert.equal(savedStore.subjects[0].symbol, "B");
  assert.equal(savedStore.subjects.find((item) => item.id === "science").published, false);
});

test("homepage migration preserves existing staging records and saved content", (context) => {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-migration-"));
  context.after(() => fs.rmSync(temporaryRoot, { recursive: true, force: true }));
  const dbPath = path.join(temporaryRoot, "staging-db.json");
  const storagePath = path.join(temporaryRoot, "materials");
  const legacy = createStore(dbPath, storagePath).read();
  delete legacy.homepage;
  delete legacy.subjects;
  legacy.version = 1;
  legacy.plans[0].monthly = 123;
  legacy.users[0].name = "Existing owner";
  fs.writeFileSync(dbPath, JSON.stringify(legacy));

  const migratedStore = createStore(dbPath, storagePath);
  const migrated = migratedStore.read();
  assert.equal(migrated.version, 6);
  assert.equal(migrated.subjects.length, 4);
  assert.equal(migrated.homepage.headline, "Learning resources for Years 7–11.");
  assert.equal(migrated.homepage.bookCoverText, "IGCSE\nLIBRARY");
  for (const field of ["users", "resources", "subscriptions", "enquiries", "activity"]) {
    assert.deepEqual(migrated[field], legacy[field]);
  }
  assert.equal(migrated.plans[0].annual, 1328.4);
  assert.deepEqual(migrated.plans.map((plan, index) => ({ ...plan, annual: legacy.plans[index].annual })), legacy.plans);
  migratedStore.update((database) => {
    database.homepage.headline = "An existing saved headline";
    delete database.homepage.bookCoverText;
    database.subjects = [];
  });
  const reopened = createStore(dbPath, storagePath).read();
  assert.equal(reopened.homepage.headline, "An existing saved headline");
  assert.equal(reopened.homepage.bookCoverText, "IGCSE\nLIBRARY");
  assert.deepEqual(reopened.subjects, []);
  migratedStore.update((database) => {
    database.homepage.bookCoverText = "MY STUDY\nLIBRARY";
  });
  const customised = createStore(dbPath, storagePath).read();
  assert.equal(customised.homepage.bookCoverText, "MY STUDY\nLIBRARY");
  assert.equal(customised.homepage.headline, "An existing saved headline");
  assert.deepEqual(customised.subjects, []);
});

test("legacy migration keeps a neutral owner and preserves credentials and custom content", (context) => {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-owner-"));
  context.after(() => fs.rmSync(temporaryRoot, { recursive: true, force: true }));
  const dbPath = path.join(temporaryRoot, "staging-db.json");
  const storagePath = path.join(temporaryRoot, "materials");
  const store = createStore(dbPath, storagePath);
  store.update((database) => {
    database.version = 2;
    database.users[0].name = "Library Owner";
    database.homepage.headline = "An owner-edited headline";
    database.homepage.intro = "Worksheets, revision notes, original trial papers and experienced tutors—all organised in one focused library.";
    database.enquiries[0].tutor = "amira";
    database.enquiries[1].tutor = "historical-tutor";
  });
  const previous = store.read();
  const migrated = createStore(dbPath, storagePath).read();
  assert.equal(migrated.version, 6);
  assert.equal(migrated.users[0].name, "Library Owner");
  for (const field of ["email", "salt", "hash", "role", "id"]) {
    assert.equal(migrated.users[0][field], previous.users[0][field]);
  }
  assert.equal(migrated.homepage.headline, "An owner-edited headline");
  assert.ok(migrated.homepage.intro.includes("tuition support"));
  assert.equal(migrated.enquiries[0].tutor, undefined);
  assert.equal(migrated.enquiries[1].tutor, "historical-tutor");
  for (const field of ["plans", "resources", "subjects", "subscriptions"]) {
    assert.deepEqual(migrated[field], previous[field]);
  }
  store.update((database) => {
    database.homepage.intro = "A custom introduction written by the owner.";
  });
  assert.equal(
    createStore(dbPath, storagePath).read().homepage.intro,
    "A custom introduction written by the owner.",
  );
});

test("admin manages private tutors without public pages or tutor-specific enquiries", async (context) => {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-tutors-"));
  const dbPath = path.join(temporaryRoot, "staging-db.json");
  const storagePath = path.join(temporaryRoot, "materials");
  const server = createAppServer({ dbPath, storagePath });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const admin = await login(
    baseUrl,
    process.env.STAGING_ADMIN_EMAIL || "owner@fixture.example.test",
    process.env.STAGING_ADMIN_PASSWORD || "TestOnlyOwner!2026",
  );
  const customer = await login(
    baseUrl, "customer@fixture.example.test", process.env.STAGING_CUSTOMER_PASSWORD || "TestOnlyCustomer!2026",
  );
  assert.equal(admin.response.status, 200);
  assert.equal(customer.response.status, 200);
  const details = {
    name: "QA Tutor",
    role: "Tutor",
    initials: "",
    subjects: ["Physics", "Mathematics"],
    email: "private-staff@example.test",
    // Legacy publish requests cannot expose staff details.
    published: true,
  };
  for (const [pathname, method, body] of [
    ["/api/admin/tutors", "POST", details],
    ["/api/admin/tutors/not-found", "PUT", { name: "Changed" }],
  ]) {
    for (const [cookie, status] of [["", 401], [customer.cookie, 403]]) {
      const response = await request(baseUrl, pathname, {
        method, body: JSON.stringify(body),
      }, cookie);
      assert.equal(response.status, status);
    }
  }

  const removedPage = await request(baseUrl, "/api/admin/tutor-page", {
    method: "PUT", body: JSON.stringify({ headline: "Removed", intro: "Removed" }),
  }, admin.cookie);
  assert.equal(removedPage.status, 404);

  const create = await request(baseUrl, "/api/admin/tutors", {
    method: "POST", body: JSON.stringify(details),
  }, admin.cookie);
  assert.equal(create.status, 201);
  const tutor = (await create.json()).tutor;
  assert.equal(tutor.published, undefined);
  assert.equal(tutor.initials, "QT");
  const catalogue = async () => (await request(baseUrl, "/api/catalog")).json();
  const initialCatalogue = await catalogue();
  assert.equal(initialCatalogue.tutorPage, undefined);
  assert.equal(initialCatalogue.tutors, undefined);
  assert.equal(JSON.stringify(initialCatalogue).includes(details.email), false);

  const sendEnquiry = (legacyTutor) => request(baseUrl, "/api/enquiries", {
    method: "POST",
    body: JSON.stringify({
      name: "QA Parent", email: "qa@example.com", year: "Year 10",
      subject: "Physics", time: "Evenings", ...(legacyTutor !== undefined ? { tutor: legacyTutor } : {}),
    }),
  });
  const centralEnquiry = await sendEnquiry();
  assert.equal(centralEnquiry.status, 201);
  assert.equal((await centralEnquiry.json()).enquiry.tutor, undefined);
  const edit = await request(baseUrl, `/api/admin/tutors/${tutor.id}`, {
    method: "PUT",
    body: JSON.stringify({ published: true, name: "Edited QA Tutor" }),
  }, admin.cookie);
  assert.equal(edit.status, 200);
  assert.equal((await catalogue()).tutors, undefined);
  const legacyEnquiry = await sendEnquiry("retired-staff");
  assert.equal(legacyEnquiry.status, 201);
  const enquiry = (await legacyEnquiry.json()).enquiry;
  assert.equal(enquiry.tutor, undefined);
  assert.equal(enquiry.tutorName, undefined);

  for (const body of [
    { name: " " }, { role: "a".repeat(101) },
    { subjects: "Physics" }, { subjects: Array(21).fill("Maths") },
    { email: "invalid" }, { mobileNumber: "invalid" },
  ]) {
    const invalid = await request(baseUrl, `/api/admin/tutors/${tutor.id}`, {
      method: "PUT", body: JSON.stringify(body),
    }, admin.cookie);
    assert.equal(invalid.status, 400);
  }
  const missing = await request(baseUrl, "/api/admin/tutors/not-found", {
    method: "PUT", body: JSON.stringify({ name: "Missing" }),
  }, admin.cookie);
  assert.equal(missing.status, 404);
  const adminData = await (await request(baseUrl, "/api/admin/data", {}, admin.cookie)).json();
  assert.equal(adminData.tutors.length, 1);
  assert.equal(adminData.tutors[0].name, "Edited QA Tutor");
  assert.equal(adminData.tutors[0].email, details.email);
  assert.deepEqual(adminData.tutors[0].subjects, details.subjects);
  assert.equal(adminData.enquiries.find((item) => item.id === enquiry.id).tutorName, undefined);
  assert.ok(adminData.activity.some((item) => item.type === "tutor"));

  const reopened = createStore(dbPath, storagePath).read();
  assert.equal(reopened.tutorPage, undefined);
  assert.equal(reopened.tutors[0].name, "Edited QA Tutor");
  assert.equal(reopened.tutors[0].published, undefined);
  assert.equal(reopened.tutors[0].photo, undefined);
});

test("tutor migration preserves credentials and intentionally empty profile lists", (context) => {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-tutor-migration-"));
  context.after(() => fs.rmSync(temporaryRoot, { recursive: true, force: true }));
  const dbPath = path.join(temporaryRoot, "staging-db.json");
  const storagePath = path.join(temporaryRoot, "materials");
  const store = createStore(dbPath, storagePath);
  store.update((database) => {
    database.version = 3;
    delete database.tutors;
    delete database.tutorPage;
    database.homepage.headline = "Keep my homepage";
  });
  const previous = store.read();
  const migratedStore = createStore(dbPath, storagePath);
  const migrated = migratedStore.read();
  assert.equal(migrated.version, 6);
  assert.deepEqual(migrated.tutors, []);
  for (const field of ["users", "homepage", "subjects", "resources", "plans", "enquiries", "subscriptions"]) {
    assert.deepEqual(migrated[field], previous[field]);
  }
  migratedStore.update((database) => {
    database.tutors = [];
    database.tutorPage = { headline: "A saved page heading", intro: "Saved introduction" };
  });
  const reopened = createStore(dbPath, storagePath).read();
  assert.deepEqual(reopened.tutors, []);
  assert.equal(reopened.tutorPage, undefined);
});

test("customers and owners change only their own password and renew their sessions", async (context) => {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-password-"));
  const dbPath = path.join(temporaryRoot, "staging-db.json");
  const storagePath = path.join(temporaryRoot, "materials");
  const server = createAppServer({ dbPath, storagePath });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const store = createStore(dbPath, storagePath);
  const endpoint = "/api/auth/change-password";
  const initial = store.read();
  const credentials = [
    {
      role: "customer",
      email: "customer@fixture.example.test",
      currentPassword: process.env.STAGING_CUSTOMER_PASSWORD || "TestOnlyCustomer!2026",
      newPassword: "A fresh customer password 2026",
    },
    {
      role: "admin",
      email: process.env.STAGING_ADMIN_EMAIL || "owner@fixture.example.test",
      currentPassword: process.env.STAGING_ADMIN_PASSWORD || "TestOnlyOwner!2026",
      newPassword: "A fresh owner password 2026",
    },
  ];
  const anonymous = await request(baseUrl, endpoint, {
    method: "POST",
    body: JSON.stringify({
      currentPassword: credentials[0].currentPassword,
      newPassword: credentials[0].newPassword,
      confirmPassword: credentials[0].newPassword,
    }),
  });
  assert.equal(anonymous.status, 401);

  for (const account of credentials) {
    const signedIn = await login(baseUrl, account.email, account.currentPassword);
    const otherDevice = await login(baseUrl, account.email, account.currentPassword);
    assert.equal(signedIn.response.status, 200);
    const userId = signedIn.body.user.id;
    const otherAccount = store.read().users.find((item) => item.id !== userId);
    const original = store.read().users.find((item) => item.id === userId);
    const payload = {
      currentPassword: account.currentPassword,
      newPassword: account.newPassword,
      confirmPassword: account.newPassword,
    };
    const change = (body, headers = {}) => request(baseUrl, endpoint, {
      method: "POST",
      body: JSON.stringify(body),
      headers,
    }, signedIn.cookie);

    const crossSite = await change(payload, { Origin: "https://not-the-library.example" });
    assert.equal(crossSite.status, 403);
    const wrongContentType = await change(payload, { "Content-Type": "text/plain" });
    assert.equal(wrongContentType.status, 415);
    for (const body of [
      null,
      [],
      { ...payload, currentPassword: "" },
      { ...payload, currentPassword: {} },
      { ...payload, newPassword: "short", confirmPassword: "short" },
      { ...payload, newPassword: "a".repeat(129), confirmPassword: "a".repeat(129) },
      { ...payload, newPassword: [] },
      { ...payload, confirmPassword: "Does not match the new password" },
      { ...payload, confirmPassword: undefined },
    ]) {
      const invalid = await change(body);
      assert.equal(invalid.status, 400);
    }
    const wrongCurrent = await change({ ...payload, currentPassword: "incorrect password" });
    assert.equal(wrongCurrent.status, 403);
    assert.deepEqual(store.read().users.find((item) => item.id === userId), original);
    const stillSignedIn = await (await request(baseUrl, "/api/status", {}, signedIn.cookie)).json();
    assert.equal(stillSignedIn.user.id, userId);

    const changed = await change({
      ...payload,
      userId: otherAccount.id,
      email: otherAccount.email,
      role: otherAccount.role,
    });
    assert.equal(changed.status, 200);
    assert.deepEqual(await changed.json(), { ok: true });
    assert.equal(changed.headers.get("cache-control"), "no-store");
    const setCookie = changed.headers.get("set-cookie");
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);
    const renewedCookie = setCookie.split(";")[0];
    assert.notEqual(renewedCookie, signedIn.cookie);

    const saved = store.read();
    const updatedUser = saved.users.find((item) => item.id === userId);
    assert.notEqual(updatedUser.salt, original.salt);
    assert.notEqual(updatedUser.hash, original.hash);
    assert.equal(updatedUser.hash.length, 128);
    assert.ok(Number.isFinite(Date.parse(updatedUser.passwordChangedAt)));
    for (const field of ["id", "email", "name", "role", "stripeCustomerId", "createdAt"]) {
      assert.equal(updatedUser[field], original[field]);
    }
    assert.deepEqual(saved.users.find((item) => item.id === otherAccount.id), otherAccount);
    for (const field of ["homepage", "subjects", "plans", "resources", "tutors", "tutorPage", "subscriptions", "enquiries"]) {
      assert.deepEqual(saved[field], initial[field]);
    }
    assert.equal(JSON.stringify(saved).includes(account.newPassword), false);
    assert.equal(JSON.stringify(saved.activity).includes(account.currentPassword), false);
    for (const cookie of [signedIn.cookie, otherDevice.cookie]) {
      const status = await (await request(baseUrl, "/api/status", {}, cookie)).json();
      assert.equal(status.user, null);
      const staleChange = await request(baseUrl, endpoint, {
        method: "POST",
        body: JSON.stringify({ ...payload, currentPassword: account.newPassword }),
      }, cookie);
      assert.equal(staleChange.status, 401);
    }
    const currentStatus = await (await request(baseUrl, "/api/status", {}, renewedCookie)).json();
    assert.equal(currentStatus.user.id, userId);
    assert.equal(currentStatus.user.role, account.role);
    assert.equal(currentStatus.user.hash, undefined);
    assert.equal(currentStatus.user.salt, undefined);
    assert.equal((await login(baseUrl, account.email, account.currentPassword)).response.status, 401);
    assert.equal((await login(baseUrl, account.email, account.newPassword)).response.status, 200);
    const unchangedPassword = await request(baseUrl, endpoint, {
      method: "POST",
      body: JSON.stringify({
        currentPassword: account.newPassword,
        newPassword: account.newPassword,
        confirmPassword: account.newPassword,
      }),
    }, renewedCookie);
    assert.equal(unchangedPassword.status, 400);
    assert.deepEqual(
      createStore(dbPath, storagePath).read().users.find((item) => item.id === userId),
      updatedUser,
    );
  }
});

test("password-change attempt limiting applies per account and new customers can change passwords", async (context) => {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-password-limit-"));
  const dbPath = path.join(temporaryRoot, "staging-db.json");
  const storagePath = path.join(temporaryRoot, "materials");
  const server = createAppServer({ dbPath, storagePath });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const customer = await login(baseUrl, "customer@fixture.example.test", process.env.STAGING_CUSTOMER_PASSWORD || "TestOnlyCustomer!2026");
  const payload = {
    currentPassword: "incorrect password",
    newPassword: "A new password for testing",
    confirmPassword: "A new password for testing",
  };
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const failed = await request(baseUrl, "/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify(payload),
    }, customer.cookie);
    assert.equal(failed.status, 403);
  }
  const blocked = await request(baseUrl, "/api/auth/change-password", {
    method: "POST",
    body: JSON.stringify({ ...payload, currentPassword: process.env.STAGING_CUSTOMER_PASSWORD || "TestOnlyCustomer!2026" }),
  }, customer.cookie);
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get("retry-after")) > 0);
  assert.ok(Number(blocked.headers.get("retry-after")) <= 900);
  assert.equal((await (await request(baseUrl, "/api/status", {}, customer.cookie)).json()).user.role, "customer");

  const signup = await request(baseUrl, "/api/auth/signup", {
    method: "POST",
    body: JSON.stringify({
      name: "Password QA Customer",
      email: "password-qa@example.test",
      password: "Original signup password",
    }),
  });
  assert.equal(signup.status, 201);
  const signupCookie = signup.headers.get("set-cookie").split(";")[0];
  const newPassword = "A newly registered customer password";
  const changed = await request(baseUrl, "/api/auth/change-password", {
    method: "POST",
    body: JSON.stringify({
      currentPassword: "Original signup password",
      newPassword,
      confirmPassword: newPassword,
    }),
  }, signupCookie);
  assert.equal(changed.status, 200);
  assert.equal((await login(baseUrl, "password-qa@example.test", newPassword)).response.status, 200);
  assert.equal((await login(baseUrl, "password-qa@example.test", "Original signup password")).response.status, 401);
});
