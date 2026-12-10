# Stripe Payment Gateway Setup

## IGCSE Library production handover

Last reviewed: 24 November 2026

This guide explains how to configure the implemented staging Stripe endpoints
and prepare them for a Malaysian production launch.

## 1. Current status

The website uses the official Stripe Node.js SDK, `dotenv`, hosted Checkout,
Customer Portal and signature-verified webhooks. The private `.env` contains
placeholders; actual sandbox keys must be entered privately. The no-payment
demo shortcut is disabled.

When matching sandbox publishable/secret keys and the webhook signing secret
are configured, checkout opens Stripe's hosted page. Prices come from saved
Admin Dashboard plans; no Stripe Price IDs are required. The website never
collects card details itself.

Start with `STRIPE_SANDBOX_QUICKSTART.md` for exact local setup commands.

## 2. Recommended Stripe products

Use:

- **Stripe Billing** for monthly and annual subscriptions
- **Stripe Checkout** for the hosted payment page
- **Stripe Customer Portal** for payment-method updates and cancellations
- **Stripe webhooks** for authoritative subscription updates

Stripe supports businesses in Malaysia. Confirm current account requirements,
pricing and recurring-payment-method compatibility before launch. Start with
cards unless Stripe confirms that another required Malaysian payment method
supports the intended recurring subscription flow.

Official references:

- Stripe global availability: https://stripe.com/global
- Stripe subscriptions with Checkout:
  https://docs.stripe.com/billing/subscriptions/build-subscriptions
- Stripe Checkout: https://docs.stripe.com/payments/checkout
- Stripe Customer Portal: https://docs.stripe.com/customer-management
- API keys: https://docs.stripe.com/keys
- Webhooks: https://docs.stripe.com/webhooks
- Testing: https://docs.stripe.com/testing
- Malaysia pricing: https://stripe.com/my/pricing

## 3. Required production architecture

```text
Customer browser
      |
      | Selects an internal plan code
      v
IGCSE Library backend
      |
      | Reads the saved plan price
      | Creates a subscription Checkout Session
      v
Stripe-hosted Checkout
      |
      | Redirects the customer after checkout
      v
IGCSE Library backend
      |
      | Receives and verifies Stripe webhooks
      | Updates the subscription database
      v
My Library access
```

The browser must never:

- Contain the Stripe secret key
- Contain the webhook signing secret
- Decide the amount or Stripe Price ID
- Mark a subscription active by itself
- Grant document access based only on the success page

## 4. Create the Stripe account

1. Register the business at `https://dashboard.stripe.com/register`.
2. Complete Stripe's business, identity and bank-account verification.
3. Add the production website, support details and statement descriptor.
4. Add the approved privacy, terms, cancellation and refund policies.
5. Configure the business branding used by Checkout and the Customer Portal.
6. Enable the eligible payment methods required by the business.
7. Complete the integration in a Stripe test environment before activating
   live payments.

The business should prepare its registration documents, bank details, website
policies and customer-support information.

## 5. Set subscription prices

Edit monthly prices and the **Annual discount (%)** under
**Admin Dashboard → Plans**. Annual prices are calculated as monthly price × 12,
minus the discount, rounded to the nearest sen. You cannot override an annual
price separately. The starting discount is 10%; it can be changed to 0–100%,
with up to two decimal places.

The server reads those private values and creates Checkout line items with `price_data`,
MYR currency, and monthly/yearly recurrence. The browser cannot set the price.
No new environment variables or Stripe keys are needed for the discount setting.

Existing subscriptions retain their original renewal price. Already-started
checkouts keep their original quote; after a price change, Plans explains how
to cancel the earlier checkout and start again at the current price.

The original plan defaults below are examples, not hardcoded Checkout amounts:

| Internal code | Stripe product and price | Billing period | Amount |
|---|---|---:|---:|
| `ks3_monthly` | KS3 Library Monthly | Monthly | RM100 |
| `ks3_annual` | KS3 Library Annual | Yearly | RM1,080 |
| `ks4_monthly` | KS4 IGCSE Monthly | Monthly | RM130 |
| `ks4_annual` | KS4 IGCSE Annual | Yearly | RM1,404 |
| `complete_monthly` | Complete Library Monthly | Monthly | RM180 |
| `complete_annual` | Complete Library Annual | Yearly | RM1,944 |

No pre-created Product or Price IDs are needed. Legacy `STRIPE_PRICE_*` settings
in an older private `.env` are unused. Changes affect new subscriptions only;
existing subscriptions retain their agreed Stripe prices.

Example production environment variables:

```text
STRIPE_PUBLISHABLE_KEY=pk_test_or_live_value
STRIPE_SECRET_KEY=sk_test_or_live_value
STRIPE_WEBHOOK_SECRET=whsec_value
```

Store these values in the production host's encrypted secret manager or
protected environment configuration. Never commit them to Git, send them by
email or place real values in this guide.

## 6. Create test credentials

In the Stripe Dashboard:

1. Open a test environment.
2. Open **Developers → API keys**, or the Dashboard's API keys page.
3. Copy the test publishable key and test secret key.
4. Save both keys privately in `.env`.
5. For localhost, run the CLI listener in `STRIPE_SANDBOX_QUICKSTART.md`.
6. Save its signing secret privately and restart the website. For hosted
   staging, register an HTTPS endpoint and use that endpoint's secret instead.

The publishable key may appear in browser code. The secret key and webhook
signing secret must remain on the server.

Rotate any exposed secret immediately in Stripe and update the production host.

## 7. Backend payment routes

The staging server implements these application routes:

| Route | Purpose |
|---|---|
| `POST /api/payments/create-checkout-session` | Validate the customer and internal plan code, then create a Stripe Checkout Session |
| `POST /api/billing/create-portal-session` | Create an authenticated Stripe Customer Portal session |
| `POST /api/webhooks/stripe` | Verify Stripe events and update subscription/payment records |
| `GET /api/account/subscription` | Return the authenticated customer's server-side subscription status |

For `create-checkout-session`:

1. Require an authenticated customer.
2. Accept an internal plan ID such as `ks4` plus `monthly` or `annual` billing.
3. Read the published plan's price from the private database on the server.
4. Create or reuse the customer's Stripe Customer record.
5. Create a Checkout Session with `mode` set to `subscription`.
6. Add one line item using server-built MYR `price_data` and recurrence.
7. Set controlled success and cancellation addresses.
8. Store the internal customer ID as a reference or trusted metadata.
9. Return only the Stripe-hosted Checkout URL.

The browser must not send the amount, currency, renewal interval or unrestricted
Stripe Price ID.

## 8. Open Stripe-hosted Checkout

The production checkout button should:

1. Send the selected internal plan code to
   `/api/payments/create-checkout-session`.
2. Receive the Stripe-hosted Checkout URL.
3. Redirect the customer to Stripe.
4. Return the customer to the website after checkout.
5. Show a pending confirmation while the backend waits for a verified webhook.
6. Open **My Library** only after the server confirms active access.

Use the signed-in customer's name and email only after the privacy notice
explains that the details will be shared with Stripe for billing.

The success address is for customer communication. It is not proof of payment.

## 9. Configure webhooks

Create an HTTPS endpoint such as:

```text
https://www.igcselibrary.my/api/webhooks/stripe
```

Register it in **Stripe Dashboard → Developers → Webhooks**.

At minimum, handle:

- `checkout.session.completed`
- `checkout.session.async_payment_succeeded`
- `customer.subscription.created`
- `customer.subscription.updated`
- `customer.subscription.deleted`
- `invoice.paid`
- `invoice.payment_failed`

Add refund and dispute events if the approved business process requires them.

Webhook processing must:

1. Read the unmodified raw request body.
2. Use the SDK's `webhooks.constructEvent` to verify the `Stripe-Signature`
   header with `STRIPE_WEBHOOK_SECRET`.
3. Reject invalid signatures.
4. Store the Stripe event ID so duplicate deliveries are ignored.
5. Return a successful response quickly.
6. Process subscription updates idempotently.
7. Record the event, result and processing time.

Do not parse and rebuild the request body before signature verification.

## 10. Database records

Production should store at least:

### Customers

- Internal customer ID
- Stripe Customer ID
- Name and verified email

### Subscriptions

- Internal subscription ID
- Customer ID
- Internal plan code
- Stripe Product ID
- Stripe Price ID
- Stripe Subscription ID
- Status
- Billing period
- Current paid-through date
- Scheduled cancellation date

### Payments and invoices

- Stripe Invoice ID
- Stripe PaymentIntent ID, when present
- Subscription ID
- Amount and currency
- Status
- Paid date
- Failure reason when available

### Webhook events

- Stripe event ID
- Event type
- Receipt time
- Processing result

## 11. Connect My Library access

The staging website already uses a server-side subscription check instead of
browser storage.

For every material request, the server must confirm:

1. The customer is authenticated.
2. The subscription belongs to that customer.
3. The subscription status permits access.
4. The paid-through date has not passed.
5. The selected plan includes the requested KS3 or KS4 material.

The webpage must not grant access based on editable browser storage.

Define an approved grace-period rule for `past_due` subscriptions. Remove access
when a subscription expires or the business policy requires it.

## 12. Configure the Customer Portal

Configure the Stripe Customer Portal to let authenticated customers:

- Update their billing details and payment method
- View invoices
- Switch plans if the business permits it
- Cancel future renewal

The **Update payment details** and cancellation controls in My Library should
request a short-lived portal session from
`/api/billing/create-portal-session`.

The backend must confirm that the Stripe Customer ID belongs to the signed-in
customer before it creates the portal session.

Choose whether cancellation takes effect immediately or at the end of the paid
period, and make the website policy match the Stripe configuration.

## 13. Test checklist

- [ ] Each internal plan uses its saved server-side price.
- [ ] Monthly and annual prices use MYR and the correct renewal interval.
- [ ] The browser never receives the secret key or webhook signing secret.
- [ ] Monthly checkout creates the correct monthly subscription.
- [ ] Annual checkout creates the correct yearly subscription.
- [ ] A verified successful payment activates the correct library.
- [ ] A failed or abandoned checkout does not activate the library.
- [ ] Duplicate webhooks do not create duplicate records or access.
- [ ] Invalid webhook signatures are rejected.
- [ ] A failed renewal follows the approved grace-period policy.
- [ ] Customer Portal access belongs to the signed-in customer.
- [ ] Cancellation stops future renewal and follows the paid-access policy.
- [ ] Amounts, receipts and dates display correctly in MYR and Malaysia time.
- [ ] Test cards cover successful, declined and authentication-required cases.
- [ ] No real card information is entered in the test environment.

Use Stripe's documented test cards only in a Stripe test environment.

## 14. Go-live checklist

1. Activate and verify the Stripe account.
2. Review the saved plans and approved recurring prices.
3. Generate or reveal the required live API keys.
4. Store live secrets in production secret storage.
5. Set production mode, HTTPS and secure cookies; keep demo activation disabled.
6. Configure the live Customer Portal.
7. Register the production HTTPS webhook endpoint.
8. Store the live endpoint's webhook signing secret.
9. Confirm signature validation and duplicate-event protection.
10. Complete one approved low-value live transaction.
11. Confirm payment, invoice, My Library access and cancellation.
12. Confirm that local staging activation is disabled.
13. Enable alerts for payment and webhook failures.
14. Restrict Stripe Dashboard access and enable multi-factor authentication.

Never use test keys in the live environment. Register the production webhook
in the Stripe Dashboard and use its signing secret, not the local CLI secret.

## 15. Ownership

| Responsibility | Owner |
|---|---|
| Stripe account and payout bank | Business owner |
| Products, prices and billing policies | Business owner |
| API keys and secret rotation | Technical owner |
| Checkout and backend integration | Web developer |
| Webhook monitoring and reconciliation | Technical/operations owner |
| Refund and cancellation policy | Business owner |
| Customer payment support | Business support team |

The payment integration is ready for customers only after the business,
developer and Stripe production checks are complete.
