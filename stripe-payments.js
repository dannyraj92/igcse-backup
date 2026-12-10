const Stripe = require("stripe");
const { invoiceSubscriptionId } = require("./invoices");
const { priceInSen } = require("./site-validation");
const { accountStatus } = require("./account-lifecycle");

const EVENTS = Object.freeze([
  "checkout.session.completed", "checkout.session.async_payment_succeeded",
  "customer.subscription.created", "customer.subscription.updated",
  "customer.subscription.deleted", "invoice.paid", "invoice.payment_failed",
  "checkout.session.expired", "charge.refunded",
]);
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode, safePaymentError: true });
const objectId = (object) => typeof object === "string" ? object : object?.id;
const validId = (id, prefix) => typeof id === "string" && id.length <= 255 &&
  new RegExp(`^${prefix}_[a-zA-Z0-9_]+$`).test(id);
const subscriptionIsOngoing = (status) => !["cancelled", "canceled", "incomplete_expired"].includes(status);

function paymentSettings(env = process.env) {
  const secret = env.STRIPE_SECRET_KEY || "";
  const publishable = env.STRIPE_PUBLISHABLE_KEY || "";
  const webhook = env.STRIPE_WEBHOOK_SECRET || "";
  const mode = secret.startsWith("sk_live_") ? "live" : "test";
  const configured = new RegExp(`^sk_${mode}_[a-zA-Z0-9]+$`).test(secret) &&
    new RegExp(`^pk_${mode}_[a-zA-Z0-9]+$`).test(publishable) &&
    /^whsec_[a-zA-Z0-9]+$/.test(webhook) &&
    ![secret, publishable, webhook].some((value) => /_x+$/.test(value)) &&
    (mode !== "live" || env.NODE_ENV === "production");
  return { configured, mode };
}

function createStripePayments(env = process.env, injectedClient) {
  const settings = paymentSettings(env);
  let sdk = injectedClient;
  function client() {
    if (!settings.configured) throw fail("Add your Stripe sandbox keys and webhook secret to the private .env file, then restart the server.", 503);
    sdk ||= new Stripe(env.STRIPE_SECRET_KEY, { maxNetworkRetries: 2, timeout: 20000 });
    return sdk;
  }
  async function call(action) {
    try { return await action(client()); }
    catch (error) {
      if (error.safePaymentError) throw error;
      // SDK errors can include request/customer data. Never return or log them.
      throw fail("Stripe could not complete this request. Check the sandbox settings and try again.", 502);
    }
  }
  function baseUrl() {
    let url;
    try { url = new URL(env.PUBLIC_BASE_URL || "http://127.0.0.1:4173"); }
    catch { throw fail("Set a valid PUBLIC_BASE_URL in your private settings.", 503); }
    if (url.username || url.password || url.search || url.hash ||
        !["http:", "https:"].includes(url.protocol) ||
        (url.protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) ||
        (settings.mode === "live" && url.protocol !== "https:")) {
      throw fail("Use a local HTTP address for testing, or your site's HTTPS address for hosting.", 503);
    }
    return url.href.replace(/\/$/, "");
  }
  async function checkout(user, plan, billing, idempotencyKey) {
    if (!["monthly", "annual"].includes(billing)) throw fail("Choose monthly or annual billing.");
    let amount;
    try { amount = priceInSen(plan[billing]); } // Stripe expects integer sen.
    catch { throw fail("The plan price is invalid. Ask the owner to check it."); }
    const metadata = { userId: user.id, planId: plan.id, billing };
    const session = await call((stripe) => stripe.checkout.sessions.create({
      mode: "subscription",
      allowed_payment_method_types: ["card"],
      client_reference_id: user.id,
      ...(user.stripeCustomerId ? { customer: user.stripeCustomerId } : { customer_email: user.email }),
      line_items: [{
        price_data: {
          currency: "myr", unit_amount: amount,
          recurring: { interval: billing === "annual" ? "year" : "month" },
          product_data: { name: plan.name },
        },
        quantity: 1,
      }],
      metadata, subscription_data: { metadata },
      success_url: `${baseUrl()}/#/success`,
      cancel_url: `${baseUrl()}/#/checkout?plan=${encodeURIComponent(plan.id)}&billing=${billing}`,
    }, idempotencyKey ? { idempotencyKey } : undefined));
    if (!validId(session.id, "cs") || !session.url || !session.url.startsWith("https://checkout.stripe.com/")) {
      throw fail("Stripe did not return a valid checkout page.", 502);
    }
    return { url: session.url, sessionId: session.id, expiresAt: session.expires_at };
  }
  async function checkoutSession(id, userId) {
    if (!validId(id, "cs")) throw fail("This checkout is unavailable.", 409);
    const session = await call((stripe) => stripe.checkout.sessions.retrieve(id));
    if (session?.metadata?.userId !== userId || session.client_reference_id !== userId ||
        !["open", "complete", "expired"].includes(session.status) ||
        (session.status === "open" && !session.url?.startsWith("https://checkout.stripe.com/"))) {
      throw fail("This checkout could not be verified.", 502);
    }
    return session;
  }
  async function chapterCheckout(order) {
    const session = await call((stripe) => stripe.checkout.sessions.create({
      mode: "payment", customer_creation: order.customer.stripeCustomerId ? undefined : "always",
      allowed_payment_method_types: ["card"],
      client_reference_id: order.userId,
      ...(order.customer.stripeCustomerId ? { customer: order.customer.stripeCustomerId } : { customer_email: order.customer.email }),
      metadata: { purpose: "chapters", orderId: order.id, userId: order.userId },
      payment_intent_data: { metadata: { purpose: "chapters", orderId: order.id, userId: order.userId } },
      line_items: order.items.map((item) => ({
        price_data: { currency: "myr", unit_amount: item.unitAmount,
          product_data: { name: `${item.year} ${item.subject} — ${item.title}`.slice(0, 250) } }, quantity: 1,
      })),
      success_url: `${baseUrl()}/#/chapter-success?order=${encodeURIComponent(order.id)}`,
      cancel_url: `${baseUrl()}/#/cart`,
    }, { idempotencyKey: `chapters-${order.id}` }));
    if (!validId(session.id, "cs") || !session.url?.startsWith("https://checkout.stripe.com/")) throw fail("Stripe did not return a valid checkout page.", 502);
    return { sessionId: session.id, url: session.url, expiresAt: session.expires_at };
  }
  async function chapterSessionForEvent(verified) {
    const session = verified.data.object;
    if (!verified.type.startsWith("checkout.session.") || session.metadata?.purpose !== "chapters") return null;
    if (!validId(session.id, "cs")) throw fail("Invalid chapter checkout.");
    return call((stripe) => stripe.checkout.sessions.retrieve(session.id, { expand: ["payment_intent.latest_charge"] }));
  }
  async function hasOngoingSubscription(customer) {
    if (!customer) return false;
    if (!validId(customer, "cus")) throw fail("Your billing account needs attention. Contact the owner.", 409);
    return call(async (stripe) => {
      for await (const subscription of stripe.subscriptions.list({ customer, status: "all", limit: 100 })) {
        if (subscriptionIsOngoing(subscription.status)) return true;
      }
      return false;
    });
  }
  async function cancelCustomerSubscriptions(user, knownSubscriptions = []) {
    if (!user || user.role !== "customer" || typeof user.id !== "string" || !user.id ||
        !Array.isArray(knownSubscriptions) ||
        knownSubscriptions.some((record) => !record || record.userId !== user.id)) {
      throw fail("Subscription cancellation requires this customer's own account.", 409);
    }
    const customers = new Set();
    if (user.stripeCustomerId != null) {
      if (!validId(user.stripeCustomerId, "cus")) {
        throw fail("Your billing account needs attention. Contact the administrator.", 409);
      }
      customers.add(user.stripeCustomerId);
    }
    const knownIds = new Set();
    for (const record of knownSubscriptions) {
      if (record.provider !== "stripe" && !record.stripeSubscriptionId) continue;
      if (!validId(record.stripeSubscriptionId, "sub")) {
        throw fail("Your subscription details need attention. Contact the administrator.", 409);
      }
      knownIds.add(record.stripeSubscriptionId);
    }
    if (!customers.size && !knownIds.size) {
      return { cancelledSubscriptionIds: [], terminalSubscriptionIds: [] };
    }
    if (!settings.configured) {
      throw fail("Subscription cancellation is unavailable. Contact the administrator so billing can be stopped.", 503);
    }
    return call(async (stripe) => {
      const subscriptions = new Map();
      const verify = (subscription, customer, known = false) => {
        const subscriptionCustomer = objectId(subscription?.customer);
        if (!validId(subscription?.id, "sub") || !validId(subscriptionCustomer, "cus") ||
            (customer && subscriptionCustomer !== customer) ||
            typeof subscription.status !== "string" ||
            (subscription.metadata?.userId && subscription.metadata.userId !== user.id) ||
            (known && !customers.has(subscriptionCustomer) && subscription.metadata?.userId !== user.id)) {
          throw fail("Subscription ownership could not be confirmed. Contact the administrator.", 409);
        }
        return subscriptionCustomer;
      };
      // Validate every stored subscription before cancelling anything. A matching
      // signed-in account alone must never allow cancellation of another customer.
      for (const id of knownIds) {
        const subscription = await stripe.subscriptions.retrieve(id);
        if (subscription?.id !== id) {
          throw fail("Subscription ownership could not be confirmed. Contact the administrator.", 409);
        }
        const customer = verify(subscription, undefined, true);
        customers.add(customer);
        subscriptions.set(id, subscription);
      }
      // Stripe's async iterator follows every page. This includes subscriptions
      // that were created remotely but have not reached our webhook yet.
      for (const customer of customers) {
        for await (const subscription of stripe.subscriptions.list({ customer, status: "all", limit: 100 })) {
          verify(subscription, customer);
          subscriptions.set(subscription.id, subscription);
        }
      }
      const cancelledSubscriptionIds = [];
      const terminalSubscriptionIds = [];
      for (const subscription of subscriptions.values()) {
        if (!subscriptionIsOngoing(subscription.status)) {
          terminalSubscriptionIds.push(subscription.id);
          continue;
        }
        // Immediate cancellation, with no final invoice or proration charge.
        const cancelled = await stripe.subscriptions.cancel(subscription.id, { invoice_now: false, prorate: false });
        verify(cancelled, objectId(subscription.customer));
        if (cancelled.id !== subscription.id || cancelled.status !== "canceled") {
          throw fail("Subscription cancellation could not be confirmed. Please try again or contact the administrator.", 502);
        }
        cancelledSubscriptionIds.push(subscription.id);
      }
      return { cancelledSubscriptionIds, terminalSubscriptionIds };
    });
  }
  async function cancelAccountClosedSubscription(user, record) {
    if (!user || user.role !== "customer" || typeof user.id !== "string" || !user.id ||
        !record || record.userId !== user.id || !validId(record.stripeSubscriptionId, "sub") ||
        typeof record.accountClosureCancelledAt !== "string" ||
        !Number.isFinite(Date.parse(record.accountClosureCancelledAt)) ||
        (user.stripeCustomerId != null && !validId(user.stripeCustomerId, "cus"))) {
      throw fail("Only a subscription cancelled during this account's closure can be stopped here.", 409);
    }
    if (!settings.configured) {
      throw fail("Subscription cancellation is unavailable. Contact the administrator so billing can be stopped.", 503);
    }
    return call(async (stripe) => {
      const id = record.stripeSubscriptionId;
      const current = await stripe.subscriptions.retrieve(id);
      const customer = objectId(current?.customer);
      const owned = (subscription) => validId(objectId(subscription?.customer), "cus") &&
        subscription?.id === id && objectId(subscription.customer) === customer &&
        (!subscription.metadata?.userId || subscription.metadata.userId === user.id) &&
        (subscription.metadata?.userId === user.id || customer === user.stripeCustomerId);
      if (!owned(current) || typeof current.status !== "string") {
        throw fail("Subscription ownership could not be confirmed. Contact the administrator.", 409);
      }
      if (!subscriptionIsOngoing(current.status)) {
        return { cancelledSubscriptionIds: [], terminalSubscriptionIds: [id] };
      }
      // After reactivation a customer may have bought a new subscription. A late
      // event for their old closed subscription must cancel only the old ID.
      const cancelled = await stripe.subscriptions.cancel(id, { invoice_now: false, prorate: false });
      if (!owned(cancelled) || cancelled.status !== "canceled") {
        throw fail("Subscription cancellation could not be confirmed. Please try again or contact the administrator.", 502);
      }
      return { cancelledSubscriptionIds: [id], terminalSubscriptionIds: [] };
    });
  }
  function event(rawBody, signature) {
    if (!settings.configured || typeof signature !== "string") throw fail("Invalid Stripe signature.");
    let verified;
    try { verified = client().webhooks.constructEvent(rawBody, signature, env.STRIPE_WEBHOOK_SECRET); }
    catch { throw fail("Invalid Stripe signature."); }
    if (!validId(verified.id, "evt") || typeof verified.type !== "string" ||
        verified.livemode !== (settings.mode === "live") || !verified.data?.object) {
      throw fail("Invalid Stripe event.");
    }
    return verified;
  }
  async function subscriptionForEvent(verified) {
    if (!EVENTS.includes(verified.type)) return null;
    const object = verified.data.object;
    const id = verified.type.startsWith("customer.subscription.")
      ? object.id : objectId(object.subscription || object.parent?.subscription_details?.subscription);
    if (!validId(id, "sub")) return null; // Ignore unrelated one-off invoices.
    if (verified.type === "customer.subscription.deleted") return { ...object, status: "canceled" };
    // Fetch current state so an older/retried event cannot restore stale access.
    return call((stripe) => stripe.subscriptions.retrieve(id, { expand: ["latest_invoice"] }));
  }
  async function completeInvoice(invoice) {
    if (!invoice?.lines?.has_more) return invoice;
    const lines = await call(async (stripe) => {
      const result = [];
      for await (const line of stripe.invoices.listLineItems(invoice.id, { limit: 100 })) result.push(line);
      return result;
    });
    return { ...invoice, lines: { data: lines, has_more: false } };
  }
  async function paidInvoicesForEvent(verified, subscription) {
    if (!subscription) return [];
    const invoices = [];
    const latest = subscription.latest_invoice;
    if (latest?.status === "paid") invoices.push(await completeInvoice(latest));
    // An older invoice.paid event must archive that invoice, not just today's latest one.
    const exactId = verified.type === "invoice.paid" ? verified.data.object.id : null;
    if (validId(exactId, "in") && !invoices.some((invoice) => invoice.id === exactId)) {
      const exact = await call((stripe) => stripe.invoices.retrieve(exactId));
      if (exact.status === "paid") invoices.push(await completeInvoice(exact));
    }
    return invoices;
  }
  async function invoiceHistory(customer) {
    if (!validId(customer, "cus")) throw fail("This account is not linked to Stripe yet.", 409);
    return call(async (stripe) => {
      const result = [];
      const subscriptions = new Map();
      for await (const invoice of stripe.invoices.list({ customer, status: "paid", limit: 100 })) {
        const id = invoiceSubscriptionId(invoice);
        if (!validId(id, "sub")) continue;
        if (!subscriptions.has(id)) subscriptions.set(id, await stripe.subscriptions.retrieve(id));
        result.push({ invoice: await completeInvoice(invoice), subscription: subscriptions.get(id) });
      }
      return result;
    });
  }
  return {
    settings, checkout, checkoutSession, hasOngoingSubscription, cancelCustomerSubscriptions,
    cancelAccountClosedSubscription, chapterCheckout, chapterSessionForEvent,
    expireCheckout: (id) => call((stripe) => stripe.checkout.sessions.expire(id)),
    event, subscriptionForEvent, paidInvoicesForEvent, invoiceHistory,
    cancel: (id) => call((stripe) => stripe.subscriptions.update(id, { cancel_at_period_end: true })),
    portal: (customer) => call((stripe) => stripe.billingPortal.sessions.create({ customer, return_url: `${baseUrl()}/#/library` })),
  };
}

function applySubscription(database, subscription) {
  const { userId, planId, billing } = subscription.metadata || {};
  const user = database.users.find((item) => item.id === userId && item.role === "customer");
  if (!user || !database.plans.some((plan) => plan.id === planId) ||
      !["monthly", "annual"].includes(billing) || !validId(subscription.id, "sub")) return null;
  let record = database.subscriptions.find((item) => item.stripeSubscriptionId === subscription.id);
  const invoice = subscription.latest_invoice;
  const paid = invoice && typeof invoice === "object" && (invoice.status === "paid" || invoice.paid === true);
  const itemEnd = subscription.current_period_end || subscription.items?.data?.[0]?.current_period_end;
  const paidEnds = paid ? (invoice.lines?.data || []).map((line) => line.period?.end)
    .filter((value) => Number.isSafeInteger(value) && value > 0) : [];
  const paidEnd = paid ? (paidEnds.length ? Math.max(...paidEnds) : itemEnd) : null;
  const validEnd = Number.isSafeInteger(paidEnd) && paidEnd > 0 && paidEnd < 8640000000000;
  if (!record) {
    record = {
      id: `sub_${require("node:crypto").randomUUID()}`, userId, planId, billing,
      provider: "stripe", stripeSubscriptionId: subscription.id,
      status: "pending", currentPeriodEnd: null, cancelAtPeriodEnd: false,
      createdAt: new Date().toISOString(),
    };
    database.subscriptions.push(record);
  }
  // Checkout may have completed before its subscription webhook reached us.
  // Closing the account records that checkout's cancellation even when there
  // was no local subscription row yet. Keep the marker after reactivation.
  const closedCheckout = database.checkoutAttempts?.find((attempt) =>
    attempt.userId === userId && attempt.stripeSubscriptionId === subscription.id && attempt.accountClosureAt);
  if (closedCheckout && !record.accountClosureCancelledAt) {
    record.accountClosureCancelledAt = closedCheckout.accountClosureAt;
  }
  const previousInvoice = record.lastPaidInvoiceId;
  const closedEntitlement = accountStatus(user) !== "active" || Boolean(record.accountClosureCancelledAt);
  record.planId = planId;
  record.billing = billing;
  record.status = closedEntitlement ? "cancelled" : subscription.status === "canceled" ? "cancelled" : subscription.status;
  if (["active", "trialing"].includes(record.status) && !paid && !record.lastPaidInvoiceId) record.status = "pending";
  if (validEnd) {
    // Keep the invoice reference for accounting, but a late paid event must not
    // restore an entitlement cancelled when its account was closed.
    if (!closedEntitlement) {
      record.currentPeriodEnd = new Date(Math.max(paidEnd * 1000, new Date(record.currentPeriodEnd || 0).getTime())).toISOString();
    }
    record.lastPaidInvoiceId = invoice.id;
  }
  record.cancelAtPeriodEnd = closedEntitlement ? false : Boolean(subscription.cancel_at_period_end);
  if (closedEntitlement) {
    const recordedClosure = Date.parse(record.accountClosureCancelledAt ||
      user.deactivatedAt || user.deletionRequestedAt || user.accountStatusUpdatedAt);
    const closedAt = Number.isFinite(recordedClosure) ? recordedClosure : Date.now();
    const currentEnd = Date.parse(record.currentPeriodEnd);
    record.accountClosureCancelledAt = new Date(closedAt).toISOString();
    record.currentPeriodEnd = new Date(Number.isFinite(currentEnd) ? Math.min(currentEnd, closedAt) : closedAt).toISOString();
  }
  const customer = objectId(subscription.customer);
  if (validId(customer, "cus")) user.stripeCustomerId = customer;
  const newlyPaid = Boolean(!closedEntitlement && validEnd && invoice.id && invoice.id !== previousInvoice &&
    ["active", "past_due"].includes(record.status));
  if (newlyPaid) {
    database.subscriptions.filter((item) => item.userId === userId && item.id !== record.id && item.provider !== "stripe")
      .forEach((item) => { item.status = "cancelled"; });
  }
  return { record, newlyPaid };
}

module.exports = { EVENTS, paymentSettings, createStripePayments, applySubscription, subscriptionIsOngoing };
