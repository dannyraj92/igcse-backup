# Production package checks

This package includes the main project and the latest changes from
`igcse-updates`. Production changes were made only in this folder. The original
project and update files were checked against their saved fingerprints and
remained unchanged.

## Checks completed

- A clean `npm ci` installation succeeded using the public npm registry and
  the committed lockfile.
- `npm run build` passed without a real `.env` or generated output directory.
- The full automated suite passed: **592 passed, 0 failed, 6 skipped**
  out of 598 tests.
- After the final startup diagnostic adjustment, all 10 startup diagnostic
  tests passed again.
- npm's dependency audit reported **0 vulnerabilities** at the time checked.
- Checks used **Node.js 24.22.3** and **npm 11.17.0** on macOS. This does not
  establish native dependency installation on Hostinger's Linux environment.
- Registry references use the public npm registry; no corporate or private
  registry references were found in the application files.
- The package contains no real `.env`, API credentials, private customer
  records, uploaded PDFs/photos, invoice exports, database dumps or
  `node_modules`.
- Ignore rules were tested in a temporary Git repository. Source, assets,
  `.env.example`, documentation and disposable test fixtures remain trackable.
- Local documentation links were checked.

The six skipped tests require a disposable real MySQL server, which was not
available locally. Database adapters, transactions, startup, backup/restore and
customer journeys were otherwise tested with isolated fixtures and simulated
providers. No live payment, email, Google or hosting service was contacted by
the application tests.

## Production changes

- Production startup defaults to MySQL and never creates a local staging
  database as a fallback.
- Startup binds the assigned port before initializing storage and returns a
  retry response until initialization finishes.
- Private data and backups use durable paths outside the deployed source and
  public directories.
- Password and Google sign-in cookies require HTTPS in production.
- Mutating requests with an Origin header are checked against the configured
  HTTPS website origin, including behind a hosting proxy.
- Password sign-in validates bounded credentials and limits attempts by
  normalized account identity and connection address. Arbitrary forwarded-IP
  headers do not bypass the limits.
- Unexpected server errors do not expose database or provider error details.
- Public staging/demo wording and the browser's unpaid activation alternative
  were removed. Checkout stays unavailable until Stripe is configured.
- Recent password recovery and sign-in layout changes are included.
- Destructive staging reset commands are unavailable for production.

## Checks still needed on Hostinger

Complete the launch checklist in [README.md](README.md) and configure
[HOSTINGER_ENV.md](HOSTINGER_ENV.md). In particular, verify:

1. A successful Linux dependency installation, startup and real MySQL connection.
2. Administrator sign-in and private storage surviving restart and redeployment.
3. Real email delivery, verification and password recovery.
4. Google sign-in from the actual website origin when enabled.
5. Stripe checkout, signed webhooks, invoices and purchased-material access
   using controlled test settings, followed by the live activation checks.
6. Completed backups, a separate offsite copy and a proven restore procedure
   compatible with the hosting plan.
7. The owner's final content, prices, business details and public policies.

This is a source package ready to upload and configure. Automated checks do
not certify the external services or complete the public launch.
