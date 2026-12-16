# Stripe payment setup

Stripe settings can stay blank while the owner prepares hosting, content and
email. The app starts without them and keeps payment functions unavailable.
Production never grants an unpaid test subscription through the staging
activation shortcut.

The integration uses Stripe-hosted Checkout, Billing, Customer Portal and
signature-verified webhooks. Card details go to Stripe. The server reads saved
prices and grants access after it verifies payment state; a browser return page
alone does not grant access.

## Prepare a controlled test

Use a separate test site and disposable database where possible. Matching
Stripe test keys are also supported for owner-controlled checks on the hosted
app before commercial launch; the interface labels sandbox mode.

1. Set up the current working HTTPS `PUBLIC_BASE_URL` and verified email
   delivery. Customers must verify their email before checkout.
2. In Stripe, use a test environment and obtain its matching publishable and
   secret keys.
3. Register the hosted HTTPS webhook endpoint in that same test environment.
4. Enter the three values privately in the host's environment settings:

   ```dotenv
   STRIPE_PUBLISHABLE_KEY=
   STRIPE_SECRET_KEY=
   STRIPE_WEBHOOK_SECRET=
   ```

5. Restart the application and confirm it identifies the intended test mode.
6. Test with Stripe's published test payment details. Keep real customer and
   payment data out of the disposable test database.

Secret keys start with `sk_test_` or `sk_live_`; publishable keys start with the
matching `pk_test_` or `pk_live_`. A webhook signing secret starts with `whsec_`.
The secret must belong to the actual registered endpoint and environment.
A local Stripe CLI listener has its own secret; do not reuse that secret for
the hosted endpoint.

No key or signing secret belongs in Git, browser source, chat or these files.
Changing environment values requires a restart.

## Register the webhook

Use the current website origin followed by this exact path:

```text
https://<current-hostname>/api/webhooks/stripe
```

Create a standard account webhook with **Snapshot** event payloads. The handler
reads `event.data.object`; it does not implement Stripe thin-event retrieval.
Register the following events, which match `EVENTS` in `stripe-payments.js`:

- `checkout.session.completed`
- `checkout.session.async_payment_succeeded`
- `checkout.session.expired`
- `customer.subscription.created`
- `customer.subscription.updated`
- `customer.subscription.deleted`
- `invoice.paid`
- `invoice.payment_failed`
- `charge.refunded`

The endpoint checks the signature against the original request body, rejects
events from the wrong test/live environment and records processed event IDs.
Subscription processing fetches the current Stripe state to avoid restoring
stale access after an older event arrives. Chapter purchases and full refunds
use the implemented purchase/refund flow. Partial refunds and disputes need
the owner's reconciliation process; this guide does not promise automated
access changes for unimplemented event types.

Use Stripe's delivery log to inspect event delivery and retry failed events
after resolving the cause. Confirm successful responses from this endpoint
and matching database results. Receiving a dashboard test event alone does
not prove an end-to-end purchase works.

## Review products, prices and policies

The owner sets prices in the Admin Dashboard. Checkout uses MYR and server-built
line items; no `STRIPE_PRICE_*`, Product ID or Price ID environment settings
are needed.

Individual chapter/material purchases are one-time payments. New production
databases start with subscription sales disabled. If the owner enables
subscriptions, review the monthly prices and annual discount under Plans.
Annual prices are calculated from monthly price × 12 minus the saved discount,
rounded to the nearest sen. Existing subscriptions keep their agreed price;
already-started checkouts can retain their earlier quote.

Complete the Stripe business/account setup, payout details, support contact,
branding and approved public policies before live sales. Confirm eligible
payment methods for the actual one-time or recurring flow in Stripe.

Configure Customer Portal separately in the intended Stripe environment.
Check payment method updates, invoices and cancellation behavior. Review any
plan-switch setting against the app's supported behavior before enabling it.
The public refund, renewal, cancellation, access and account-deletion wording
must match the owner's approved process and Stripe configuration.

## Test before selling

- [ ] Verify the current site origin, email/password account and email
  verification flow.
- [ ] Buy a chapter using test payment details; confirm the exact amount,
  payment record and purchased PDF access.
- [ ] Confirm a different signed-in account cannot open that purchased PDF.
- [ ] Confirm a failed or abandoned checkout grants no access.
- [ ] Confirm checkout return pages wait for server confirmation.
- [ ] Retry an event and confirm it creates no duplicate purchase or invoice.
- [ ] Confirm an invalid webhook signature is rejected.
- [ ] Test a full refund and check the chapter access result.
- [ ] If enabling subscriptions, test monthly and annual checkout, invoices,
  renewal failure, Customer Portal, cancellation and paid-through access.
- [ ] Test deactivation and deletion with subscription cancellation.
- [ ] Confirm stored records and access survive a restart.
- [ ] Confirm the owner can reconcile failed webhooks, partial refunds,
  disputes and differences after restoring a backup.

Automated tests use simulated providers. Actual hosted Stripe delivery and
checkout tests remain required.

## Activate live payments

1. Finish the checks above and approve the content, prices and policies.
2. Complete Stripe's live account requirements and confirm that the intended
   payment methods and live Customer Portal configuration are ready.
3. Set `NODE_ENV=production`, keep secure cookies enabled, and set the working
   public HTTPS origin in `PUBLIC_BASE_URL`.
4. Replace the test API keys with matching **live** publishable and secret keys.
5. Register the HTTPS endpoint in Stripe's **live** environment with all the
   events listed above. Store that live endpoint's new signing secret.
6. Restart and verify that the website identifies live payment mode.
7. Complete an owner-approved low-value live transaction with a real payment
   method. Confirm the Stripe payment, verified webhook, saved record, invoice
   where applicable, and the correct material access.
8. Test the agreed cancellation/refund procedure and monitor webhook failures.
9. Open sales only after these real checks pass.

Stripe test payment details belong in test environments. The low-value live
check is a real transaction and follows the owner's refund/accounting process.

When the final domain is connected, update `PUBLIC_BASE_URL` and register or
update the live webhook destination. If a new destination is created, use its
own signing secret. Verify delivery and checkout returns on the new domain
before retiring the previous endpoint.

## Official references

- [Stripe API keys and test/live environments](https://docs.stripe.com/keys)
- [Stripe webhook setup and signature verification](https://docs.stripe.com/webhooks)
- [Stripe test payment details](https://docs.stripe.com/testing)
- [Stripe-hosted Checkout](https://docs.stripe.com/payments/checkout)
- [Stripe Customer Portal setup](https://docs.stripe.com/customer-management/activate-no-code-customer-portal)
