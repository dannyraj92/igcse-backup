const test = require("node:test");
const assert = require("node:assert/strict");
const { createOutboxWorker } = require("../email-service");
const {
  beginAccountClosure, finishAccountClosure, purgeCustomer,
} = require("../account-lifecycle");

// Exercise the worker's real reads and writes with disposable values only.
// SMTP is injected; these tests never connect to an email provider.
const now = Date.parse("2026-12-10T08:00:00.000Z");
const signupKinds = ["email-verification", "google-welcome"];
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function fixture(kind, { extraJobs = [], configured = true, send } = {}) {
  const user = {
    id: "customer_fixture", role: "customer", email: "parent@example.test",
    ...(kind === "google-welcome"
      ? { googleSubject: "fixture-google-id", emailVerifiedAt: new Date(now).toISOString() }
      : { emailVerification: { tokenHash: "fixture-token-hash" } }),
  };
  const signupJob = (id = "signup") => ({
    id, kind, userId: user.id, to: user.email, status: "pending", attempts: 0,
    createdAt: new Date(now).toISOString(), nextAttemptAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 86400000).toISOString(), tokenHash: "fixture-token-hash",
    subject: "Fixture signup email", text: "PRIVATE_SIGNUP_BODY",
    html: "<p>PRIVATE_SIGNUP_BODY</p>", inlineLogo: true,
  });
  let database = {
    users: [user], mailOutbox: [signupJob(), ...extraJobs], subscriptions: [],
    checkoutAttempts: [], chapterOrders: [], sessions: [], invoices: [],
  };
  const store = {
    read() { return structuredClone(database); },
    update(change) {
      const draft = structuredClone(database);
      const result = change(draft);
      database = draft;
      return structuredClone(result);
    },
  };
  const calls = [];
  const mailer = {
    configured,
    async send(message) {
      calls.push(structuredClone(message));
      return send ? send(message) : `accepted-${message.id}`;
    },
  };
  return {
    store, calls, signupJob,
    worker: createOutboxWorker(store, mailer, { now: () => now }),
    close(action) {
      store.update((data) => {
        beginAccountClosure(data, user.id, action, now);
        finishAccountClosure(data, user.id, now);
      });
    },
    purge() {
      store.update((data) => {
        beginAccountClosure(data, user.id, "delete", now);
        finishAccountClosure(data, user.id, now);
        purgeCustomer(data, user.id, { now });
      });
    },
  };
}

function assertPrivateBodyRemoved(job) {
  assert.equal(job.text, undefined);
  assert.equal(job.html, undefined);
  assert.equal(job.inlineLogo, undefined);
}

for (const kind of signupKinds) {
  for (const configured of [true, false]) {
    test(`${kind}: queued signup emails are retired for every inactive state, SMTP ${configured ? "enabled" : "disabled"}`, async () => {
      for (const accountStatus of ["deactivating", "deactivated", "deletion_pending_billing", "pending_deletion", "unrecognised-state"]) {
        const f = fixture(kind, { configured });
        f.store.update((data) => {
          data.users[0].accountStatus = accountStatus;
          // Retirement must not wait for a delayed retry to become due.
          data.mailOutbox[0].nextAttemptAt = new Date(now + 86400000).toISOString();
        });
        await assert.doesNotReject(f.worker.flush());
        await assert.doesNotReject(f.worker.flush(undefined, true));
        assert.equal(f.calls.length, 0, `${accountStatus} must not receive signup mail.`);
        const job = f.store.read().mailOutbox[0];
        assert.equal(job.status, "cancelled");
        assert.equal(job.attempts, 0);
        assertPrivateBodyRemoved(job);
      }
    });
  }

  for (const action of ["deactivate", "delete"]) {
    test(`${kind}: a queued job is rechecked when ${action} happens during an earlier email`, { timeout: 2000 }, async () => {
      const entered = deferred(), release = deferred();
      const firstJob = {
        id: "unrelated-first", kind: "admin", to: "admin@example.test",
        status: "pending", attempts: 0, nextAttemptAt: new Date(now).toISOString(),
      };
      const f = fixture(kind, {
        send: async (job) => {
          if (job.id === firstJob.id) { entered.resolve(); await release.promise; }
          return `accepted-${job.id}`;
        },
      });
      f.store.update((data) => { data.mailOutbox.unshift(firstJob); });
      const flushing = f.worker.flush();
      await entered.promise;
      f.close(action);
      release.resolve();
      await assert.doesNotReject(flushing);
      assert.deepEqual(f.calls.map((job) => job.id), ["unrelated-first"]);
      const job = f.store.read().mailOutbox.find((item) => item.id === "signup");
      assert.equal(job.status, "cancelled");
      assert.equal(job.attempts, 0);
      assertPrivateBodyRemoved(job);
    });
  }

  for (const outcome of ["resolve", "reject"]) {
    test(`${kind}: deactivation while SMTP will ${outcome} cannot send the remaining signup jobs or retry them`, { timeout: 2000 }, async () => {
      const entered = deferred(), release = deferred();
      const marker = "PRIVATE_PROVIDER_FAILURE";
      const f = fixture(kind, {
        send: async (job) => {
          if (job.id === "signup") { entered.resolve(); return release.promise; }
          return `accepted-${job.id}`;
        },
      });
      f.store.update((data) => { data.mailOutbox.push(f.signupJob("queued-signup")); });
      const flushing = f.worker.flush();
      await entered.promise;
      f.close("deactivate");
      if (outcome === "resolve") release.resolve("accepted-before-closure");
      else release.reject(new Error(marker));
      await assert.doesNotReject(flushing);
      // A transport operation already in progress cannot be recalled. No later
      // signup operation may start, including a forced retry after a failure.
      await assert.doesNotReject(f.worker.flush(undefined, true));
      assert.deepEqual(f.calls.map((job) => job.id), ["signup"]);
      const database = f.store.read();
      assert.equal(database.users[0].accountStatus, "deactivated");
      assert.equal(database.mailOutbox.length, 2);
      for (const job of database.mailOutbox) {
        assert.notEqual(job.status, "pending");
        assertPrivateBodyRemoved(job);
      }
      assert.equal(database.mailOutbox[0].attempts, 1);
      assert.equal(database.mailOutbox[1].attempts, 0);
      assert.ok(!JSON.stringify(database).includes(marker));
    });

    test(`${kind}: permanent purge while SMTP will ${outcome} cannot crash or recreate removed mail and accounts`, { timeout: 2000 }, async () => {
      const entered = deferred(), release = deferred();
      const f = fixture(kind, {
        send: async (job) => {
          if (job.id === "signup") { entered.resolve(); return release.promise; }
          return `accepted-${job.id}`;
        },
      });
      const unrelated = {
        id: "unrelated-after", kind: "admin", to: "admin@example.test",
        status: "pending", attempts: 0, nextAttemptAt: new Date(now).toISOString(),
      };
      f.store.update((data) => {
        data.mailOutbox.push(f.signupJob("queued-signup"), unrelated);
      });
      const flushing = f.worker.flush();
      await entered.promise;
      f.purge();
      if (outcome === "resolve") release.resolve("accepted-before-purge");
      else release.reject(new Error("PRIVATE_PROVIDER_FAILURE"));
      await assert.doesNotReject(flushing);
      await assert.doesNotReject(f.worker.flush(undefined, true));
      const database = f.store.read();
      assert.equal(database.users.length, 0);
      assert.deepEqual(database.mailOutbox.map((job) => job.id), ["unrelated-after"]);
      assert.equal(database.mailOutbox[0].status, "sent", "The worker continues processing unrelated jobs.");
      assert.deepEqual(f.calls.map((job) => job.id), ["signup", "unrelated-after"]);
      assert.equal(database.deletedCustomers.length, 1);
      assert.ok(!JSON.stringify(database).includes("PRIVATE_SIGNUP_BODY"));
      assert.ok(!JSON.stringify(database).includes("PRIVATE_PROVIDER_FAILURE"));
    });
  }
}
