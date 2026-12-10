require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { createAppServer, createStore } = require("../server");

// Pause the body after authentication has started. This exercises session
// revocation across await readJson(), without sleeps or a live provider.
async function fixture(context, { unverified = false } = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "igcse-account-slow-"));
  const dbPath = path.join(directory, "accounts.json");
  const storagePath = path.join(directory, "materials");
  const store = createStore(dbPath, storagePath);
  const requests = new Set();
  store.update((database) => {
    database.subscriptionsEnabled = true;
    database.subscriptions.push({
      id: "slow_subscription", userId: "usr_parent", provider: "admin",
      planId: "ks3", billing: "monthly", status: "active",
      currentPeriodEnd: "2027-12-10T00:00:00.000Z", cancelAtPeriodEnd: false,
    });
    database.invoices.push({
      id: "in_slowFixture", userId: "usr_parent", number: "PRIVATE-SLOW-INVOICE",
      planName: "Private invoice fixture", status: "paid", currency: "myr", amountPaid: 10000,
      paidAt: "2026-12-10T00:00:00.000Z",
    });
    if (unverified) {
      const parent = database.users.find((user) => user.id === "usr_parent");
      parent.emailVerificationRequired = true;
      parent.emailVerification = {
        tokenHash: "a".repeat(64), expiresAt: new Date(Date.now() + 86400000).toISOString(),
        lastRequestedAt: new Date(Date.now() - 120000).toISOString(),
        windowStartedAt: new Date(Date.now() - 3600001).toISOString(), requests: 1,
      };
      database.mailOutbox.push({
        id: "slow_verification", kind: "email-verification", userId: parent.id,
        tokenHash: parent.emailVerification.tokenHash, expiresAt: parent.emailVerification.expiresAt,
        to: parent.email, text: "Old private verification link", status: "pending", attempts: 0,
      });
    }
  });
  const server = createAppServer({
    dbPath, storagePath, accountWorker: false, emailWorker: false, stripeEnv: {}, googleEnv: {},
    verificationEnv: { MAIL_FROM: "hello@example.test", PUBLIC_BASE_URL: "https://library.example.test" },
    mailer: { configured: true, async send() { assert.fail("Slow-request fixtures must not send email."); } },
  });
  context.after(async () => {
    for (const request of requests) request.destroy();
    server.closeAllConnections();
    if (server.listening) await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (route, body, session = "") => fetch(base + route, {
    method: "POST", headers: { "Content-Type": "application/json", ...(session ? { Cookie: session } : {}) },
    body: JSON.stringify(body),
  });
  const login = await request("/api/auth/login", {
    email: process.env.STAGING_CUSTOMER_EMAIL, password: process.env.STAGING_CUSTOMER_PASSWORD,
  });
  assert.equal(login.status, 200);
  const session = login.headers.getSetCookie().find((value) => value.startsWith("igcse_session=")).split(";")[0];
  async function pause(route, body) {
    const serialized = JSON.stringify(body);
    const split = Math.max(1, Math.floor(serialized.length / 2));
    let resolveStarted, rejectStarted;
    const started = new Promise((resolve, reject) => { resolveStarted = resolve; rejectStarted = reject; });
    const observe = (incoming) => {
      if (incoming.url !== route) return;
      server.off("request", observe);
      // The app's request listener was registered first and has reached its
      // body-read await before this listener runs.
      resolveStarted();
    };
    server.on("request", observe);
    let outgoing;
    const response = new Promise((resolve, reject) => {
      outgoing = http.request(base + route, {
        method: "POST", headers: {
          "Content-Type": "application/json", "Content-Length": Buffer.byteLength(serialized), Cookie: session,
        },
      }, (incoming) => {
        let text = "";
        incoming.setEncoding("utf8");
        incoming.on("data", (chunk) => { text += chunk; });
        incoming.on("end", () => resolve({ status: incoming.statusCode, text }));
        incoming.on("error", reject);
      });
      requests.add(outgoing);
      outgoing.on("close", () => { requests.delete(outgoing); server.off("request", observe); });
      outgoing.on("error", (error) => { reject(error); rejectStarted(error); });
      outgoing.flushHeaders();
      outgoing.write(serialized.slice(0, split));
    });
    response.catch(() => {}); // Teardown may abort a paused request after a failed assertion.
    await started;
    return {
      async finish() {
        outgoing.end(serialized.slice(split));
        return response;
      },
    };
  }
  async function deactivate() {
    const result = await request("/api/account/deactivate", { confirmation: "DEACTIVATE" }, session);
    assert.equal(result.status, 200);
    assert.equal(store.read().users.find((user) => user.id === "usr_parent").accountStatus, "deactivated");
  }
  return { store, pause, deactivate };
}

function assertRevoked(response) {
  assert.ok([401, 403].includes(response.status), `Expected revoked access, received ${response.status}: ${response.text}`);
  assert.ok(!response.text.includes("PRIVATE-SLOW-INVOICE"));
  assert.ok(!response.text.includes("Private invoice fixture"));
}

test("a staging activation body completed after deactivation cannot create a new active subscription", async (context) => {
  const f = await fixture(context);
  const paused = await f.pause("/api/staging/activate-subscription", { planId: "ks3", billing: "monthly" });
  await f.deactivate();
  const afterClosure = structuredClone(f.store.read().subscriptions);
  assertRevoked(await paused.finish());
  assert.deepEqual(f.store.read().subscriptions, afterClosure);
  assert.equal(f.store.read().subscriptions.length, 1);
  assert.equal(f.store.read().subscriptions[0].status, "cancelled");
});

test("an invoice refresh body completed after deactivation cannot disclose private invoices through its fast path", async (context) => {
  const f = await fixture(context);
  const paused = await f.pause("/api/account/invoices/sync", {});
  await f.deactivate();
  const invoices = structuredClone(f.store.read().invoices);
  assertRevoked(await paused.finish());
  assert.deepEqual(f.store.read().invoices, invoices);
});

test("a verification resend body completed after deactivation cannot mint another token or queue an email", async (context) => {
  const f = await fixture(context, { unverified: true });
  const paused = await f.pause("/api/auth/resend-verification", {});
  await f.deactivate();
  const afterClosure = f.store.read();
  assert.equal(afterClosure.users.find((user) => user.id === "usr_parent").emailVerification.tokenHash, undefined);
  assertRevoked(await paused.finish());
  const afterLateRequest = f.store.read();
  assert.deepEqual(afterLateRequest.mailOutbox, afterClosure.mailOutbox);
  assert.deepEqual(afterLateRequest.users, afterClosure.users);
  assert.equal(afterLateRequest.mailOutbox.length, 1);
  assert.equal(afterLateRequest.mailOutbox[0].status, "cancelled");
});
