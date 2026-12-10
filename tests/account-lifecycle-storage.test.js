const test = require("node:test");
const assert = require("node:assert/strict");
const {
  DELETION_DELAY_MS, accountStatus, beginAccountClosure, finishAccountClosure,
  reactivateAccount, dueCustomerDeletions, purgeCustomer,
} = require("../account-lifecycle");

const now = Date.parse("2026-12-10T04:00:00.000Z");
function fixture() {
  return {
    users: [
      {
        id: "customer_a", role: "customer", name: "Parent A", email: "a@example.test",
        salt: "private-salt", hash: "private-hash", googleSubject: "private-google-id",
        googleEmail: "a@example.test", stripeCustomerId: "cus_parentA",
        address: "Private address", dateOfBirth: "1980-01-01", mobileNumber: "+60123456789",
        emailVerification: { tokenHash: "private-token", expiresAt: "2026-12-11T00:00:00Z" },
        profilePhoto: { storedFile: "12345678-1234-1234-1234-123456789012.png", type: "image/png" },
      },
      { id: "customer_b", role: "customer", name: "Parent B", email: "b@example.test" },
      { id: "admin", role: "admin", email: "admin@example.test" },
      { id: "tutor", role: "tutor", email: "tutor@example.test" },
    ],
    subscriptions: [
      {
        id: "local_a", userId: "customer_a", provider: "stripe", stripeSubscriptionId: "sub_parentA",
        status: "active", currentPeriodEnd: "2027-12-01T00:00:00.000Z", cancelAtPeriodEnd: true,
      },
      {
        id: "old_a", userId: "customer_a", provider: "admin", status: "cancelled",
        currentPeriodEnd: "2026-01-01T00:00:00.000Z",
      },
      { id: "local_b", userId: "customer_b", status: "active", currentPeriodEnd: "2027-01-01T00:00:00Z" },
    ],
    checkoutAttempts: [
      {
        id: "checkout_a", userId: "customer_a", status: "open", stripeSubscriptionId: "sub_otherA",
        customer: { id: "customer_a", email: "a@example.test", stripeCustomerId: "cus_olderA" },
      },
      { id: "checkout_b", userId: "customer_b", status: "open", customer: { email: "b@example.test" } },
    ],
    chapterOrders: [
      {
        id: "order_a", userId: "customer_a", status: "paid", total: 1000, items: [{ id: 1 }],
        customer: { id: "customer_a", email: "a@example.test", stripeCustomerId: "cus_parentA" },
      },
      { id: "order_open", userId: "customer_a", status: "open", total: 2000, items: [{ id: 2 }] },
      { id: "order_processing", userId: "customer_a", status: "processing", total: 3000, items: [{ id: 3 }] },
    ],
    invoices: [
      { id: "in_a", userId: "customer_a", customerName: "Parent A", customerEmail: "a@example.test", amountPaid: 1000 },
    ],
    commissionSales: [{ id: "commission_1", salesAmount: 1000, credits: [{ commission: 100 }] }],
    webhookEvents: [{ id: "evt_paid", type: "invoice.paid" }],
    mailOutbox: [
      { id: "mail_a", userId: "customer_a", to: "a@example.test", text: "private verification token" },
      { id: "mail_b", userId: "customer_b", to: "b@example.test", text: "other message" },
    ],
    sessions: [{ userId: "customer_a", token: "private-session" }, { userId: "customer_b", token: "other-session" }],
    enquiries: [{ id: "enquiry_1", email: "a@example.test", notes: "Separate contact submission" }],
  };
}

test("legacy customers are active and unrecognised saved states fail closed", () => {
  assert.equal(accountStatus({ role: "customer" }), "active");
  assert.equal(accountStatus({ role: "customer", accountStatus: "unknown" }), "deactivating");
  assert.equal(accountStatus({ role: "admin", accountStatus: "deactivated" }), "active");
});

test("deactivation starts by blocking the account while provider cancellation is pending", () => {
  const database = fixture(), original = structuredClone(database);
  const user = beginAccountClosure(database, "customer_a", "deactivate", now);
  assert.equal(accountStatus(user), "deactivating");
  assert.equal(user.billingCancellationPending, true);
  assert.equal(user.deactivatedAt, new Date(now).toISOString());
  assert.deepEqual(database.subscriptions, original.subscriptions, "Provider cancellation has not completed yet.");
  assert.deepEqual(database.users[1], original.users[1]);
  assert.throws(() => reactivateAccount(database, "customer_a", now), { statusCode: 409 });
  assert.throws(() => purgeCustomer(database, "customer_a", { now }), { statusCode: 409 });
});

test("finished cancellation ends every old subscription without altering other customers or paid orders", () => {
  const database = fixture(), other = structuredClone(database.subscriptions[2]);
  beginAccountClosure(database, "customer_a", "deactivate", now);
  const user = finishAccountClosure(database, "customer_a", now + 1000);
  assert.equal(user.accountStatus, "deactivated");
  assert.equal(user.billingCancellationPending, false);
  for (const subscription of database.subscriptions.filter((item) => item.userId === "customer_a")) {
    assert.equal(subscription.status, "cancelled");
    assert.equal(subscription.cancelAtPeriodEnd, false);
    assert.ok(Date.parse(subscription.currentPeriodEnd) <= now + 1000);
    assert.equal(subscription.accountClosureCancelledAt, new Date(now + 1000).toISOString());
  }
  assert.equal(database.subscriptions[1].currentPeriodEnd, "2026-01-01T00:00:00.000Z");
  assert.deepEqual(database.subscriptions[2], other);
  assert.equal(database.checkoutAttempts[0].status, "expired");
  assert.equal(database.checkoutAttempts[1].status, "open");
  assert.equal(database.chapterOrders[0].status, "paid");
  assert.equal(database.chapterOrders[1].status, "expired");
  assert.equal(database.chapterOrders[2].status, "processing");
  const deactivatedAt = user.deactivatedAt;
  assert.equal(beginAccountClosure(database, "customer_a", "deactivate", now + 2000).deactivatedAt, deactivatedAt);
});

test("reactivation restores the account only and never restarts a subscription", () => {
  const database = fixture();
  beginAccountClosure(database, "customer_a", "deactivate", now);
  finishAccountClosure(database, "customer_a", now);
  const cancelledSubscriptions = structuredClone(database.subscriptions);
  const user = reactivateAccount(database, "customer_a", now + 1000);
  assert.equal(user.accountStatus, "active");
  assert.equal(user.reactivatedAt, new Date(now + 1000).toISOString());
  assert.deepEqual(database.subscriptions, cancelledSubscriptions);
  assert.throws(() => reactivateAccount(database, "customer_a", now + 2000), { statusCode: 409 });
  beginAccountClosure(database, "customer_a", "deactivate", now + 3000);
  assert.equal(user.deactivatedAt, new Date(now + 3000).toISOString(), "A later deactivation has a fresh date.");
});

test("deletion keeps the original exact 60-day deadline across cancellation retries", () => {
  const database = fixture();
  const user = beginAccountClosure(database, "customer_a", "delete", now);
  assert.equal(user.accountStatus, "deletion_pending_billing");
  assert.equal(Date.parse(user.deleteAfter) - Date.parse(user.deletionRequestedAt), DELETION_DELAY_MS);
  const deadline = user.deleteAfter;
  beginAccountClosure(database, "customer_a", "delete", now + 86400000);
  assert.equal(user.deleteAfter, deadline);
  assert.deepEqual(dueCustomerDeletions(database, now + DELETION_DELAY_MS), []);
  finishAccountClosure(database, "customer_a", now + 86400000);
  assert.equal(user.accountStatus, "pending_deletion");
  assert.equal(user.deleteAfter, deadline);
  beginAccountClosure(database, "customer_a", "delete", now + 2 * 86400000);
  assert.equal(user.deleteAfter, deadline);
  assert.throws(() => beginAccountClosure(database, "customer_a", "deactivate", now), { statusCode: 409 });
  assert.throws(() => reactivateAccount(database, "customer_a", now), { statusCode: 409 });
  assert.deepEqual(dueCustomerDeletions(database, now + DELETION_DELAY_MS - 1), []);
  assert.deepEqual(dueCustomerDeletions(database, now + DELETION_DELAY_MS), ["customer_a"]);
});

test("a later deletion request from a deactivated account starts its own deletion deadline", () => {
  const database = fixture();
  beginAccountClosure(database, "customer_a", "deactivate", now);
  finishAccountClosure(database, "customer_a", now);
  const later = now + 10 * 86400000;
  beginAccountClosure(database, "customer_a", "delete", later);
  const user = database.users[0];
  assert.equal(user.deletionRequestedAt, new Date(later).toISOString());
  assert.equal(user.deleteAfter, new Date(later + DELETION_DELAY_MS).toISOString());
});

test("automatic deletion excludes active, merely deactivated, malformed and billing-pending records", () => {
  const database = fixture();
  const before = new Date(now - 1).toISOString();
  database.users = [
    { id: "active", role: "customer", deleteAfter: before },
    { id: "deactivated", role: "customer", accountStatus: "deactivated", deleteAfter: before },
    { id: "malformed", role: "customer", accountStatus: "pending_deletion", deleteAfter: "invalid" },
    { id: "pending_billing", role: "customer", accountStatus: "pending_deletion", deleteAfter: before, billingCancellationPending: true },
    { id: "admin", role: "admin", accountStatus: "pending_deletion", deleteAfter: before },
  ];
  assert.deepEqual(dueCustomerDeletions(database, now), []);
});

test("manual permanent deletion removes credentials, profile and owned mail while retaining financial accounting", () => {
  const database = fixture();
  beginAccountClosure(database, "customer_a", "delete", now);
  finishAccountClosure(database, "customer_a", now);
  const financial = structuredClone({
    invoices: database.invoices, subscriptions: database.subscriptions,
    commissionSales: database.commissionSales, webhookEvents: database.webhookEvents,
  });
  const photo = structuredClone(database.users[0].profilePhoto);
  const result = purgeCustomer(database, "customer_a", { now: now + 1000 });
  assert.equal(database.users.some((user) => user.id === "customer_a"), false);
  assert.equal(database.users.length, 3);
  assert.deepEqual(result.profilePhoto, photo);
  assert.deepEqual(result.stripeCustomerIds, ["cus_parentA", "cus_olderA"]);
  assert.deepEqual(result.stripeSubscriptionIds, ["sub_parentA", "sub_otherA"]);
  assert.deepEqual(database.deletedCustomers, [{
    userId: "customer_a", stripeCustomerIds: ["cus_parentA", "cus_olderA"],
    stripeSubscriptionIds: ["sub_parentA", "sub_otherA"], deletedAt: new Date(now + 1000).toISOString(),
  }]);
  assert.doesNotMatch(JSON.stringify(database.deletedCustomers), /Parent A|a@example|private|google|hash|salt/);
  assert.deepEqual({
    invoices: database.invoices, subscriptions: database.subscriptions,
    commissionSales: database.commissionSales, webhookEvents: database.webhookEvents,
  }, financial);
  assert.deepEqual(database.mailOutbox.map((item) => item.id), ["mail_b"]);
  assert.deepEqual(database.sessions.map((item) => item.userId), ["customer_b"]);
  assert.equal(database.chapterOrders[0].customer.email, undefined);
  assert.equal(database.checkoutAttempts[0].customer.email, undefined);
  assert.equal(database.checkoutAttempts[1].customer.email, "b@example.test");
  assert.equal(database.enquiries[0].notes, "Separate contact submission");
  assert.throws(() => purgeCustomer(database, "customer_a", { now }), { statusCode: 404 });
});

test("new signup identity cannot inherit historical purchases after permanent removal", () => {
  const database = fixture();
  beginAccountClosure(database, "customer_a", "delete", now);
  finishAccountClosure(database, "customer_a", now);
  purgeCustomer(database, "customer_a", { now });
  database.users.push({ id: "fresh_signup_id", role: "customer", email: "a@example.test" });
  assert.equal(database.chapterOrders.filter((order) => order.userId === "fresh_signup_id").length, 0);
  assert.equal(database.invoices.filter((invoice) => invoice.userId === "fresh_signup_id").length, 0);
  assert.equal(database.subscriptions.filter((subscription) => subscription.userId === "fresh_signup_id").length, 0);
});

test("lifecycle operations reject noncustomers, unknown actions and invalid timestamps", () => {
  const database = fixture();
  for (const id of ["admin", "tutor", "missing"]) {
    assert.throws(() => beginAccountClosure(database, id, "delete", now), { statusCode: 404 });
    assert.throws(() => finishAccountClosure(database, id, now), { statusCode: 404 });
    assert.throws(() => reactivateAccount(database, id, now), { statusCode: 404 });
    assert.throws(() => purgeCustomer(database, id, { now }), { statusCode: 404 });
  }
  assert.throws(() => beginAccountClosure(database, "customer_a", "erase", now), { statusCode: 400 });
  assert.throws(() => beginAccountClosure(database, "customer_a", "delete", NaN), { statusCode: 400 });
  assert.throws(() => finishAccountClosure(database, "customer_a", now), { statusCode: 409 });
  assert.throws(() => purgeCustomer(database, "customer_a", { now }), { statusCode: 409 });
});
