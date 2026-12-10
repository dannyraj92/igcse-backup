# Curlec Payment Gateway Setup

## IGCSE Library production handover

Last reviewed: 16 November 2026

This guide explains how to replace the prototype checkout with Curlec for a
Malaysian production launch.

## 1. Current status

The website currently contains a simulated checkout. It does not contact Curlec,
charge a customer, store a payment method or create a real subscription.

Do not collect real payment details through the existing HTML card fields.
Production checkout must open Curlec's hosted checkout so payment information is
handled by the payment provider.

## 2. Recommended Curlec product

Use **Curlec Subscriptions** because the website sells plans that renew monthly
or annually.

Confirm with Curlec which payment methods support recurring charges for the
merchant account. Cards, FPX, DuitNow QR, e-wallets and direct debit may have
different rules for one-time and recurring payments.

Official references:

- Curlec Payment Gateway: https://curlec.com/payment-gateway/
- Curlec Subscriptions: https://curlec.com/docs/payments/subscriptions/
- Curlec Standard Checkout: https://curlec.com/docs/payments/payment-gateway/web-integration/standard/
- API authentication: https://curlec.com/docs/api/authentication
- Webhooks: https://curlec.com/docs/webhooks/
- Webhook validation and testing: https://curlec.com/docs/webhooks/validate-test/
- Webhook event list: https://curlec.com/docs/webhooks/all
- Current pricing: https://curlec.com/pricing/

Always confirm current pricing, supported payment methods and account requirements
with Curlec before launch.

## 3. Required production architecture

```text
Customer browser
      |
      | Selects an internal plan code
      v
IGCSE Library backend
      |
      | Looks up the approved Curlec plan ID
      | Creates a Curlec subscription
      v
Curlec hosted checkout
      |
      | Returns payment identifiers and signature
      v
IGCSE Library backend
      |
      | Verifies the signature
      | Waits for and validates Curlec webhooks
      | Updates the subscription database
      v
My Library access
```

The browser must never:

- Contain the Curlec Key Secret
- Contain the webhook secret
- Decide the price sent to Curlec
- Mark a subscription active by itself
- Grant document access based only on a checkout success screen

## 4. Create the Curlec merchant account

1. Register the business with Curlec.
2. Complete the required business verification and settlement-bank setup.
3. Add the production website address, business details, customer-support
   information and approved policies.
4. Ask Curlec to enable:
   - Payment Gateway
   - Subscriptions or recurring billing
   - Malaysian ringgit
   - The required Malaysian payment methods
5. Complete integration in **Test Mode** before requesting live activation.

The business should prepare its registration documents, bank details, website
terms, privacy notice, refund policy and customer-support contact details.

## 5. Create the six subscription plans

Create these plans in the Curlec Dashboard or through the Curlec API:

| Internal code | Curlec plan | Billing period | Amount |
|---|---|---:|---:|
| `ks3_monthly` | KS3 Library Monthly | Monthly | RM100 |
| `ks3_annual` | KS3 Library Annual | Yearly | RM1,080 |
| `ks4_monthly` | KS4 IGCSE Monthly | Monthly | RM130 |
| `ks4_annual` | KS4 IGCSE Annual | Yearly | RM1,404 |
| `complete_monthly` | Complete Library Monthly | Monthly | RM180 |
| `complete_annual` | Complete Library Annual | Yearly | RM1,944 |

Record each Curlec plan ID in the server configuration. Do not place plan IDs and
prices directly in customer-editable form fields.

Example production environment variables:

```text
CURLEC_KEY_ID=your_test_or_live_key_id
CURLEC_KEY_SECRET=your_private_key_secret
CURLEC_WEBHOOK_SECRET=your_separate_webhook_secret

CURLEC_PLAN_KS3_MONTHLY=plan_id_from_curlec
CURLEC_PLAN_KS3_ANNUAL=plan_id_from_curlec
CURLEC_PLAN_KS4_MONTHLY=plan_id_from_curlec
CURLEC_PLAN_KS4_ANNUAL=plan_id_from_curlec
CURLEC_PLAN_COMPLETE_MONTHLY=plan_id_from_curlec
CURLEC_PLAN_COMPLETE_ANNUAL=plan_id_from_curlec
```

Store these values in the production host's encrypted secret manager or protected
environment configuration. Do not commit them to Git, send them through email or
place them in this guide.

## 6. Generate test credentials

In the Curlec Dashboard:

1. Switch to **Test Mode**.
2. Open the API-key area.
3. Generate a test Key ID and Key Secret.
4. Save the secret immediately in the server's secret storage.
5. Create a separate strong webhook secret.

The Key ID may be returned to the browser when checkout opens. The Key Secret and
webhook secret must remain on the server.

If a secret is exposed, rotate it in Curlec and update the production secret
storage immediately.

## 7. Add backend payment routes

The current `server.js` only serves static files. A developer must extend it or
move the website to a production backend that supports authentication, database
access, secure secrets and HTTPS.

Create these application routes:

| Route | Purpose |
|---|---|
| `POST /api/payments/create-subscription` | Validate the signed-in customer and internal plan code, then create a Curlec subscription |
| `POST /api/payments/verify` | Verify the checkout response using the Curlec Key Secret |
| `POST /api/webhooks/curlec` | Validate the raw webhook body and update subscription/payment state |
| `POST /api/subscriptions/cancel` | Request cancellation of future renewal |
| `GET /api/account/subscription` | Return the authenticated customer's server-side subscription status |

For `create-subscription`:

1. Require a signed-in customer.
2. Accept only an internal plan code such as `ks4_annual`.
3. Map that code to a Curlec plan ID on the server.
4. Create a Curlec subscription using the official API or SDK.
5. Store the Curlec customer/subscription identifiers.
6. Return only the values required to open hosted checkout.

Never accept an amount, renewal interval or Curlec plan ID supplied by the
browser without checking it against the server's approved plan map.

## 8. Open hosted checkout

Load Curlec's documented Standard Checkout script:

```html
<script src="https://checkout.razorpay.com/v1/checkout.js"></script>
```

The production checkout button should:

1. Send the selected internal plan code to
   `/api/payments/create-subscription`.
2. Receive the public Key ID and Curlec subscription ID.
3. Open hosted checkout.
4. Send the returned payment identifiers and signature to
   `/api/payments/verify`.
5. Show a pending confirmation while the backend waits for the authoritative
   Curlec webhook.
6. Open **My Library** only after the server confirms active access.

Use the signed-in customer's name, email and phone number only after the privacy
notice explains why they are sent to Curlec.

## 9. Verify payment responses

The backend must verify every checkout signature using the Curlec Key Secret and
the exact algorithm described in the current Curlec documentation.

Security requirements:

- Perform verification on the server
- Compare signatures safely
- Reject missing or mismatched identifiers
- Match the subscription to the signed-in customer
- Confirm the plan ID is one of the approved server-side plans
- Store verification results and timestamps
- Do not activate access from browser data alone

## 10. Configure webhooks

Create an HTTPS endpoint such as:

```text
https://www.igcselibrary.my/api/webhooks/curlec
```

Configure it in the Curlec Dashboard and subscribe to the applicable subscription
and payment lifecycle events shown in Curlec's current webhook event list.

At minimum, the production system must handle:

- Subscription activation
- Successful recurring charge
- Payment failure
- Subscription pending or halted state
- Subscription cancellation
- Subscription completion or expiry
- Refunds, if the approved business policy permits them

Webhook processing must:

1. Read the unmodified raw request body.
2. Calculate and validate the webhook signature with
   `CURLEC_WEBHOOK_SECRET`.
3. Reject invalid signatures.
4. Store the Curlec event ID so duplicate deliveries are ignored.
5. Return a successful response quickly.
6. Process subscription updates idempotently.
7. Record the event, result and processing time.

Do not parse and rebuild the body before signature validation.

## 11. Database records

Production should store at least:

### Customers

- Internal customer ID
- Curlec customer ID
- Name and verified email

### Subscriptions

- Internal subscription ID
- Customer ID
- Internal plan code
- Curlec plan ID
- Curlec subscription ID
- Status
- Billing period
- Current paid-through date
- Cancellation date

### Payments

- Curlec payment ID
- Subscription ID
- Amount and currency
- Status
- Paid date
- Failure reason when available

### Webhook events

- Curlec event ID
- Event type
- Receipt time
- Processing result

## 12. Connect My Library access

Replace the prototype's `localStorage` subscription check with a secure backend
check.

For every material request, the server must confirm:

1. The customer is authenticated.
2. The subscription belongs to that customer.
3. The subscription status permits access.
4. The paid-through date has not passed.
5. The selected plan includes the requested KS3 or KS4 material.

The webpage must not be able to grant access by editing browser storage.

## 13. Test-mode checklist

- [ ] Each of the six internal plans maps to the correct test plan ID.
- [ ] The browser never receives the Key Secret or webhook secret.
- [ ] Monthly checkout creates the correct monthly subscription.
- [ ] Annual checkout creates the correct yearly subscription.
- [ ] A verified successful payment activates the correct library.
- [ ] A failed or abandoned payment does not activate the library.
- [ ] Duplicate webhooks do not create duplicate payments or access.
- [ ] Invalid webhook signatures are rejected.
- [ ] Cancellation stops future renewal but keeps access until the paid-through date.
- [ ] A failed renewal changes access according to the approved grace-period policy.
- [ ] Amounts, receipts and dates display correctly in Malaysian ringgit and MYT.
- [ ] No real card or bank information is entered in Test Mode.

## 14. Go-live checklist

1. Complete Curlec's live-account approval.
2. Generate new **Live Mode** API keys.
3. Store live secrets in production secret storage.
4. Create or confirm all six live plan IDs.
5. Replace every test plan ID with its live equivalent.
6. Register the production HTTPS webhook address.
7. Confirm signature validation and duplicate-event protection.
8. Complete one approved low-value production transaction.
9. Confirm settlement, receipt, My Library access and cancellation.
10. Remove the prototype card-entry form before accepting customers.
11. Enable alerts for payment and webhook failures.
12. Restrict Curlec Dashboard access and enable multi-factor authentication.

Never reuse test credentials in production.

## 15. Ownership

| Responsibility | Owner |
|---|---|
| Curlec merchant account and settlement bank | Business owner |
| API keys and secret rotation | Technical owner |
| Checkout/backend integration | Web developer |
| Webhook monitoring and reconciliation | Technical/operations owner |
| Refund and cancellation policy | Business owner |
| Customer payment support | Business support team |

The payment integration is ready for end-user use only after the business,
developer and Curlec have completed the live checklist.
