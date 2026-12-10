const crypto = require("node:crypto");
const { priceInSen, materialSubjectEnabled } = require("./site-validation");

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const objectId = (value) => typeof value === "string" ? value : value?.id;
const pendingStatuses = ["creating", "open", "processing"];

function chapterSettings(body) {
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some((key) => !["enabled", "price", "fileName", "fileData"].includes(key)) ||
      typeof body.enabled !== "boolean") throw fail("Choose chapter availability and a price.");
  if (body.fileData !== undefined && (typeof body.fileData !== "string" || !body.fileData)) {
    throw fail("Choose a valid PDF to upload.");
  }
  if (body.fileName !== undefined && (!body.fileData || typeof body.fileName !== "string" ||
      !body.fileName.trim() || body.fileName.length > 180 || !/\.pdf$/i.test(body.fileName))) {
    throw fail("Choose a PDF file with a valid filename.");
  }
  let amount;
  try { amount = priceInSen(body.price); } catch { throw fail("Enter a chapter price with up to two decimal places."); }
  if (amount < 200 || amount > 99999999) throw fail("Set a chapter price from RM2.00 to RM999,999.99.");
  return { chapterEnabled: body.enabled, chapterPrice: amount / 100 };
}

function ownsChapter(database, userId, resourceId) {
  return (database.chapterOrders || []).some((order) => order.userId === userId &&
    order.status === "paid" && order.items.some((item) => item.id === Number(resourceId)));
}

function pendingChapterOrder(database, userId) {
  return (database.chapterOrders || []).find((order) =>
    order.userId === userId && pendingStatuses.includes(order.status)) || null;
}

function chapterOrderSummary(order) {
  return {
    id: order.id, status: order.status, total: order.total, currency: "myr",
    createdAt: order.createdAt, paidAt: order.paidAt || null,
    items: order.items.map(({ id, title, stage, year, subject, unitAmount }) =>
      ({ id, title, stage, year, subject, unitAmount })),
  };
}

function chapterAccount(database, userId, publicResource) {
  const orders = (database.chapterOrders || []).filter((order) => order.userId === userId);
  const purchasedIds = new Set(orders.filter((order) => order.status === "paid").flatMap((order) => order.items.map((item) => item.id)));
  return {
    resourceIds: [...purchasedIds],
    resources: database.resources.filter((resource) => purchasedIds.has(resource.id)).map(publicResource),
    orders: orders.map(chapterOrderSummary).reverse(),
    pending: pendingChapterOrder(database, userId) ? chapterOrderSummary(pendingChapterOrder(database, userId)) : null,
  };
}

function chapterCart(body) {
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some((key) => !["resourceIds", "quote"].includes(key)) ||
      !Array.isArray(body.resourceIds) || !body.resourceIds.length || body.resourceIds.length > 50 ||
      body.resourceIds.some((id) => !Number.isSafeInteger(id) || id <= 0) ||
      new Set(body.resourceIds).size !== body.resourceIds.length ||
      !Array.isArray(body.quote) || body.quote.length !== body.resourceIds.length) {
    throw fail("Select between 1 and 50 different chapters.");
  }
  const quotedIds = new Set();
  for (const item of body.quote) {
    if (!item || typeof item !== "object" || Array.isArray(item) ||
        Object.keys(item).some((key) => !["id", "unitAmount"].includes(key)) ||
        !body.resourceIds.includes(item.id) || quotedIds.has(item.id) ||
        !Number.isSafeInteger(item.unitAmount) || item.unitAmount < 0) throw fail("Refresh the chapter prices before paying.");
    quotedIds.add(item.id);
  }
  return { ids: [...body.resourceIds].sort((a, b) => a - b), quote: body.quote };
}

function createChapterOrder(database, user, cart) {
  const items = cart.ids.map((id) => {
    const resource = database.resources.find((item) => item.id === id);
    if (!resource?.published || !resource.storedFile || resource.chapterEnabled !== true ||
        !materialSubjectEnabled(database.materialSubjects, resource)) {
      throw fail("A selected chapter is no longer available. Refresh the chapter list.", 409);
    }
    if (ownsChapter(database, user.id, id)) throw fail("You already own a selected chapter. Open it in My Library.", 409);
    const subscription = database.subscriptions.find((item) => item.userId === user.id &&
      ["active", "trialing", "past_due"].includes(item.status) && new Date(item.currentPeriodEnd).getTime() > Date.now());
    const plan = database.plans.find((item) => item.published && item.id === subscription?.planId);
    if (plan && (plan.id === "complete" || plan.id === resource.stage.toLowerCase())) {
      throw fail("Your current subscription already includes a selected chapter. Open My Library instead.", 409);
    }
    const unitAmount = priceInSen(resource.chapterPrice);
    if (unitAmount < 200 || unitAmount > 99999999) throw fail("A selected chapter needs its price checked by the owner.", 409);
    if (cart.quote.find((item) => item.id === id)?.unitAmount !== unitAmount) {
      throw fail("Chapter prices have changed. Refresh the list and review the new prices before paying.", 409);
    }
    return { id, title: resource.title, stage: resource.stage, year: resource.year, subject: resource.subject, unitAmount };
  });
  const total = items.reduce((sum, item) => sum + item.unitAmount, 0);
  if (!Number.isSafeInteger(total) || total > 99999999) throw fail("The selected chapters exceed the checkout limit.");
  return {
    id: `chapter_${crypto.randomUUID()}`, userId: user.id, status: "creating",
    items, total, currency: "myr", createdAt: new Date().toISOString(),
    customer: { id: user.id, email: user.email, ...(user.stripeCustomerId ? { stripeCustomerId: user.stripeCustomerId } : {}) },
  };
}

function applyChapterSession(database, session, eventTime) {
  const order = (database.chapterOrders || []).find((item) => item.id === session?.metadata?.orderId);
  if (!order || session.metadata?.purpose !== "chapters") return null;
  if (session.mode !== "payment" || session.metadata.userId !== order.userId ||
      session.client_reference_id !== order.userId ||
      (order.sessionId && session.id !== order.sessionId) ||
      !/^cs_[A-Za-z0-9_]+$/.test(session.id || "")) throw fail("The chapter payment could not be matched.", 400);
  // Late verified payments remain accounting records after deletion. Matching
  // the old ID never recreates a login or grants access to a new account.
  const user = database.users.find((item) => item.id === order.userId && item.role === "customer") ||
    ((database.deletedCustomers || []).some((item) => item.userId === order.userId)
      ? { id: order.userId, name: "Deleted customer", email: "" } : null);
  if (!user) throw fail("The chapter payment account could not be found.");
  if (session.status === "expired" && !["paid", "refunded"].includes(order.status)) {
    order.status = "expired";
    return { order, newlyPaid: false };
  }
  if (session.status !== "complete") return { order, newlyPaid: false };
  if (session.payment_status !== "paid") {
    if (!["paid", "refunded"].includes(order.status)) order.status = "processing";
    return { order, newlyPaid: false };
  }
  const customer = objectId(session.customer);
  const paymentIntent = objectId(session.payment_intent);
  if (session.currency !== "myr" || session.amount_total !== order.total ||
      !/^cus_[A-Za-z0-9_]+$/.test(customer || "") || !/^pi_[A-Za-z0-9_]+$/.test(paymentIntent || "") ||
      (order.customer.stripeCustomerId && order.customer.stripeCustomerId !== customer)) {
    throw fail("The chapter payment amount or customer could not be verified.");
  }
  if (order.status === "refunded") return { order, newlyPaid: false };
  const charge = session.payment_intent?.latest_charge;
  const refunded = charge && typeof charge === "object" && charge.refunded === true;
  const newlyPaid = order.status !== "paid" && !refunded;
  Object.assign(order, {
    status: refunded ? "refunded" : "paid", sessionId: session.id, paymentIntentId: paymentIntent,
    stripeCustomerId: customer, paidAt: order.paidAt || new Date(eventTime * 1000).toISOString(),
  });
  user.stripeCustomerId ||= customer;
  database.invoices ||= [];
  const invoiceId = `in_chapter_${order.id.replace(/[^a-zA-Z0-9]/g, "")}`;
  if (!database.invoices.some((invoice) => invoice.id === invoiceId)) {
    const details = session.customer_details || {};
    database.invoices.push({
      id: invoiceId, userId: user.id, chapterOrderId: order.id,
      number: `CH-${order.id.slice(-12).toUpperCase()}`, provider: "stripe",
      testMode: session.livemode === false, status: "paid", issuedAt: order.paidAt, paidAt: order.paidAt,
      currency: "myr", subtotal: order.total, total: order.total, amountPaid: order.total, discount: 0, tax: 0,
      sellerName: "IGCSE Library", customerName: details.name || user.name, customerEmail: details.email || user.email,
      customerAddress: details.address || null, profileBillingAddress: details.address ? "" : user.address || "",
      planName: order.items.length === 1 ? order.items[0].title : `${order.items.length} individual chapters`,
      billing: "one_time", lines: order.items.map((item) => ({ description: `${item.year} ${item.subject} — ${item.title}`, quantity: 1, amount: item.unitAmount })),
      archivedAt: new Date().toISOString(),
    });
  }
  return { order, newlyPaid };
}

function applyChapterRefund(database, charge) {
  if (charge?.refunded !== true || !Number.isSafeInteger(charge.amount) ||
      !Number.isSafeInteger(charge.amount_refunded) || charge.amount_refunded !== charge.amount) return;
  const order = (database.chapterOrders || []).find((item) =>
    item.paymentIntentId === objectId(charge.payment_intent) && item.stripeCustomerId === objectId(charge.customer) &&
    item.total === charge.amount && charge.currency === "myr");
  if (order) {
    order.status = "refunded";
    order.refundedAt = new Date().toISOString();
  }
}

module.exports = {
  chapterSettings, ownsChapter, pendingChapterOrder, chapterAccount, chapterCart,
  createChapterOrder, applyChapterSession, applyChapterRefund,
};
