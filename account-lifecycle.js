// Customer account state is independent of subscription and purchase history.
// These helpers mutate only the database supplied by the caller; the server
// commits it, cancels provider billing, revokes sessions and removes photo files.
const DELETION_DELAY_MS = 60 * 24 * 60 * 60 * 1000;
const STATES = new Set([
  "active", "deactivating", "deactivated", "deletion_pending_billing", "pending_deletion",
]);
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

function accountStatus(user) {
  if (user?.role !== "customer" || !user.accountStatus) return "active";
  // An unrecognised saved state must never grant access.
  return STATES.has(user.accountStatus) ? user.accountStatus : "deactivating";
}

function customer(database, userId) {
  const user = database.users?.find((item) => item.id === userId && item.role === "customer");
  if (!user) throw fail("Customer account not found.", 404);
  return user;
}

function timestamp(now) {
  if (!Number.isFinite(now) || !Number.isFinite(new Date(now).getTime())) {
    throw fail("A valid account change time is required.");
  }
  return new Date(now).toISOString();
}

function beginAccountClosure(database, userId, action, now = Date.now()) {
  if (!["deactivate", "delete"].includes(action)) throw fail("Choose deactivation or deletion.");
  const user = customer(database, userId);
  const state = accountStatus(user), changedAt = timestamp(now);
  if (["deletion_pending_billing", "pending_deletion"].includes(state)) {
    if (action === "delete") return user;
    throw fail("This account is already scheduled for deletion.", 409);
  }
  if (action === "deactivate" && state === "deactivated" && !user.billingCancellationPending) return user;

  if (action === "delete") {
    const deleteAfter = timestamp(now + DELETION_DELAY_MS);
    user.deletionRequestedAt = changedAt;
    user.deleteAfter = deleteAfter;
    user.accountStatus = "deletion_pending_billing";
  } else {
    if (state === "active" || !user.deactivatedAt) user.deactivatedAt = changedAt;
    user.accountStatus = "deactivating";
  }
  user.billingCancellationPending = true;
  user.accountStatusUpdatedAt = changedAt;
  return user;
}

function finishAccountClosure(database, userId, now = Date.now()) {
  const user = customer(database, userId);
  const state = accountStatus(user), changedAt = timestamp(now);
  if (!["deactivating", "deactivated", "deletion_pending_billing", "pending_deletion"].includes(state)) {
    throw fail("This account has no pending closure.", 409);
  }
  for (const subscription of database.subscriptions || []) {
    if (subscription.userId !== userId) continue;
    const currentEnd = Date.parse(subscription.currentPeriodEnd);
    Object.assign(subscription, {
      status: "cancelled",
      cancelAtPeriodEnd: false,
      currentPeriodEnd: new Date(Number.isFinite(currentEnd) ? Math.min(currentEnd, now) : now).toISOString(),
      accountClosureCancelledAt: subscription.accountClosureCancelledAt || changedAt,
    });
  }
  for (const attempt of database.checkoutAttempts || []) {
    if (attempt.userId === userId && ["creating", "open", "complete"].includes(attempt.status)) {
      attempt.status = "expired";
      attempt.accountClosureAt ||= changedAt;
    }
  }
  for (const order of database.chapterOrders || []) {
    if (order.userId === userId && ["creating", "open"].includes(order.status)) {
      order.status = "expired";
      order.accountClosureAt ||= changedAt;
    }
  }
  user.accountStatus = ["deletion_pending_billing", "pending_deletion"].includes(state)
    ? "pending_deletion" : "deactivated";
  if (user.accountStatus === "deactivated") user.deactivatedAt ||= changedAt;
  user.billingCancellationPending = false;
  user.accountStatusUpdatedAt = changedAt;
  delete user.billingCancellationError;
  return user;
}

function reactivateAccount(database, userId, now = Date.now()) {
  const user = customer(database, userId);
  if (accountStatus(user) !== "deactivated" || user.billingCancellationPending) {
    throw fail("This account cannot be reactivated right now.", 409);
  }
  const changedAt = timestamp(now);
  user.accountStatus = "active";
  user.reactivatedAt = changedAt;
  user.accountStatusUpdatedAt = changedAt;
  // All old subscriptions stay cancelled. Reactivation never restarts billing.
  return user;
}

function dueCustomerDeletions(database, now = Date.now()) {
  timestamp(now);
  return (database.users || []).filter((user) =>
    user.role === "customer" && accountStatus(user) === "pending_deletion" &&
    user.billingCancellationPending !== true && Number.isFinite(Date.parse(user.deleteAfter)) &&
    Date.parse(user.deleteAfter) <= now).map((user) => user.id);
}

function billingReferences(database, user) {
  const ownedSubscriptions = (database.subscriptions || []).filter((item) => item.userId === user.id);
  const ownedOrders = (database.chapterOrders || []).filter((item) => item.userId === user.id);
  const ownedAttempts = (database.checkoutAttempts || []).filter((item) => item.userId === user.id);
  const unique = (values, prefix) => [...new Set(values.filter((value) =>
    typeof value === "string" && new RegExp(`^${prefix}_[A-Za-z0-9_]+$`).test(value)))];
  return {
    stripeCustomerIds: unique([
      user.stripeCustomerId,
      ...ownedSubscriptions.map((item) => item.stripeCustomerId),
      ...ownedOrders.flatMap((item) => [item.stripeCustomerId, item.customer?.stripeCustomerId]),
      ...ownedAttempts.map((item) => item.customer?.stripeCustomerId),
    ], "cus"),
    stripeSubscriptionIds: unique([
      ...ownedSubscriptions.map((item) => item.stripeSubscriptionId),
      ...ownedAttempts.map((item) => item.stripeSubscriptionId),
    ], "sub"),
  };
}

function purgeCustomer(database, userId, { now = Date.now() } = {}) {
  const user = customer(database, userId);
  if (accountStatus(user) !== "pending_deletion" || user.billingCancellationPending === true) {
    throw fail("Billing cancellation must finish before permanently deleting this account.", 409);
  }
  const deletedAt = timestamp(now);
  const references = billingReferences(database, user);
  const profilePhoto = user.profilePhoto ? { ...user.profilePhoto } : null;
  database.deletedCustomers ||= [];
  if (!database.deletedCustomers.some((item) => item.userId === userId)) {
    // No email, name, Google identity, credentials or verification tokens here.
    database.deletedCustomers.push({ userId, ...references, deletedAt });
  }
  database.users = database.users.filter((item) => item.id !== userId);
  if (Array.isArray(database.mailOutbox)) {
    database.mailOutbox = database.mailOutbox.filter((item) => item.userId !== userId);
  }
  if (Array.isArray(database.signupEmailTests)) {
    database.signupEmailTests = database.signupEmailTests.filter((item) =>
      item.userId !== userId && item.adminId !== userId);
  }
  if (Array.isArray(database.sessions)) {
    database.sessions = database.sessions.filter((item) => item.userId !== userId);
  }
  // Preserve transaction IDs and amounts for accounting and webhook matching.
  // A fresh signup gets a new user ID and cannot inherit these purchases.
  for (const collection of [database.chapterOrders, database.checkoutAttempts]) {
    for (const record of collection || []) {
      if (record.userId !== userId || !record.customer) continue;
      record.customer = {
        id: userId,
        ...(record.customer.stripeCustomerId ? { stripeCustomerId: record.customer.stripeCustomerId } : {}),
      };
    }
  }
  return { userId, profilePhoto, ...references, deletedAt };
}

module.exports = {
  DELETION_DELAY_MS, accountStatus, beginAccountClosure, finishAccountClosure,
  reactivateAccount, dueCustomerDeletions, purgeCustomer,
};
