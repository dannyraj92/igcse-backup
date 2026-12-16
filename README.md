# IGCSE Library production package

This folder contains the website and its production startup, MySQL storage,
private uploads and recovery tools. The final domain and live payment or Google
settings can be added later. The application can start with those integrations
blank once its database, private storage and initial administrator are configured.

Start with [HOSTINGER_ENV.md](HOSTINGER_ENV.md) for deployment and the complete
settings reference. Use [.env.example](.env.example) as a blank template.
See [RELEASE_CHECKS.md](RELEASE_CHECKS.md) for completed checks and the remaining
hosted launch checks.

## Deploy to Hostinger

Deploy this folder as a **Node.js web app**. The application settings are:

| Setting | Value for this project |
| --- | --- |
| Framework preset | Other |
| Runtime | Node.js |
| Node.js version | 24 |
| Package manager | npm |
| Build command | `npm run build` |
| Entry file | `start.js` |
| Output directory | Leave unset |

`package.json` starts the same entry with `npm start`. The build checks the
source; it creates no static output folder. Keep the source files, assets,
`package.json`, `package-lock.json`, scripts and tests together. Install from the
lockfile with `npm ci` when preparing a local checkout.

Upload source only. Keep real `.env` files, credentials, `node_modules`, JSON
databases, uploads, recovery sets and personal files out of the deployment
archive and Git repository. Hostinger installs the dependencies.

Put this folder's **contents** at the repository root, with `package.json` and
`start.js` beside each other. Include the hidden `.npmrc`, `.gitignore` and
`.env.example` files. Do not nest the application inside another folder unless
you also configure that folder as Hostinger's application root.

Supply the private values in Hostinger's environment settings, then deploy or
restart the app. The first launch requires the existing MySQL database details,
a durable `APP_DATA_DIR`, and `ADMIN_EMAIL` plus `ADMIN_PASSWORD`. The app creates
its own tables and initial administrator. A new production database has no demo
customers, materials, purchases, invoices, enquiries or tutors.

Use the database already created in hPanel. This application creates its tables
inside that database; it does not create a hosting database or database user.
Do not import the staging JSON database for a new production site.

## Domain and integrations

Before launching email, set `PUBLIC_BASE_URL` to the **current working HTTPS
Hostinger origin**, with no page path. Update it when the final domain is
connected. Verify the certificate and redirects before changing the setting.

Missing integrations stay unavailable:

- Blank Stripe keys keep checkout and billing actions unavailable. The app
  does not grant a test subscription in production.
- Blank `GOOGLE_CLIENT_ID` keeps Google sign-in unavailable. Email/password
  sign-in remains available.
- Missing SMTP settings keep outbound email unavailable. New customers can
  browse, but must verify their email before paying. Password recovery also
  needs working SMTP and `PUBLIC_BASE_URL`.

Configure the authorized `hello@igcselibrary.com` sender privately. Follow
[PASSWORD_RECOVERY.md](PASSWORD_RECOVERY.md) for email and recovery checks and
[STRIPE_PAYMENT_SETUP.md](STRIPE_PAYMENT_SETUP.md) for payment activation.

## Storage and recovery

MySQL holds accounts, hashed passwords, saved settings, sessions, purchases,
invoices and email queue records. Private uploaded files live under
`APP_DATA_DIR/uploads`. Choose a writable, durable server directory outside the
source checkout, `public_html`, `hbuilds` and deployment replacement folders.
Do not point it at a symbolic link.

Backups default to a 24-hour interval and retain seven completed recovery sets.
They include the database and uploads. Keep a second private copy outside the
hosting account and complete a restore exercise before launch.

The in-app scheduler runs while the application runs. Hostinger's managed app
limits do not guarantee continuous background workers. Confirm actual backup
timestamps, queued email processing and account maintenance on the deployed
service. Establish an independent recovery arrangement if the hosting plan
cannot provide the required schedule.

Read [STORAGE_BACKUPS.md](STORAGE_BACKUPS.md) before operating backups. The
offline commands require a stopped application and access to a Node.js command
line. Confirm that recovery procedure with Hostinger; the managed Web/Cloud
dashboard currently has no app Stop control and does not support npm commands
through SSH; confirm Node.js command-line access separately. Do not delete a live application's storage lock.

## Launch checklist

- [ ] Deploy with the settings above and enter the required private values.
- [ ] Confirm the app reports ready and `/api/status` responds successfully.
- [ ] Sign in to `/#/admin` with the configured administrator; confirm no demo
  customers or materials were imported.
- [ ] Enable maintenance while completing private setup and checking content.
- [ ] Upload a disposable PDF and photo. Restart and redeploy, then confirm
  the files, account and saved settings remain.
- [ ] Verify unauthorized visitors cannot read purchased PDFs or private tutor
  application files.
- [ ] Set the current HTTPS `PUBLIC_BASE_URL`; check desktop and mobile pages.
- [ ] Send verification and recovery emails from the real sender, confirm inbox
  delivery, and complete password reset and session revocation checks.
- [ ] Submit a tutor application and verify the owner notification, applicant
  acknowledgement and private file access. Review enquiry reply delivery.
- [ ] If enabling Google, register the current HTTPS origin and test sign-in
  plus linking an existing password account.
- [ ] Complete controlled Stripe test-mode checks, then follow the separate
  live-key, live-webhook and live-transaction checklist before selling.
- [ ] Check the first completed backup, keep an offsite copy, and prove the
  restore procedure with matching accounts, invoices and PDFs.
- [ ] Confirm who monitors runtime errors, failed email, backup age and Stripe
  webhook/payment failures.
- [ ] Review the public content and policies, then turn maintenance off.

The owner must review the contact details, business identity, resource rights,
prices, refund and cancellation terms, subscription wording where enabled,
privacy notice, tutor application consent, retention and account deletion
information. The seeded website text is a starting point for that review.

When connecting the final domain, update `PUBLIC_BASE_URL`, Google's authorized
origin, the Stripe live webhook endpoint, and provider/customer-facing website
details. Use one canonical hostname and confirm that any apex/`www` alias
redirects without starting a second app against the private directory. Restart
and repeat the affected email, Google and payment checks. Queued emails may
still contain the previous origin.

## Validation status

`npm run build` checks source syntax. `npm test` exercises disposable fixtures
and simulated integrations. Successful automated checks do not prove that the
actual hosting database, filesystem, sender mailbox, Google project, live Stripe
account or offsite restore procedure works.

Real hosting, email delivery, payment and recovery checks remain required
before commercial launch. This package does not deploy itself or activate
external services.

Official hosting instructions and service limits are linked in
[HOSTINGER_ENV.md](HOSTINGER_ENV.md).
