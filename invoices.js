// Keep paid invoice snapshots private and independent of Stripe's expiring links.
const objectId = (value) => typeof value === "string" ? value : value?.id;
const validId = (value, prefix) => typeof value === "string" &&
  new RegExp(`^${prefix}_[a-zA-Z0-9_]{1,250}$`).test(value);
const text = (value, limit = 1000) => typeof value === "string" ? value.slice(0, limit) : "";
const money = (value) => Number.isSafeInteger(value) ? value : null;
function date(value) {
  return Number.isSafeInteger(value) && value > 0 && value < 8640000000000
    ? new Date(value * 1000).toISOString() : null;
}
function invoiceSubscriptionId(invoice) {
  return objectId(invoice?.parent?.subscription_details?.subscription || invoice?.subscription);
}
function address(value) {
  if (!value || typeof value !== "object") return null;
  return Object.fromEntries(["line1", "line2", "city", "state", "postal_code", "country"]
    .map((key) => [key, text(value[key], 500)]));
}

function savePaidInvoice(database, invoice, subscription, fallbackPaidAt) {
  if (!invoice || invoice.status !== "paid" || !validId(invoice.id, "in") ||
      !validId(subscription?.id, "sub") ||
      !validId(objectId(invoice.customer), "cus") ||
      invoiceSubscriptionId(invoice) !== subscription.id ||
      objectId(invoice.customer) !== objectId(subscription.customer) ||
      money(invoice.amount_paid) === null || invoice.amount_paid < 0 ||
      !/^[a-z]{3}$/.test(invoice.currency || "")) return null;
  const snapshotMetadata = invoice.parent?.subscription_details?.metadata || invoice.subscription_details?.metadata;
  const metadata = snapshotMetadata?.userId ? snapshotMetadata : subscription.metadata || {};
  // Only invoices belonging to this website's authenticated subscription can be archived.
  if (metadata.userId !== subscription.metadata?.userId) return null;
  const user = database.users.find((item) => item.id === metadata.userId && item.role === "customer") ||
    ((database.deletedCustomers || []).some((item) => item.userId === metadata.userId)
      ? { id: metadata.userId, name: "Deleted customer", email: "" } : null);
  if (!user) return null;
  database.invoices ||= [];
  if (database.invoices.some((item) => item.id === invoice.id)) return null;
  const plan = database.plans.find((item) => item.id === metadata.planId);
  const lines = (invoice.lines?.data || []).map((line) => ({
    description: text(line.description, 2000) || plan?.name || "Library subscription",
    quantity: Number.isSafeInteger(line.quantity) && line.quantity >= 0 ? line.quantity : 1,
    amount: money(line.amount) ?? 0,
    periodStart: date(line.period?.start),
    periodEnd: date(line.period?.end),
  }));
  const record = {
    id: invoice.id,
    userId: user.id,
    stripeSubscriptionId: subscription.id,
    number: text(invoice.number, 255) || invoice.id,
    provider: "stripe",
    testMode: invoice.livemode === false,
    status: "paid",
    issuedAt: date(invoice.created),
    paidAt: date(invoice.status_transitions?.paid_at) || date(fallbackPaidAt) || date(invoice.created),
    currency: invoice.currency,
    subtotal: money(invoice.subtotal) ?? money(invoice.total) ?? invoice.amount_paid,
    total: money(invoice.total) ?? invoice.amount_paid,
    amountPaid: invoice.amount_paid,
    discount: (invoice.total_discount_amounts || []).reduce((sum, item) => sum + (money(item.amount) ?? 0), 0),
    tax: (invoice.total_taxes || invoice.total_tax_amounts || []).reduce((sum, item) => sum + (money(item.amount) ?? 0), 0),
    sellerName: text(invoice.account_name, 255) || "IGCSE Library",
    customerName: text(invoice.customer_name, 255) || user.name,
    customerEmail: text(invoice.customer_email, 255) || user.email,
    customerAddress: address(invoice.customer_address),
    profileBillingAddress: invoice.customer_address ? "" : text(user.address, 500),
    planName: plan?.name || lines[0]?.description || "Library subscription",
    billing: ["monthly", "annual"].includes(metadata.billing) ? metadata.billing : "",
    lines,
    archivedAt: new Date().toISOString(),
  };
  database.invoices.push(record);
  return record;
}

function accountInvoices(database, userId) {
  return (database.invoices || []).filter((invoice) => invoice.userId === userId)
    .sort((a, b) => (b.paidAt || b.issuedAt || "").localeCompare(a.paidAt || a.issuedAt || ""));
}

function invoiceSummary(invoice) {
  return {
    id: invoice.id, number: invoice.number, planName: invoice.planName,
    paidAt: invoice.paidAt, issuedAt: invoice.issuedAt, amountPaid: invoice.amountPaid,
    currency: invoice.currency, status: invoice.status, testMode: invoice.testMode,
  };
}

module.exports = { savePaidInvoice, accountInvoices, invoiceSummary, invoiceSubscriptionId };
