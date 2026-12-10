require("./helpers/test-env");
const test = require("node:test");
const assert = require("node:assert/strict");
const { createStripePayments, applySubscription } = require("../stripe-payments");

// Fake API data only. These tests never contact Stripe or read the private .env.
const env = {
  NODE_ENV: "test", STRIPE_SECRET_KEY: "sk_test_fixture123",
  STRIPE_PUBLISHABLE_KEY: "pk_test_fixture123", STRIPE_WEBHOOK_SECRET: "whsec_fixture123",
};
const user = { id: "usr_parent", role: "customer", stripeCustomerId: "cus_parent" };
const subscription = (id, status = "active", overrides = {}) => ({
  id, customer: "cus_parent", status, metadata: { userId: user.id }, ...overrides,
});
const local = (id, overrides = {}) => ({
  userId: user.id, provider: "stripe", stripeSubscriptionId: id, ...overrides,
});
function fixture(records, options = {}) {
  const stored = new Map(records.map((record) => [record.id, structuredClone(record)]));
  const calls = { retrieve: [], list: [], cancel: [] };
  const sdk = {
    subscriptions: {
      async retrieve(id) {
        calls.retrieve.push(id);
        if (options.retrieveError) throw new Error(options.retrieveError);
        return structuredClone(stored.get(id));
      },
      list(details) {
        calls.list.push(details);
        return {
          async *[Symbol.asyncIterator]() {
            if (options.listError) throw new Error(options.listError);
            // Separate yields represent records returned across provider pages.
            for (const record of options.listed || [...stored.values()]) {
              if (record.customer === details.customer || options.ignoreCustomerFilter) {
                yield structuredClone(record);
              }
            }
          },
        };
      },
      async cancel(id, details) {
        calls.cancel.push({ id, details });
        if (options.cancelError) throw new Error(options.cancelError);
        const current = stored.get(id);
        const result = { ...current, status: "canceled", ...(options.cancelResult || {}) };
        stored.set(id, result);
        return structuredClone(result);
      },
    },
  };
  return { calls, stored, payments: createStripePayments(env, sdk) };
}

test("account cancellation stops every ongoing Stripe subscription, including records absent locally", async () => {
  const statuses = ["active", "trialing", "past_due", "unpaid", "incomplete", "paused"];
  const ongoing = statuses.map((status, i) => subscription(`sub_ongoing${i}`, status));
  const terminal = [subscription("sub_done", "canceled"), subscription("sub_expired", "incomplete_expired")];
  const f = fixture([...ongoing, ...terminal]);
  const account = structuredClone(user);
  const known = [local("sub_ongoing0")];
  const before = structuredClone({ account, known });
  const result = await f.payments.cancelCustomerSubscriptions(account, known);
  assert.deepEqual(result.cancelledSubscriptionIds.sort(), ongoing.map((record) => record.id).sort());
  assert.deepEqual(result.terminalSubscriptionIds.sort(), ["sub_done", "sub_expired"]);
  assert.deepEqual(f.calls.retrieve, ["sub_ongoing0"]);
  assert.deepEqual(f.calls.list, [{ customer: "cus_parent", status: "all", limit: 100 }]);
  assert.equal(f.calls.cancel.length, statuses.length);
  for (const call of f.calls.cancel) assert.deepEqual(call.details, { invoice_now: false, prorate: false });
  assert.deepEqual({ account, known }, before, "Only the caller may update its private account records.");
});

test("repeating cancellation checks provider state without cancelling terminal subscriptions again", async () => {
  const f = fixture([subscription("sub_active"), subscription("sub_done", "canceled")]);
  await f.payments.cancelCustomerSubscriptions(user, [local("sub_active")]);
  const second = await f.payments.cancelCustomerSubscriptions(user, [local("sub_active")]);
  assert.deepEqual(second.cancelledSubscriptionIds, []);
  assert.deepEqual(second.terminalSubscriptionIds.sort(), ["sub_active", "sub_done"]);
  assert.equal(f.calls.cancel.length, 1);
});

test("a known subscription can recover a missing customer binding only with matching provider ownership", async () => {
  const f = fixture([subscription("sub_known"), subscription("sub_remote")]);
  const result = await f.payments.cancelCustomerSubscriptions({ id: user.id, role: "customer" }, [local("sub_known")]);
  assert.deepEqual(result.cancelledSubscriptionIds.sort(), ["sub_known", "sub_remote"]);
  assert.deepEqual(f.calls.list, [{ customer: "cus_parent", status: "all", limit: 100 }]);
});

test("historical customer bindings are inspected when a known subscription proves the same account", async () => {
  const f = fixture([
    subscription("sub_current"),
    subscription("sub_old", "active", { customer: "cus_old" }),
    subscription("sub_oldremote", "active", { customer: "cus_old" }),
  ]);
  const result = await f.payments.cancelCustomerSubscriptions(user, [local("sub_old")]);
  assert.deepEqual(result.cancelledSubscriptionIds.sort(), ["sub_current", "sub_old", "sub_oldremote"]);
  assert.deepEqual(f.calls.list.map((call) => call.customer).sort(), ["cus_old", "cus_parent"]);
});

test("customers without Stripe bindings can deactivate even when payments are disabled", async () => {
  const payments = createStripePayments({}, {
    subscriptions: { list() { assert.fail("No provider call is needed for this account."); } },
  });
  assert.deepEqual(await payments.cancelCustomerSubscriptions({ id: user.id, role: "customer", stripeCustomerId: null }, [
    { userId: user.id, provider: "staging", status: "active" },
  ]), { cancelledSubscriptionIds: [], terminalSubscriptionIds: [] });
  for (const account of [user, { id: user.id, role: "customer" }]) {
    await assert.rejects(payments.cancelCustomerSubscriptions(account, [local("sub_active")]), {
      statusCode: 503, safePaymentError: true,
    });
  }
});

test("malformed or another customer's stored references fail before any provider call", async () => {
  const f = fixture([]);
  for (const [account, known] of [
    [{ ...user, role: "admin" }, []],
    [user, [local("sub_other", { userId: "usr_other" })]],
    [user, [local("../sub_invalid")]],
    [{ ...user, stripeCustomerId: "not-a-customer" }, []],
    [user, [local(undefined)]],
    [null, []],
    [user, {}],
  ]) {
    await assert.rejects(f.payments.cancelCustomerSubscriptions(account, known), { statusCode: 409 });
  }
  assert.deepEqual(f.calls, { retrieve: [], list: [], cancel: [] });
});

test("ownership mismatches in retrieved or listed records stop all cancellation", async () => {
  for (const mode of ["known-user", "known-customer", "listed-user", "listed-customer"]) {
    const foreign = subscription("sub_foreign", "active", {
      ...(mode.endsWith("user") ? { metadata: { userId: "usr_other" } } : { customer: "cus_other", metadata: {} }),
    });
    const known = mode.startsWith("known") ? [local("sub_foreign")] : [];
    const f = fixture([subscription("sub_ours"), foreign], {
      ignoreCustomerFilter: true,
    });
    await assert.rejects(f.payments.cancelCustomerSubscriptions(user, known), { statusCode: 409 });
    assert.equal(f.calls.cancel.length, 0, mode);
  }
});

test("subscriptions without metadata may be cancelled only under the account's verified customer binding", async () => {
  const record = subscription("sub_manual", "active", { metadata: {} });
  const f = fixture([record]);
  const result = await f.payments.cancelCustomerSubscriptions(user);
  assert.deepEqual(result.cancelledSubscriptionIds, ["sub_manual"]);
  const missingBinding = fixture([record]);
  await assert.rejects(missingBinding.payments.cancelCustomerSubscriptions(
    { id: user.id, role: "customer" }, [local("sub_manual")],
  ), { statusCode: 409 });
  assert.equal(missingBinding.calls.cancel.length, 0);
});

test("provider failures are safe errors and never falsely confirm cancellation", async () => {
  const marker = "PRIVATE_STRIPE_KEY_AND_CUSTOMER_PAYLOAD";
  for (const options of [{ retrieveError: marker }, { listError: marker }, { cancelError: marker }]) {
    const f = fixture([subscription("sub_active")], options);
    await assert.rejects(f.payments.cancelCustomerSubscriptions(user, [local("sub_active")]), (error) =>
      error.statusCode === 502 && error.safePaymentError === true &&
      !String(error.stack).includes(marker) && !JSON.stringify(error).includes(marker));
  }
});

test("an unconfirmed or wrong-account cancellation response is treated as failure", async () => {
  for (const result of [
    { status: "active" }, { id: "sub_wrong" }, { customer: "cus_other" },
    { metadata: { userId: "usr_other" } },
  ]) {
    const f = fixture([subscription("sub_active")], { cancelResult: result });
    await assert.rejects(f.payments.cancelCustomerSubscriptions(user), (error) =>
      [409, 502].includes(error.statusCode) && error.safePaymentError === true);
  }
});

function subscriptionDatabase(status = "active") {
  const closedAt = new Date(Date.now() - 60000).toISOString();
  return {
    users: [{ ...user, accountStatus: status, ...(status === "active" ? {} : { deactivatedAt: closedAt }) }],
    plans: [{ id: "complete" }],
    subscriptions: [{
      id: "local_old", userId: user.id, planId: "complete", billing: "monthly", provider: "stripe",
      stripeSubscriptionId: "sub_old", status: "active", currentPeriodEnd: new Date(Date.now() + 86400000).toISOString(),
      lastPaidInvoiceId: "in_previous",
    }],
  };
}
function paidSubscription(id = "sub_old") {
  const end = Math.floor(Date.now() / 1000) + 30 * 86400;
  return subscription(id, "active", {
    metadata: { userId: user.id, planId: "complete", billing: "monthly" },
    cancel_at_period_end: true,
    latest_invoice: { id: "in_late", status: "paid", lines: { data: [{ period: { end } }] } },
  });
}

test("late paid subscription events retain accounting references but cannot restore an inactive account's access", () => {
  for (const status of ["deactivating", "deactivated", "deletion_pending_billing", "pending_deletion", "invalid_state"]) {
    const database = subscriptionDatabase(status);
    const result = applySubscription(database, paidSubscription());
    assert.equal(result.record.status, "cancelled", status);
    assert.equal(result.record.cancelAtPeriodEnd, false);
    assert.equal(result.record.currentPeriodEnd, database.users[0].deactivatedAt);
    assert.equal(result.record.accountClosureCancelledAt, database.users[0].deactivatedAt);
    assert.equal(result.record.lastPaidInvoiceId, "in_late");
    assert.equal(result.newlyPaid, false);
  }
});

test("an old subscription stays cancelled after account reactivation even when a late event says active", () => {
  const database = subscriptionDatabase();
  const closedAt = new Date(Date.now() - 60000).toISOString();
  Object.assign(database.subscriptions[0], {
    status: "cancelled", currentPeriodEnd: closedAt, accountClosureCancelledAt: closedAt,
  });
  const result = applySubscription(database, paidSubscription());
  assert.equal(result.record.status, "cancelled");
  assert.equal(result.record.currentPeriodEnd, closedAt);
  assert.equal(result.record.accountClosureCancelledAt, closedAt);
  assert.equal(result.record.lastPaidInvoiceId, "in_late");
  assert.equal(result.newlyPaid, false);
});

test("a new subscription purchased after reactivation can grant access while the previous cancelled record stays closed", () => {
  const database = subscriptionDatabase();
  const closedAt = new Date(Date.now() - 60000).toISOString();
  Object.assign(database.subscriptions[0], {
    status: "cancelled", currentPeriodEnd: closedAt, accountClosureCancelledAt: closedAt,
  });
  const result = applySubscription(database, paidSubscription("sub_new"));
  assert.equal(result.record.status, "active");
  assert.equal(result.record.stripeSubscriptionId, "sub_new");
  assert.equal(result.record.accountClosureCancelledAt, undefined);
  assert.ok(Date.parse(result.record.currentPeriodEnd) > Date.now());
  assert.equal(result.newlyPaid, true);
  assert.equal(database.subscriptions[0].status, "cancelled");
  assert.equal(database.subscriptions[0].currentPeriodEnd, closedAt);
});

test("a previously unseen subscription for an inactive account is stored cancelled without granting access", () => {
  const database = subscriptionDatabase("pending_deletion");
  const result = applySubscription(database, paidSubscription("sub_new"));
  assert.equal(result.record.status, "cancelled");
  assert.equal(result.record.accountClosureCancelledAt, database.users[0].deactivatedAt);
  assert.equal(result.record.currentPeriodEnd, database.users[0].deactivatedAt);
  assert.equal(result.record.lastPaidInvoiceId, "in_late");
  assert.equal(result.newlyPaid, false);
});

test("a late first subscription webhook inherits the closed checkout marker after account reactivation", () => {
  const database = subscriptionDatabase();
  const closedAt = new Date(Date.now() - 60000).toISOString();
  database.subscriptions = [];
  database.checkoutAttempts = [{
    id: "checkout_old", userId: user.id, stripeSubscriptionId: "sub_old",
    status: "expired", accountClosureAt: closedAt,
  }];
  const old = applySubscription(database, paidSubscription("sub_old"));
  assert.equal(old.record.accountClosureCancelledAt, closedAt);
  assert.equal(old.record.currentPeriodEnd, closedAt);
  assert.equal(old.record.status, "cancelled");
  assert.equal(old.record.lastPaidInvoiceId, "in_late");
  assert.equal(old.newlyPaid, false);
  const fresh = applySubscription(database, paidSubscription("sub_fresh"));
  assert.equal(fresh.record.accountClosureCancelledAt, undefined);
  assert.equal(fresh.record.status, "active");
  assert.equal(fresh.newlyPaid, true);
});

const closedRecord = (id = "sub_old", overrides = {}) => local(id, {
  accountClosureCancelledAt: new Date(Date.now() - 60000).toISOString(), ...overrides,
});

test("a late old-subscription cancellation never stops the new subscription bought after reactivation", async () => {
  const f = fixture([subscription("sub_old"), subscription("sub_new")]);
  const result = await f.payments.cancelAccountClosedSubscription(user, closedRecord());
  assert.deepEqual(result, { cancelledSubscriptionIds: ["sub_old"], terminalSubscriptionIds: [] });
  assert.deepEqual(f.calls.retrieve, ["sub_old"]);
  assert.deepEqual(f.calls.list, []);
  assert.deepEqual(f.calls.cancel, [{ id: "sub_old", details: { invoice_now: false, prorate: false } }]);
  assert.equal(f.stored.get("sub_old").status, "canceled");
  assert.equal(f.stored.get("sub_new").status, "active");
  const retry = await f.payments.cancelAccountClosedSubscription(user, closedRecord());
  assert.deepEqual(retry, { cancelledSubscriptionIds: [], terminalSubscriptionIds: ["sub_old"] });
  assert.equal(f.calls.cancel.length, 1);
});

test("old subscriptions can prove ownership through metadata after the customer binding changes", async () => {
  const f = fixture([subscription("sub_old", "active", { customer: "cus_historical" })]);
  const result = await f.payments.cancelAccountClosedSubscription(user, closedRecord());
  assert.deepEqual(result.cancelledSubscriptionIds, ["sub_old"]);
  assert.deepEqual(f.calls.list, []);
});

test("single closed-subscription cancellation requires the server's matching closure marker and account", async () => {
  const f = fixture([subscription("sub_old")]);
  for (const record of [
    local("sub_old"), closedRecord("sub_old", { accountClosureCancelledAt: "invalid" }),
    closedRecord("sub_old", { userId: "usr_other" }), closedRecord("../sub_bad"), null,
  ]) {
    await assert.rejects(f.payments.cancelAccountClosedSubscription(user, record), { statusCode: 409 });
  }
  await assert.rejects(f.payments.cancelAccountClosedSubscription({ ...user, role: "admin" }, closedRecord()), {
    statusCode: 409,
  });
  assert.deepEqual(f.calls, { retrieve: [], list: [], cancel: [] });
});

test("single closed-subscription cancellation rejects foreign or unprovable provider ownership", async () => {
  for (const record of [
    subscription("sub_old", "active", { metadata: { userId: "usr_other" } }),
    subscription("sub_old", "active", { customer: "cus_foreign", metadata: {} }),
    subscription("sub_old", "active", { customer: null }),
  ]) {
    const f = fixture([record]);
    await assert.rejects(f.payments.cancelAccountClosedSubscription(user, closedRecord()), { statusCode: 409 });
    assert.equal(f.calls.cancel.length, 0);
    assert.deepEqual(f.calls.list, []);
  }
});

test("single closed-subscription cancellation is idempotent for terminal statuses and strict about provider results", async () => {
  for (const status of ["canceled", "incomplete_expired"]) {
    const f = fixture([subscription("sub_old", status)]);
    assert.deepEqual(await f.payments.cancelAccountClosedSubscription(user, closedRecord()), {
      cancelledSubscriptionIds: [], terminalSubscriptionIds: ["sub_old"],
    });
    assert.equal(f.calls.cancel.length, 0);
  }
  for (const cancelResult of [{ status: "active" }, { customer: "cus_other" }, { id: "sub_new" }]) {
    const f = fixture([subscription("sub_old")], { cancelResult });
    await assert.rejects(f.payments.cancelAccountClosedSubscription(user, closedRecord()), { statusCode: 502 });
  }
});

test("single closed-subscription cancellation reports disabled payments and transport failures safely", async () => {
  const disabled = createStripePayments({});
  await assert.rejects(disabled.cancelAccountClosedSubscription(user, closedRecord()), { statusCode: 503 });
  const marker = "PRIVATE_OLD_SUBSCRIPTION_TRANSPORT_FAILURE";
  for (const options of [{ retrieveError: marker }, { cancelError: marker }]) {
    const f = fixture([subscription("sub_old")], options);
    await assert.rejects(f.payments.cancelAccountClosedSubscription(user, closedRecord()), (error) =>
      error.safePaymentError === true && error.statusCode === 502 && !String(error.stack).includes(marker));
  }
});
