# IGCSE Library Functional Staging Guide

Last updated: 10 December 2026

## 1. What is implemented

The staging website now includes:

- Server-managed customer, tutor and administrator sign-in
- Visible mobile Sign in and Sign up buttons
- Persistent private account Profile details, with a Profile section in the Admin Dashboard
- Private tutor contact details in the owner editor, excluded from the public catalogue
- Live paid-period countdown and server-side expiry checks
- Actual uploaded-PDF pages on white backgrounds, with page navigation, zoom and printing
- Protected administrator routes and APIs
- Persistent plans, materials, customers, subscriptions and tuition enquiries
- Editable homepage text and persistent subject cards, including coming-soon subjects
- Working plan creation and editing
- Owner material management and a tutor dashboard for uploading and publishing their own PDFs
- Working enquiry status management
- Private tutor management and separate PDF-upload logins
- Public Be a tutor applications with private photos and PDF/DOC/DOCX CV uploads
- Owner application review, approval/decline and separate login creation
- Persistent application email queue and SMTP sending (credentials must be configured)
- Welcome and email verification for new email-and-password customers, with an
  editable template under Website Pages → Maintenance; final implementation and
  mailbox checks are still required
- Tuition enquiries sent to the library without selecting a named tutor
- Working customer subscription-access management
- Live subscription checks before each watermarked PDF page is returned
- Local staging subscription activation without payment
- Stripe test-mode Checkout, Customer Portal and webhook endpoints
- Activity records and calculated staging dashboard totals

This is a functional staging environment. It is not production infrastructure.

For the form, owner-review walkthrough and email settings, see
[`TUTOR_APPLICATION_SETUP.md`](./TUTOR_APPLICATION_SETUP.md). Email delivery
depends on the private SMTP settings. See
[`EMAIL_VERIFICATION.md`](./EMAIL_VERIFICATION.md) for welcome emails,
verification links and the editable template.

## 2. Start staging

Open Terminal and run:

```bash
cd /Users/daniel.raj/igcse-library
npm ci
npm start
```

Use Node.js 24 or newer. `npm ci` installs the PDF renderer and its canvas
dependency; run it once after copying the project or changing dependencies.
Do not omit optional dependencies. The supported minimum Node version is
22.13, but Node 24 is recommended for hosting.

Open:

```text
http://127.0.0.1:4173
```

If port 4173 is already occupied, stop the earlier website process or run:

```bash
PORT=4200 npm start
```

Then open `http://127.0.0.1:4200`.

## 3. Private staging credentials

Open this file privately, before sharing your screen:

```text
/Users/daniel.raj/igcse-library/.env
```

Read the initial customer login from `STAGING_CUSTOMER_EMAIL` and
`STAGING_CUSTOMER_PASSWORD`. Read the initial owner login from
`STAGING_ADMIN_EMAIL` and `STAGING_ADMIN_PASSWORD`. The sign-in fields are
blank; enter the details yourself.

Do not share `.env`, copy its values into guides or show it during KT. If an
account's password has already changed, use its new password instead.

Open the administrator area at:

```text
http://127.0.0.1:4173/#/admin
```

Before sharing a hosted staging website, sign in and select your name →
**Change password**. This works for customer, tutor and administrator accounts.
Enter the current password, then enter and confirm a different new password of
15–128 characters. Other signed-in devices are signed out after saving.

Seed-password environment settings apply to new staging databases; changing them
does not replace a password already saved in an existing database. Email-based
forgot-password recovery is still a separate production requirement.

## 4. Staging data

The server creates its data file automatically:

```text
/Users/daniel.raj/igcse-library/data/staging-db.json
```

Private uploaded PDF source files are stored in:

```text
/Users/daniel.raj/igcse-library/storage/materials
```

These files are excluded from Git.

The JSON database supports a single staging server. Use a managed database and
durable session store before production or multi-server deployment.

## 5. Reset staging

Stop the server, then run:

```bash
npm run reset:staging
```

This archives the current staging database instead of deleting it. The next
`npm start` creates fresh seed data using the initial credentials in `.env`.
This replaces the active staging data with a fresh database; use it only for
disposable test data. Do not reset the database to change an existing password.

## 6. Administrator workflow

Sign in through the Admin Dashboard.

Choose **Website Pages** for Homepage, About, Contact and FAQs,
Policies and terms, Online Tuition and Maintenance. These page editors are
grouped together; materials, pricing, accounts and reporting remain separate.
See `WEBSITE_PAGES_GUIDE.md` for page editing and saving.

### Website Pages → Maintenance → Email Templates

Maintenance contains **Maintenance Page** and **Email Templates** tabs.
Maintenance Page opens first. Switching between them preserves drafts; it does
not save changes.

Edit the welcome and resent email subjects, greeting, message, button text,
footer and support email. Use `{name}` only in the greeting, message or footer.
The verification link and 24-hour expiry notice are included automatically.

**Preview email** and **Send test email** use the current draft and cannot
verify an account. Test mail goes only to the signed-in admin's saved email.
**Restore default** changes the draft; select **Save email template** to keep
it. Saved changes affect future emails; queued emails keep their original
wording. This editor does not turn maintenance on or change its timer.

New email-and-password customers can browse but must verify before paying.
Existing accounts keep their access without being falsely marked verified.
New Gmail and Google Workspace accounts receive a separate Google welcome email
without another verification step. Returning Google sign-ins do not create a
new welcome. The template editor lets admins edit and test either email type.
See `EMAIL_VERIFICATION.md` for Google sign-in rules, resend limits, private
settings and delivery checks.

### Website Pages → Homepage

- Edit the main headline and introduction
- Edit the subject section heading and introduction
- Add a subject, description and icon or symbol
- Set its availability to Available now or Coming soon
- Show or hide its homepage card
- Use the up/down arrows to change the card order

Select **Save homepage** to publish text changes to staging. Select
**Add subject** or a subject's **Edit** button to manage its card. New subjects
start hidden and marked Coming soon; tick **Show on homepage** when ready to
announce one. Use **View homepage** to check the result.

Coming-soon cards display a badge and do not link to materials. Available cards
open the material catalogue filtered by subject name. Use the same subject name
in **Materials**. Renaming a card does not rename existing material records.

Hiding a card removes it from the homepage, not from the material catalogue.
Unpublish materials separately if they should no longer be accessible. Hiding
every subject also hides the homepage subject section.

Changes are saved in the staging database and survive a server restart. Existing
staging databases receive these new settings automatically without losing
accounts, materials or subscriptions. No reset is required.

### Plans & Pricing

Open **Admin Dashboard → Plans & Pricing** and choose a tab:

- **Subscription:** enable or disable new subscription sales with **Enable
  subscriptions → Save sales options**. Set the annual discount with
  **Save annual discount**. Select **Create plan** or a plan's **Edit plan** button
  to change its name, coverage, monthly price, feature list, featured status or
  publication setting, then select **Save plan**. Annual prices are calculated
  from the monthly price and annual discount.
- **Individual Pricing:** select **Edit chapter** to change a chapter's one-time
  price, **Allow individual purchase** setting or optional PDF, then select
  **Save chapter**. Use **Remove PDF** to remove its PDF after confirmation.

Each setting has its own Save button. Switching tabs does not save changes.
Subscription settings and individual chapter prices remain separate.
See `CHAPTER_PURCHASES.md` for chapter pricing, PDF controls and the customer flow.

### Tutors

1. Select **Tutors** in the Admin Dashboard.
2. Select **Add tutor**, enter the name, role and optional subjects.
3. Enter optional private Email, Date of birth, Address and Mobile number.
4. Select **Save tutor**. Use **Edit** to update these details later.
5. Select **Create tutor login** separately if the tutor needs PDF-upload access.

These are private staff records, not public biographies. There is no public tutor
page, homepage tutor section, publishing switch or tutor selection in the enquiry
form. The public catalogue contains no tutor records. Requests go to the library
even when the private tutor list is empty.

Changes persist across restarts and require no database reset. Saving tutor
details alone does not grant sign-in access.

### Give an additional tutor a login

1. Save the tutor's private details first.
2. In **Tutors**, select **Create tutor login** beside their name.
3. Enter a unique sign-in email and an initial password of 15–128 characters.
4. Give these details privately to that tutor. Ask them to change the initial
   password after signing in.
5. The tutor uses the regular **Sign in** button and opens **Tutor dashboard**.

The owner uses the existing owner account, so no second login is needed.
Creating a login does not display the tutor publicly. Tutors can manage only materials they
created; they cannot use owner APIs, customer records or payment controls.

### Tutor upload workflow

1. Sign in with the tutor's existing email and password.
2. Open **Tutor dashboard → Add material**.
3. Enter the title, key stage, year, subject, type and topic.
4. Choose an unlocked PDF up to 8 MB and 100 pages.
5. Tick **Published** when the material is ready, then save it.
6. Use **Edit** to change details, replace the PDF or unpublish the material.

The owner can edit all materials in **Admin Dashboard → Materials**. No tutor
login is created automatically during installation.

### Profile and customer dashboard

Customers open **My Library → Profile → View and edit profile**, or select
their name in the header and then **Profile**. The owner opens
**Admin Dashboard → Profile**. All authenticated roles use `/api/account/profile`
and `#/profile`. Tutors also reach Profile from **Tutor dashboard** and receive
no owner access.

The form saves Name, Date of birth, Mobile number and Address. The address label
is **Billing address** for customers and **Address** for staff. Email is shown
read-only; changing sign-in credentials is not part of this form. Birth date,
address and phone are optional. Saved customer billing addresses are not synced
to Stripe. Existing credentials and subscriptions are preserved.

Personal details are stored in the private staging JSON database with the account.
The owner can see customer details through the protected administrator API.
Keep that database private and backed up, and approve the site's privacy policy
before collecting real customer details.

The customer subscription card shows a live days/hours/minutes/seconds countdown
to `currentPeriodEnd`. Automatic renewal is explained separately; scheduled
cancellation does not remove access before that date. Material access stops at
expiry, including on the server. Customers without an active plan retain Profile.

The viewer shows the actual uploaded PDF, including its diagrams and layout.
Use **Previous**, **Next** or the page number to navigate, **−/+** to zoom from
75% to 300%, and **Fit** to restore the width. On small screens, scroll within
the page when zoomed. Extracted PDF text is available to screen readers; scanned
PDFs remain images and do not gain OCR.

**Print** prepares every page, then opens the browser print window. Large PDFs
take longer to prepare. Use this button rather than the browser's own Print
command. Every displayed and printed page includes the customer email and
**Redistribution prohibited** in a footer below the original page. There is no
**Printing prohibited** notice. Keyboard users can close with Escape and tab
within the dialog. There are no download, save or open-original controls.

Original PDFs remain private. The server converts their pages to personalised
images and checks the customer's role, subscription expiry, plan coverage and
publication status before serving metadata or each page, and again after
rendering. Expired subscriptions cannot request another page or prepare a new
print job. Previously displayed or saved pages cannot be taken back.

Browsers may offer **Save as PDF**, screenshots or image saving. A normal
website cannot guarantee physical-printing-only access. The watermark and
licence terms discourage redistribution; this is not DRM.

### Materials

- Create or edit catalogue records
- Set key stage, year, subject, type and topic
- Upload an unlocked PDF up to 8 MB and 100 pages
- Select **Remove PDF**, then confirm, to return its status to **PDF not uploaded**
- Publish or unpublish the material

New published materials require a PDF. Existing example records and earlier
entered text remain saved, but the viewer never substitutes that text for a
PDF. Attach real PDFs to existing catalogue records before demonstrating them.
Records without a PDF show **PDF not uploaded yet** in My Library.

The server does not expose original PDFs through a public route. Only eligible
customers receive personalised images of the actual PDF pages. Replacing a PDF
keeps the previous private file for recovery; old files are not automatically
deleted. Back up both the JSON database and the `storage/materials` folder.

Owners can remove any material's PDF. Tutors can remove only their own uploaded
PDFs. The confirmation keeps the material's title, details and publication setting.
After removal, customers cannot request its PDF pages; upload another PDF to
restore viewing. Pages already displayed or saved cannot be taken back.

Removal moves the PDF into the private `storage/materials/.removed` folder for
recovery rather than permanently erasing it. This folder remains private and
uses storage space. The filename starts with the material ID. An operator with
server-file access can recover it by uploading that file again through the
material editor; there is no public recovery or download link.

### Customers

- View registered staging customers
- View their current plan and access status
- Assign a monthly or annual plan
- Set access to active, past due or cancelled

### Enquiries

- View enquiries submitted through the public tutor form
- See the subject, year group, preferred times and contact details
- Move each enquiry through New, Contacted, Matched and Closed

The public form sends requests to the library without naming or selecting a
tutor. It stays available when no tutors have been added. Old tutor-selection
parameters do not assign or expose staff details.

### Overview

- View active subscriptions
- View calculated monthly recurring revenue
- View published material count
- View open enquiries
- Review recent staging activity

## 7. Stripe test mode

The official Stripe SDK supports hosted sandbox Checkout. The no-payment demo
route is disabled in this project's `.env`; it is also disabled whenever Stripe
is configured and in production.

To enable Stripe test checkout:

1. Open the existing private `.env`. On a fresh project copy without it, copy
   `.env.example` and fill the four staging account fields privately.
   Do not overwrite an existing `.env`.
2. Replace the Stripe publishable and secret placeholders with sandbox keys.
3. Follow `STRIPE_SANDBOX_QUICKSTART.md` to run the Stripe CLI webhook listener.
4. Copy the listener's signing secret into `.env` and restart the server.
5. For hosted staging, configure an HTTPS webhook endpoint instead:

   ```text
   https://your-staging-domain/api/webhooks/stripe
   ```

6. Add that endpoint's webhook signing secret to `.env`.
7. Set `PUBLIC_BASE_URL` to the staging HTTPS address.
8. Restart the staging server.

When all three sandbox settings are valid, checkout redirects customers to
Stripe-hosted Checkout. Prices come from the private saved plans; no Price IDs
are required. Access is saved only after verified webhook confirmation.

Never add live Stripe keys to staging.

## 8. Environment settings

The server and staging-reset script read `.env` automatically. Host-supplied
environment settings take priority. The local file has owner-only permissions
and is excluded from Git, including `.env.*` copies. `.env.example` is a blank,
shareable template. The website blocks browser requests for `.env` files.

Available settings include:

```text
HOST
PORT
PUBLIC_BASE_URL
COOKIE_SECURE
STAGING_ADMIN_EMAIL
STAGING_ADMIN_PASSWORD
STAGING_CUSTOMER_EMAIL
STAGING_CUSTOMER_PASSWORD
STAGING_ALLOW_TEST_ACTIVATION
STAGING_DB_PATH
STAGING_STORAGE_PATH
STRIPE_SECRET_KEY
STRIPE_PUBLISHABLE_KEY
STRIPE_WEBHOOK_SECRET
SMTP_HOST
SMTP_PORT
SMTP_USER
SMTP_PASSWORD
MAIL_FROM
```

Credential settings apply only when a fresh staging database is created.
They do not overwrite existing account passwords or keep a copy of later
password changes. Use **Change password** for an existing account; do not reset
its data.

Use `.env` for server secrets such as Stripe keys, not customer records.
Account passwords remain hashed in the private JSON database; personal details
and uploaded PDFs stay in their existing private storage. No Stripe credentials
have been supplied, so those fields are empty. Restart after adding them.

Keep `.env` out of shared folders, screenshots and public hosting folders.
For hosting, enter secrets in the host's protected environment-settings panel.
The local file is not encrypted, and other software running as your user can
read it. Change previously shared staging passwords before hosting.

For hosted staging, use:

```text
HOST=0.0.0.0
COOKIE_SECURE=true
PUBLIC_BASE_URL=https://your-staging-domain
STAGING_ALLOW_TEST_ACTIVATION=false
```

Keep local activation enabled only when the test team needs to verify
subscription access without Stripe.

## 9. Verification

Run:

```bash
npm run check
npm test
```

The automated tests verify protected admin access, customer login, server-side
material access, subscription activation, saved enquiries, plan editing,
material creation, homepage editing, subject visibility and ordering, private
tutor editing, tutor-record privacy, central enquiries,
and migration of existing staging data without losing accounts or content.
Password-change checks also cover both account types, current-password
verification, matching confirmation, saved hashes, rejection of old passwords,
renewed sessions, other-device sign-out and failed-attempt limiting.
Profile tests cover customers, owner and tutor roles, validation, persistence,
identity-field tampering, cross-site requests and public/private tutor separation.
Expiry tests cover active, trial, past-due and cancelled records.
PDF tests cover genuine multi-page rendering, invalid-file rejection,
personalised watermarks, private-path protection, tutor logins, upload ownership,
PDF replacement and removal, private recovery, failed-save rollback, plan
coverage, publication and expiry. Private-settings tests cover host precedence,
seed validation, unchanged existing accounts, blocked `.env` requests and blank
sign-in fields. Browser checks used an
isolated test database and a real 14-page PDF; they did not add sample documents
to the real catalogue. The in-app browser prepared all print pages, but physical
printer output and each supported browser's print preview still need user testing.

Email verification tests use a fake sender and send no real emails.
Run `npm test` and `npm run build` under Node.js 24 before deploying.
Test the welcome email in a real mailbox before deployment. A successful test send means provider acceptance,
not guaranteed inbox delivery. Follow `EMAIL_VERIFICATION.md`.

## 10. Remaining production work

Before production:

- Replace the JSON data file with a managed database
- Replace in-memory sessions with a durable session service
- Confirm email verification and real mailbox delivery; finish password-reset delivery
- Move private source files to protected cloud object storage
- Complete live Stripe onboarding and reconciliation
- Add backups, monitoring, rate limiting and security alerts
- Complete legal, privacy, refund and cancellation policy review
- Complete accessibility, browser, load and penetration testing
- Replace staging credentials and disable local subscription activation
