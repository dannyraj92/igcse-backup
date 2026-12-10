# Stripe sandbox setup

Updated: 24 November 2026

Project: `/Users/daniel.raj/igcse-library`

The official Stripe Node.js SDK and `dotenv` are installed. Your website uses
Stripe-hosted Checkout for monthly and annual subscriptions in MYR. You do not
need to create six Price IDs: the server reads prices from the Admin Dashboard's
saved plans. Changing a plan price affects new subscriptions, not existing ones.

## 1. Get your sandbox keys

1. Sign in to the Stripe Dashboard.
2. Select your existing **sandbox** in the account/environment selector.
3. Open **Developers → API keys**. If your Dashboard uses a different layout,
   open its **API keys** page: <https://dashboard.stripe.com/apikeys>.
4. Copy the publishable key beginning with `pk_test_`.
5. Reveal/copy the secret key beginning with `sk_test_`. Create a sandbox secret
   key if none exists and you have the account permission to do so.
6. Open the private file `/Users/daniel.raj/igcse-library/.env` and replace only
   the corresponding placeholder values:

   ```dotenv
   STRIPE_PUBLISHABLE_KEY=pk_test_xxxxxxxx
   STRIPE_SECRET_KEY=sk_test_xxxxxxxx
   STRIPE_WEBHOOK_SECRET=whsec_xxxxxxxx
   ```

These are placeholders, not usable keys. Keep your existing account and email
settings. Do not paste secrets into chat, Git, screenshots or website JavaScript.

The publishable key is safe for browser use, but this redirect-only integration
does not need to expose it. The other two values stay on the server.

API-key reference: <https://docs.stripe.com/keys>

## 2. Install and connect the Stripe CLI

The Stripe CLI is a separate tool; installing the website's Stripe SDK does not
install it. On this Mac, with Homebrew:

```bash
brew install stripe
stripe --version
stripe login
```

Complete the pairing in your browser yourself. Authorize your existing sandbox,
not live mode. Current CLI versions can require an account administrator to
enable **Settings → Team and security → MCP and CLI access** first.

For current CLI versions, check/select the same sandbox as your `.env` keys:

```bash
stripe login list
stripe switch
```

If those commands are unavailable, update your CLI or use
`stripe login --interactive` and enter the **sandbox** API key privately at its
prompt. Do not put a secret key directly into a shell command or command history.

Official installation and command references:

- <https://github.com/stripe/stripe-cli#installation>
- <https://docs.stripe.com/cli/login>
- <https://docs.stripe.com/cli/switch>

## 3. Forward webhooks locally

Open Terminal A and run:

```bash
stripe listen --events checkout.session.completed,checkout.session.async_payment_succeeded,customer.subscription.created,customer.subscription.updated,customer.subscription.deleted,invoice.paid,invoice.payment_failed --forward-to http://127.0.0.1:4173/api/webhooks/stripe
```

Leave this terminal running. It displays a signing secret beginning with `whsec_`.
Copy that secret into `STRIPE_WEBHOOK_SECRET` in the private `.env`.

Use the secret from **this CLI listener** for local testing, not a Dashboard
endpoint's secret. No Dashboard webhook endpoint is needed for this local
listener. Do not use `--live`, `--print-json` or `--skip-verify`.

CLI reference: <https://docs.stripe.com/cli/listen>

## 4. Start or restart the website

In Terminal B:

```bash
cd /Users/daniel.raj/igcse-library
npm start
```

If the server is already running in that terminal, press **Control+C**, then
start it again. Restart after changing `.env`.

Keep:

```dotenv
PUBLIC_BASE_URL=http://127.0.0.1:4173
STAGING_ALLOW_TEST_ACTIVATION=false
```

The no-payment demo shortcut is disabled. Do not run `npm reset:staging`; your
existing accounts, materials and settings do not need to be reset.

## 5. Make a sandbox payment

1. Open `http://127.0.0.1:4173`.
2. Sign in as a **customer**, using your existing account.
3. Open **Subscription plans**, choose a plan and monthly or annual billing.
4. On the review page, select **Test Stripe checkout**.
5. On Stripe's hosted test page, enter:
   - Card: `4242 4242 4242 4242`
   - Expiry: any future month/year
   - CVC: any three digits
   - Other required fields: test details only
6. Complete the sandbox checkout.
7. In Terminal A, check that the forwarded events receive HTTP `200`.
8. Open **My Library** and confirm the plan and paid-through date.

The website cannot prefill a card on Stripe's hosted page. Enter the test card
there yourself. Do not use real card details.

Card reference: <https://docs.stripe.com/testing>

The success redirect does **not** unlock materials. Only a signed webhook can
confirm payment and save Stripe subscription access. If the listener is stopped,
the page stays pending until Stripe's confirmation reaches the server.

## 6. If something does not work

- **Setup needed:** replace all three placeholders and restart the server.
- **Invalid signature / HTTP 400:** use the signing secret printed by the
  running listener; restart the server after saving it.
- **No events:** check that the CLI and `.env` keys use the same sandbox.
- **Stripe could not complete this request / HTTP 502:** check the sandbox
  credentials and Stripe's Dashboard request logs. The app deliberately does
  not return or log Stripe's full error/customer payload.
- **Port already in use:** stop the earlier server before starting another.
- **Already subscribed:** use **My Library → Update payment details** for the
  existing Stripe subscription instead of creating a second recurring payment.
- **Customer Portal error:** enable/configure Customer Portal in the same
  sandbox. Plan switching is not enabled by this website setup.

## 7. Before production

Only switch to live keys **after** testing successful payments, failed payments,
renewals, cancellations, duplicate webhooks and expired access.

1. Finish Stripe's live-account requirements.
2. Host the Node.js backend with persistent private storage and HTTPS.
3. Set `NODE_ENV=production`, `COOKIE_SECURE=true`,
   `STAGING_ALLOW_TEST_ACTIVATION=false` and your HTTPS `PUBLIC_BASE_URL`.
4. Save matching `pk_live_` and `sk_live_` keys in the host's protected settings.
5. In **Stripe Dashboard → Developers/Workbench → Webhooks**, create an event
   destination for your production address:

   ```text
   https://igcselibrary.com/api/webhooks/stripe
   ```

6. Select the seven events listed in the local listener command. Use snapshot
   events for this endpoint and an API version compatible with the installed SDK.
7. Put that **production endpoint's** signing secret in
   `STRIPE_WEBHOOK_SECRET`. It is not the CLI signing secret.
8. Configure the live Customer Portal and receipt emails as required.
9. Restart production and monitor webhook delivery failures.

The code blocks live keys on a non-production server. Do not change your local
sandbox to production just to test. No live keys or production deployment were
configured by this update.

Refunds, disputes, custom payment emails and Malaysian tax e-invoicing are not
added here. Stripe receipts can be configured separately; this website's
fulfilment is paid subscription access.

## Technical checks

- Browser sends only the plan choice and billing period, not an authoritative
  amount. The backend builds MYR prices from private saved plan data.
- The SDK verifies signatures against the exact raw webhook request body.
- Processed event IDs are stored privately to prevent duplicate fulfilment.
- Webhooks retrieve the current Stripe subscription/invoice state.
- Failed renewals do not extend the last paid-through date.
- Secrets, full webhook payloads and card details are not stored in activity logs.
- `.env` has owner-only file permissions and verified Git ignore rules.
- `.env.example` has empty Stripe values and is safe to commit.
- Automated payment tests use fake Stripe API calls and real SDK signature checks.
  A real sandbox payment still needs your private keys and CLI listener.
