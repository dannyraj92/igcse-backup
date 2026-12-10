require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const vm = require("node:vm");
const { createStore, createAppServer } = require("../server");
const {
  ensureTeacherCodes, saveTeacherFee, savePackage, recordSale, voidSale,
  commissionReport, reportCsv, commissionData, malaysiaToday,
} = require("../commissions");

const now = Date.parse("2027-02-01T12:00:00Z"); // Test clock, not the real application clock.
const baseDb = () => ({ tutors: [
  { id: "qa-a", name: "Tutor A", subjects: ["Mathematics"] },
  { id: "qa-b", name: "Tutor B", subjects: ["Science"] },
  { id: "qa-pending", name: "Pending Applicant", applicationId: "qa-app", applicationStatus: "pending" },
], users: [], plans: [], invoices: [], subscriptions: [], commissionSales: [] });
const packBody = (name = "Year 7 Integers PDF", teachers = [{ tutorId: "qa-a", rate: 10 }]) =>
  ({ name, subject: "Mathematics", unitPrice: 20, active: true, contributors: teachers });
const saleBody = (packageId, overrides = {}) => ({
  packageId, date: "2027-01-15", units: 10, reference: `QA-${crypto.randomUUID()}`,
  requestId: crypto.randomUUID(), notes: "", ...overrides,
});
const report = (database, query = "month=2027-01") => commissionReport(database, new URLSearchParams(query));

test("teacher codes are unique, stable, not reused and preparation fees remain separate from sales", () => {
  const db = baseDb();
  assert.equal(ensureTeacherCodes(db), true);
  assert.deepEqual(db.commissionTeachers.map((teacher) => teacher.code), ["TCH-001", "TCH-002", "TCH-003"]);
  assert.equal(ensureTeacherCodes(db), false);
  db.tutors.shift();
  db.tutors.push({ id: "qa-new", name: "New Teacher" });
  ensureTeacherCodes(db);
  assert.equal(db.commissionTeachers.at(-1).code, "TCH-004");
  saveTeacherFee(db, "qa-b", { preparationFee: 1700.25 });
  assert.equal(db.commissionTeachers[1].preparationFee, 170025);
  assert.equal(db.commissionSales.length, 0);
  assert.equal(commissionData(db).teachers[0].available, false);
  assert.equal(commissionData(db).teachers[2].available, false);
});

test("the requested example groups two Mathematics packages into 15 units, RM300 sales and RM30 commission", () => {
  const db = baseDb();
  const integers = savePackage(db, packBody());
  const decimals = savePackage(db, packBody("Year 7 Decimals PDF"));
  recordSale(db, saleBody(integers.id), "owner", now);
  recordSale(db, saleBody(decimals.id, { units: 5 }), "owner", now);
  const result = report(db);
  assert.equal(result.teachers.length, 1);
  assert.equal(result.teachers[0].teacherCode, "TCH-001");
  assert.equal(result.teachers[0].rows.length, 2);
  assert.equal(result.teachers[0].units, 15);
  assert.equal(result.teachers[0].salesAmount, 30000);
  assert.equal(result.teachers[0].commission, 3000);
  assert.equal(result.totalCommission, 3000);
  const csv = reportCsv(result);
  assert.ok(csv.startsWith("\ufeff"));
  assert.match(csv, /"TCH-001","Tutor A total","","","15","300.00","30.00"/);
  assert.equal(report(db, "start=2027-01-01&end=2027-01-31").totalCommission, 3000);
});

test("multiple contributors, monthly/custom dates, teacher, subject and package filters work independently", () => {
  const db = baseDb();
  const pack = savePackage(db, packBody("Shared PDF", [{ tutorId: "qa-a", rate: 10 }, { tutorId: "qa-b", rate: 12.5 }]));
  recordSale(db, saleBody(pack.id, { date: "2027-01-01", units: 2 }), "owner", now);
  recordSale(db, saleBody(pack.id, { date: "2027-01-31", units: 3 }), "owner", now);
  recordSale(db, saleBody(pack.id, { date: "2027-02-01", units: 1 }), "owner", now);
  assert.equal(report(db).teachers.length, 2);
  assert.equal(report(db).totalCommission, 2250);
  assert.equal(report(db, "month=2027-01&teacherCode=TCH-002").totalCommission, 1250);
  assert.equal(report(db, "month=2027-01&subject=Science").teachers.length, 0);
  assert.equal(report(db, `month=2027-01&packageId=${pack.id}`).totalCommission, 2250);
  assert.equal(report(db, "start=2027-01-31&end=2027-01-31").totalCommission, 1350);
  assert.equal(report(db, "month=2027-02").totalCommission, 450);
  assert.equal(malaysiaToday(Date.parse("2026-11-27T16:01:00Z")), "2026-11-28");
});

test("recorded sales preserve original price, teacher code/name and rates after later edits", () => {
  const db = baseDb();
  const pack = savePackage(db, packBody());
  const sale = recordSale(db, saleBody(pack.id), "owner", now).sale;
  const snapshot = JSON.stringify(sale);
  db.tutors[0].name = "Renamed teacher";
  savePackage(db, { ...packBody(), unitPrice: 30, contributors: [{ tutorId: "qa-a", rate: 20 }] }, pack.id);
  recordSale(db, saleBody(pack.id, { units: 1 }), "owner", now);
  assert.equal(JSON.stringify(sale), snapshot);
  assert.equal(report(db).teachers[0].rows.length, 1);
  assert.deepEqual(report(db).teachers[0].rows[0].rates, [1000, 2000]);
  assert.equal(report(db).totalCommission, 2600);
  saveTeacherFee(db, "qa-a", { preparationFee: 1700 });
  assert.equal(report(db).totalCommission, 2600);
});

test("sale entry ignores caller-supplied prices/commissions and prevents duplicate references and retries", () => {
  const db = baseDb();
  const pack = savePackage(db, packBody());
  const body = saleBody(pack.id, { units: 3, unitPrice: 1, salesAmount: 1, credits: [{ commission: 1 }] });
  const first = recordSale(db, body, "owner", now);
  assert.equal(first.sale.salesAmount, 6000);
  assert.equal(first.sale.credits[0].commission, 600);
  assert.equal(recordSale(db, body, "owner", now).created, false);
  assert.equal(db.commissionSales.length, 1);
  assert.throws(() => recordSale(db, { ...body, units: 4 }, "owner", now), (error) => error.statusCode === 409);
  assert.throws(() => recordSale(db, { ...body, requestId: crypto.randomUUID() }, "owner", now), (error) => error.statusCode === 409);
});

test("voiding excludes an erroneous entry from reports while preserving its full audit record", () => {
  const db = baseDb();
  const pack = savePackage(db, packBody());
  const sale = recordSale(db, saleBody(pack.id), "owner", now).sale;
  assert.throws(() => voidSale(db, sale.id, { reason: " " }, "owner"));
  voidSale(db, sale.id, { reason: "Wrong quantity entered." }, "owner");
  assert.equal(report(db).totalCommission, 0);
  assert.equal(db.commissionSales[0].salesAmount, 20000);
  assert.equal(db.commissionSales[0].voidReason, "Wrong quantity entered.");
  const voidedAt = sale.voidedAt;
  voidSale(db, sale.id, { reason: "Duplicate retry" }, "owner");
  assert.equal(sale.voidedAt, voidedAt);
  assert.equal(sale.voidReason, "Wrong quantity entered.");
  assert.equal(recordSale(db, saleBody(pack.id, { reference: sale.reference, units: 5 }), "owner", now).created, true);
});

test("server-side validation rejects invalid money, rates, contributors, units, references and date ranges", () => {
  for (const changes of [
    { unitPrice: "20" }, { unitPrice: -1 }, { unitPrice: 1.001 }, { unitPrice: Infinity },
    { unitPrice: 10000000 }, { name: "" }, { name: "A".repeat(141) }, { subject: {} }, { active: "true" },
    { contributors: [] }, { contributors: [{ tutorId: "unknown", rate: 10 }] },
    { contributors: [{ tutorId: "qa-pending", rate: 10 }] },
    { contributors: [{ tutorId: "qa-a", rate: 10 }, { tutorId: "qa-a", rate: 20 }] },
    { contributors: [{ tutorId: "qa-a", rate: -1 }] },
    { contributors: [{ tutorId: "qa-a", rate: 100.01 }] },
    { contributors: [{ tutorId: "qa-a", rate: 60 }, { tutorId: "qa-b", rate: 60 }] },
  ]) assert.throws(() => savePackage(baseDb(), { ...packBody(), ...changes }));
  const db = baseDb();
  const pack = savePackage(db, packBody());
  for (const changes of [
    { units: 0 }, { units: 1.5 }, { units: "10" }, { units: 100001 }, { reference: "" },
    { date: "2027-02-30" }, { date: "2027-02-02" }, { date: {} }, { packageId: "../../unsafe" },
    { requestId: "" }, { requestId: "-".repeat(36) }, { notes: [] },
  ]) assert.throws(() => recordSale(db, saleBody(pack.id, changes), "owner", now));
  savePackage(db, { ...packBody(), active: false }, pack.id);
  assert.throws(() => recordSale(db, saleBody(pack.id), "owner", now));
  for (const query of ["month=2027-13", "month=2027-1", "", "start=2027-01-02&end=2027-01-01",
    "start=2027-02-30&end=2027-03-01", "month=2027-01&start=2027-01-01",
    "month=2027-01&teacherCode=<script>", "month=2027-01&packageId=../../private"]) {
    assert.throws(() => report(db, query), query);
  }
  assert.throws(() => saveTeacherFee(db, "qa-a", { preparationFee: -1 }));
  assert.equal(db.commissionSales.length, 0);
});

test("CSV preserves quotes/Unicode and neutralises spreadsheet formula injection", () => {
  const db = baseDb();
  db.tutors[0].name = '=HYPERLINK("unsafe")';
  const pack = savePackage(db, { ...packBody(' +SUM(1,2) "教师"'), subject: "@Mathematics" });
  recordSale(db, saleBody(pack.id), "owner", now);
  const csv = reportCsv(report(db));
  assert.ok(csv.includes(`"'=HYPERLINK(""unsafe"")"`));
  assert.ok(csv.includes(`"'+SUM(1,2) ""教师"""`));
  assert.ok(csv.includes(`"'@Mathematics"`));
});

test("commission rounding is exact in sen and oversized report totals are rejected", () => {
  const db = baseDb();
  const pack = savePackage(db, { ...packBody(), unitPrice: 0.05 });
  recordSale(db, saleBody(pack.id, { units: 1 }), "owner", now);
  assert.equal(report(db).totalCommission, 1); // Half a sen rounds up, not a floating-point approximation.
  const sale = db.commissionSales[0];
  const tooLarge = Number.MAX_SAFE_INTEGER;
  db.commissionSales = [sale, { ...structuredClone(sale), units: tooLarge }];
  assert.throws(() => report(db), /totals are too large/);
  db.commissionSales = [
    { ...sale, packageId: "first", salesAmount: tooLarge },
    { ...sale, packageId: "second" },
  ];
  assert.throws(() => report(db), /totals are too large/);
  db.commissionSales = [
    { ...sale, credits: [{ ...sale.credits[0], commission: tooLarge }] },
    { ...sale, credits: [{ ...sale.credits[0], teacherCode: "TCH-002", commission: tooLarge }] },
  ];
  assert.throws(() => report(db), /totals are too large/);
});

async function fixture(context) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-commission-tests-"));
  const dbPath = path.join(directory, "db.json"), storagePath = path.join(directory, "materials");
  const store = createStore(dbPath, storagePath);
  const server = createAppServer({ dbPath, storagePath, emailWorker: false });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (route, method = "GET", body, cookie = "", origin) => fetch(base + route, {
    method, headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}),
      ...(origin ? { Origin: origin } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const login = async (role) => (await request("/api/auth/login", "POST", {
    email: process.env[role === "admin" ? "STAGING_ADMIN_EMAIL" : "STAGING_CUSTOMER_EMAIL"],
    password: process.env[role === "admin" ? "STAGING_ADMIN_PASSWORD" : "STAGING_CUSTOMER_PASSWORD"],
  })).headers.get("set-cookie").split(";")[0];
  return { store, request, owner: await login("admin"), customer: await login("customer"), dbPath, storagePath };
}

test("only owners can configure, record or export commissions; all records persist independently of Stripe", async (context) => {
  const f = await fixture(context);
  const before = f.store.read();
  const create = await f.request("/api/admin/tutors", "POST", { name: "Accounting Teacher", role: "Examiner", subjects: ["Mathematics"] }, f.owner);
  const tutor = (await create.json()).tutor;
  const body = packBody("Accounting PDF", [{ tutorId: tutor.id, rate: 10 }]);
  for (const cookie of ["", f.customer]) {
    assert.equal((await f.request("/api/admin/commissions/packages", "POST", body, cookie)).status, cookie ? 403 : 401);
    assert.equal((await f.request("/api/admin/commissions/report?month=2026-11", "GET", undefined, cookie)).status, cookie ? 403 : 401);
    assert.equal((await f.request("/api/admin/commissions/export?month=2026-11", "GET", undefined, cookie)).status, cookie ? 403 : 401);
  }
  f.store.update((database) => { database.users.find((user) => user.role === "customer").role = "tutor"; });
  for (const [route, method, payload] of [
    ["/api/admin/commissions/packages", "POST", body],
    ["/api/admin/commissions/report?month=2026-11", "GET"],
    ["/api/admin/commissions/export?month=2026-11", "GET"],
  ]) assert.equal((await f.request(route, method, payload, f.customer)).status, 403);
  f.store.update((database) => { database.users.find((user) => user.role === "tutor").role = "customer"; });
  assert.equal((await f.request("/api/admin/commissions/packages", "POST", body, f.owner, "https://cross-site.example.test")).status, 403);
  const packResponse = await f.request("/api/admin/commissions/packages", "POST", body, f.owner);
  assert.equal(packResponse.status, 201);
  const pack = (await packResponse.json()).package;
  const sale = saleBody(pack.id, { date: "2026-01-15" });
  assert.equal((await f.request("/api/admin/commissions/sales", "POST", sale, f.owner)).status, 201);
  assert.equal((await f.request("/api/admin/commissions/sales", "POST", sale, f.owner)).status, 200);
  const result = await (await f.request("/api/admin/commissions/report?month=2026-01", "GET", undefined, f.owner)).json();
  assert.equal(result.totalCommission, 2000);
  const csv = await f.request("/api/admin/commissions/export?month=2026-01", "GET", undefined, f.owner);
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get("content-type"), /text\/csv/);
  assert.match(csv.headers.get("cache-control"), /no-store/);
  assert.match(await csv.text(), /200.00.*20.00/);
  const saved = createStore(f.dbPath, f.storagePath).read();
  assert.equal(saved.commissionSales.length, 1);
  assert.equal(saved.commissionTeachers[0].code, "TCH-001");
  for (const key of ["invoices", "plans", "subscriptions", "checkoutAttempts", "webhookEvents"]) assert.deepEqual(saved[key], before[key]);
  const catalog = await (await f.request("/api/catalog")).json();
  assert.equal(catalog.commissions, undefined);
  assert.equal(JSON.stringify(catalog).includes("TCH-001"), false);
  assert.equal((await f.request("/api/admin/commissions/teachers/" + tutor.id, "PUT", { preparationFee: 1700 }, f.owner)).status, 200);
  const admin = await (await f.request("/api/admin/data", "GET", undefined, f.owner)).json();
  assert.equal(admin.commissions.teachers[0].preparationFee, 170000);
  const voidResponse = await f.request(`/api/admin/commissions/sales/${saved.commissionSales[0].id}/void`, "POST", { reason: "Test correction" }, f.owner);
  assert.equal(voidResponse.status, 200);
  assert.equal((await (await f.request("/api/admin/commissions/report?month=2026-01", "GET", undefined, f.owner)).json()).totalCommission, 0);
});

test("initializing commission storage preserves existing records and failed writes roll back sales", async (context) => {
  const f = await fixture(context);
  f.store.update((database) => {
    database.tutors.push({ id: "qa-migration", name: "Migration Teacher", subjects: ["Mathematics"] });
    delete database.commissionTeachers;
    delete database.commissionPackages;
    delete database.commissionSales;
  });
  const before = f.store.read();
  const migrated = createStore(f.dbPath, f.storagePath);
  const after = migrated.read();
  for (const [key, value] of Object.entries(before)) assert.deepEqual(after[key], value, key);
  assert.equal(after.commissionTeachers[0].code, "TCH-001");
  assert.deepEqual(after.commissionPackages, []);
  assert.deepEqual(after.commissionSales, []);
  let pack;
  migrated.update((database) => {
    pack = savePackage(database, packBody("Rollback PDF", [{ tutorId: "qa-migration", rate: 10 }]));
  });
  const saved = migrated.read();
  assert.throws(() => migrated.update((database) => {
    recordSale(database, saleBody(pack.id, { date: "2026-01-15" }), "owner");
    throw new Error("Simulated failure before commit");
  }), /Simulated failure/);
  assert.deepEqual(migrated.read(), saved);
});

test("dashboard report HTML escapes content and never offers commission controls to public or customer pages", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8").replace(/\nbootstrap\(\);\s*$/, "");
  const sandbox = { document: { querySelector: () => ({}), addEventListener() {} }, window: { addEventListener() {} },
    URLSearchParams, module: { exports: {} } };
  vm.runInNewContext(`${source}; module.exports = { state, renderCommissions, renderCommissionResults, renderAdmin, resetCommissionReport };`, sandbox);
  const view = sandbox.module.exports, db = baseDb();
  db.tutors[0].name = "<Teacher>";
  const pack = savePackage(db, packBody("<PDF>"));
  recordSale(db, saleBody(pack.id), "owner", now);
  view.state.adminData = { commissions: commissionData(db) };
  view.state.commissionReport = report(db);
  view.state.commissionReportQuery = "month=2027-01";
  const html = view.renderCommissions();
  assert.match(html, /Generate Commission Report|Export CSV \(Excel\)/);
  assert.match(html, /&lt;Teacher&gt; total/);
  assert.match(html, /&lt;PDF&gt;/);
  assert.match(html, /RM200.00|RM20.00/);
  assert.doesNotMatch(html, /<Teacher>|<PDF>/);
  assert.doesNotMatch(view.renderAdmin(), /commission-report-form/);
  view.state.user = { id: "customer", role: "customer" };
  assert.doesNotMatch(view.renderAdmin(), /commission-report-form/);
  view.resetCommissionReport();
  assert.equal(view.state.commissionReport, null);
  assert.equal(view.state.commissionReportQuery, "");
});

test("a late owner data response cannot repopulate commission data after the account changes", async () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8").replace(/\nbootstrap\(\);\s*$/, "");
  const sandbox = { document: { querySelector: () => ({}), addEventListener() {} }, window: { addEventListener() {} },
    location: { hash: "#/library" }, URLSearchParams, module: { exports: {} } };
  vm.runInNewContext(`${source}; module.exports = { state, loadAdminData, setApi(fn) { api = fn; } };`, sandbox);
  const view = sandbox.module.exports;
  view.state.user = { id: "owner", role: "admin" };
  let resolve;
  view.setApi(() => new Promise((done) => { resolve = done; }));
  const loading = view.loadAdminData(true);
  view.state.user = { id: "customer", role: "customer" };
  view.state.adminData = null;
  resolve({ commissions: { private: true } });
  await loading;
  assert.equal(view.state.adminData, null);
  assert.equal(view.state.adminLoading, false);
});
