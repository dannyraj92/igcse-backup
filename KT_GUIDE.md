# IGCSE Library Website

## Knowledge Transfer and End-User Demonstration Guide

This guide explains how to start, navigate, demonstrate and reset the functional
IGCSE Library staging website.

### Current sales mode: individual purchases first

Customers now see **Buy materials** instead of Plans. They can filter by year
and subject, read a sample and make a one-time purchase. New subscription offers
and the annual savings banner are hidden.

The owner can restore subscriptions under **Admin Dashboard → Plans & Pricing
→ Subscription → Enable subscriptions → Save sales options**. The
**Subscription** tab also contains monthly prices and the annual discount.
Chapter prices and PDF controls are under **Plans & Pricing → Individual Pricing**.

Existing subscriptions, renewals, paid access, customer accounts, purchases and
invoices stay unchanged. Earlier Stripe checkout links may still complete;
turning this setting off does not cancel them. Existing subscribers can still
manage their billing. No new `.env` setting is needed.

Subscription demonstrations elsewhere in this guide apply only after enabling
subscriptions. See `CHAPTER_PURCHASES.md` for the current buying flow and the
restore point for this change.

## 1. Project location

All website files are stored here:

```text
/Users/daniel.raj/igcse-library
```

### File list

| File | Purpose |
|---|---|
| `index.html` | Main page loaded by the browser |
| `styles.css` | Colours, typography, page layouts, mobile design and responsive behaviour |
| `app.js` | Website content, page navigation and interactive demonstrations |
| `server.js` | Small local server used to run the website |
| `config.js` | Loads private settings without overriding host settings |
| `invoices.js` | Saves private paid-invoice snapshots and lists each customer's invoice history |
| `commissions.js` | Independent, owner-managed teacher commission calculations, reports and CSV export |
| `COMMISSION_GUIDE.md` | Teacher codes, preparation fees, accounting packages, sales entry and reporting instructions |
| `stripe-payments.js` | Stripe-hosted checkout, verified payment notifications and paid-invoice history |
| `scripts/remove-tutor-identity.js` | Targeted identity cleanup that preserves logins and account roles |
| `pdf-service.js` | Reads private PDFs and renders watermarked page images on the server |
| `pdf-viewer.js` | Customer page navigation, zoom and complete-document printing |
| `tutor-applications.js` | Application fields, photo/CV validation and private upload storage |
| `email-service.js` | Private email queue and SMTP sender for applications, replies and signup verification |
| `email-verification.js` | Single-use signup links, resend limits, template settings and admin test emails |
| `signup-email.js` | Validates and renders the welcome/verification email |
| `EMAIL_VERIFICATION.md` | Email setup, customer verification flow and template editing instructions |
| `package.json` | Project information and start/check commands |
| `package-lock.json` | Exact installed dependency versions |
| `README.md` | Short setup instructions |
| `KT_GUIDE.md` | This knowledge-transfer guide |
| `STAGING_SETUP.md` | Functional staging setup, private login instructions, data and environment guide |
| `STRIPE_PAYMENT_SETUP.md` | Production Stripe payment and recurring-subscription setup |
| `TUTOR_APPLICATION_SETUP.md` | Be a tutor form, private owner review, file storage and email setup |
| `.env.example` | Safe template for staging and Stripe test settings |
| `.env` | Private server settings and initial credentials; never share this file |
| `tests/staging.test.js` | Automated staging API test |
| `tests/annual-discount.test.js` | Annual discount calculation, owner-only settings, migration and display tests |
| `tests/material-subjects.test.js` | KS3/KS4 subject lists, draft saves, codes, migration and filtering tests |
| `tests/pdf.test.js` | Actual PDF rendering, tutor ownership and subscription-access tests |
| `tests/env.test.js` | Private-settings, browser-access and account-preservation tests |
| `tests/tutor-removal.test.js` | Removed public tutor pages and identity cleanup without account loss |
| `tests/tutor-applications.test.js` | Application mapping, upload privacy, approval and email tests |

The website uses plain HTML, CSS and JavaScript. PDF.js and its canvas dependency
render uploaded PDFs on the server. The PDF test fixture is for testing only,
not a learning material in the real catalogue.

### New KT flow: Be a tutor

1. Select **Online Tuition → Be a tutor**, or the footer's **Be a tutor** link.
2. Show the name, email, phone, qualifications and experience fields.
3. Select subjects and year groups. Upload a JPG/PNG photo and PDF/DOC/DOCX CV.
4. Submit and show the thank-you message and application reference.
5. Sign in as the owner and open **Tutor applications → View application**.
6. Show the private photo, CV, contact details and email statuses.
7. Approve or decline. Approval alone does not create a login or a public profile.
8. If approved, open **Tutors → Create tutor login** to grant upload access.

Use a separate staging copy and fake application details for KT. Do not submit
demo applicants into the normal website database. No real application emails
are sent until the private SMTP settings are configured. Queued emails are
processed after configuration and restart. The setup and testing checklist is
in [`TUTOR_APPLICATION_SETUP.md`](./TUTOR_APPLICATION_SETUP.md).

## 2. Start the website

### Requirements

- A computer with Node.js 24 or newer installed
- A modern browser such as Chrome, Edge, Firefox or Safari

### Start from Terminal

Open Terminal and run:

```bash
cd /Users/daniel.raj/igcse-library
npm ci
npm start
```

Run `npm ci` once after copying the project, and again when its dependencies
change. Keep optional dependencies enabled: they include the PDF canvas
renderer. Node 22.13 is the minimum supported version; Node 24 is recommended.

When Terminal displays the following message, the website is ready:

```text
IGCSE Library staging is running at http://127.0.0.1:4173
```

Open this address in a browser:

```text
http://127.0.0.1:4173
```

Keep the Terminal window open during the demonstration. Closing it stops the
website.

### Stop the website

Return to the Terminal window and press:

```text
Control + C
```

## 3. Private demonstration credentials

Before sharing your screen, open the private file:

```text
/Users/daniel.raj/igcse-library/.env
```

This guide names the settings but does not include their secret values.
Never share `.env` with end users or show it during KT. Sign-in fields are
blank; enter your login privately.

### Subscriber account

Use this account for the full subscriber journey:

| Field | Where to find it |
|---|---|
| Email | `.env` → `STAGING_CUSTOMER_EMAIL` |
| Initial password | `.env` → `STAGING_CUSTOMER_PASSWORD` |
| Displayed customer name | Amina Rahman |

The staging server validates this account and stores its session on the server.
New customer accounts require passwords of 15–128 characters.

### Staging checkout

Add the three sandbox settings using `STRIPE_SANDBOX_QUICKSTART.md`, then select
**Test Stripe checkout**. Enter the test card on Stripe's hosted page. The
no-payment demo shortcut is disabled in the private `.env`; placeholder keys do
not enable checkout.

### Admin Dashboard

The Admin Dashboard is not linked in the public footer. Open the owner sign-in at:

```text
http://127.0.0.1:4173/#/admin
```

Sign in with:

| Field | Where to find it |
|---|---|
| Email | `.env` → `STAGING_ADMIN_EMAIL` |
| Initial password | `.env` → `STAGING_ADMIN_PASSWORD` |

Change this password before sharing a hosted staging website.

### Change your password — customers and owner

1. Sign in to your customer or owner account.
2. Select your name at the top of the website.
3. Select **Change password**.
4. Enter your current password, a new password and the same new password again.
   The new password must be different and contain 15–128 characters.
5. Select **Save new password**. A confirmation appears on the page.

You stay signed in on this browser. Other signed-in devices must sign in again
with the new password. Your email, subscription, materials and dashboard access
do not change.

The settings in `.env` contain initial staging credentials. They apply only
when creating a new database and do not change existing accounts. After you
change your password, use the new one; neither `.env` nor this guide records
later password changes. Use a separate
test customer if you want to demonstrate password changes during KT without
changing the shared test account.

This works for signed-in users who know their current password. It does not
replace **Forgot password?**; email-based recovery is still not connected in
staging. Five incorrect current-password attempts temporarily block password
changes for 15 minutes. This limit is stored in memory in the staging server.

### What stays private

The `.env` file holds server configuration and secrets such as Stripe keys.
Those Stripe fields are blank until you add your keys privately. The server
reads `.env` automatically; host settings take priority. Restart the server
after editing it.

`.env` has owner-only file permissions, is excluded from Git and cannot be
opened through this website. It is not encrypted. Keep it out of shared folders
and public hosting folders, and use your host's protected settings when hosting.

Customer and tutor passwords stay hashed in
`/Users/daniel.raj/igcse-library/data/staging-db.json`, alongside private account
details. Uploaded PDFs stay in
`/Users/daniel.raj/igcse-library/storage/materials`. Do not move these records
into `.env`.

On a fresh copy without `.env`, copy `.env.example` and fill the four account
settings privately before creating a new staging database. Do not overwrite
an existing `.env`. Change previously shared staging passwords before hosting.

## 4. Main navigation

### Desktop

The main menu appears across the top of the page:

- **Home**
- **IGCSE Materials**
- **Online Tuition**
- **Plans**
- **Search**
- **Sign in** or **My Library**

### Phone or narrow screen

Select the menu button in the top-right corner to display the navigation links.
When signed out, **Sign in** and **Sign up** also stay visible in the phone header.

### IGCSE Materials menu

This menu contains:

- KS3: Years 7–9
- KS4: Years 10–11
- Year 11 Trial Papers

### Online Tuition menu

This menu contains:

- Mathematics
- Additional Mathematics
- Physics
- Science
- Request a Tutor

### Footer

The footer provides links to:

- Learning materials
- Trial Papers
- Subscription plans
- Tuition subjects
- About
- Contact and FAQs
- Policies and terms
- Admin Dashboard

## 5. Complete end-user KT script

Allow approximately 45–60 minutes for the full demonstration.

## Part A: Homepage and public navigation

### Demonstrate

1. Open the homepage.
2. Explain the three main customer journeys:
   - Browse learning materials
   - Explore Year 11 Trial Papers
   - Request a tutor
3. Show the subject cards:
   - Mathematics
   - Additional Mathematics
   - Physics
   - Science
4. Show the separate KS3 and KS4 pathways.
5. Scroll to the featured Trial Papers section.
6. Resize the browser or open the page on a phone to show the responsive menu.

### Key message

Families can understand the available services and browse the catalogue before
creating an account.

## Part B: Learning-material catalogue

### Demonstrate

1. Select **Browse materials**.
2. Enter a title or topic in the search box, such as:

   ```text
   algebra
   ```

3. Filter the list by:
   - Key stage
   - Year group
   - Subject
4. Select **View details** on a resource.
5. Point out:
   - Year group
   - Subject
   - Resource type
   - Topic
   - Whether answers are included
6. Select **Clear filters** to restore the complete catalogue.

### Key message

The catalogue helps customers find a suitable resource before buying a plan.
Documents remain locked until the account has an active subscription.

## Part C: Year 11 Trial Papers

### Demonstrate

1. Open **IGCSE Materials**.
2. Select **Year 11 Trial Papers**.
3. Open a Trial Paper's details.
4. Show the available paper information:
   - Subject
   - Syllabus code
   - Exam session
   - Paper and set number
   - Calculator status
   - Mark scheme or worked solutions
5. Explain that Trial Papers are included in the KS4 and Complete plans.

### Key message

The same paper can appear in the Trial Papers, KS4 and Year 11 catalogue views
without creating duplicate files.

## Part D: Tuition journey

### Demonstrate a subject page

1. Open **Online Tuition**.
2. Choose a subject, such as **Additional Mathematics**.
3. Show:
   - How to enquire about subject coverage and availability
   - Information the parent or adult contact should provide
   - A request button that sends enquiries to the library
4. Select **Request Additional Mathematics tuition**.
5. Confirm that the subject is already selected in the form.

The website has no public tutor biography page or tutor cards. Visitors send
requests directly to the library. The form does not name or require a specific
tutor. Subject coverage and availability are confirmed after the enquiry.

### Complete the request form

Use sample information such as:

| Field | Sample value |
|---|---|
| Contact name | Nur Aisyah |
| Email | `aisyah@example.com` |
| Phone | Optional |
| Student year | Year 11 |
| Subject | Additional Mathematics |
| Preferred time | Tuesdays after 6pm |
| Notes | Preparing for the May/June examination |

Select **Send tutor request**.

### Expected result

The website displays a confirmation page. In production, the system would also
email the request to the business inbox and send a confirmation to the customer.

## Part E: Plans and subscription checkout

### Compare the plans

1. Select **Plans**.
2. Switch between:
   - Monthly
   - Annual
3. Explain that annual billing shows the yearly saving.
4. Compare:
   - KS3 Library
   - KS4 IGCSE
   - Complete Library

### Recommended demonstration

1. Select **Annual**.
2. Select **Choose KS4 IGCSE**.
3. The website sends the customer to sign-in before checkout.
4. Sign in with the customer's current credentials. The initial settings are
   listed in section 3; retrieve them from `.env` before sharing your screen.

5. Confirm that the website returns to the selected KS4 annual checkout.
6. Review:
   - Plan name
   - Covered years
   - Billing frequency
   - Amount due
   - Renewal terms
7. Confirm that the page is labelled **Local staging mode** or
   **Stripe test mode**.
8. Select **Activate staging plan**. If Stripe test mode is configured, select
   **Continue to Stripe** and complete the hosted test checkout.

### Expected result

The website confirms that the library is open. The KS4 annual plan appears in
the subscriber's account.

### Return to Plans after subscribing

1. Open **Plans** while signed in as the customer.
2. Check the **Your current plan** label, billing frequency and renewal date.
3. Select **Open My Library** to use the subscribed materials.
4. Select **Manage subscription** to open Stripe's billing page for payment
   details and cancellation. Plan upgrades and downgrades are not implemented.

The customer cannot start a second subscription while one is ongoing, even
by editing a checkout link. Failed renewals and subscriptions scheduled to
cancel also block another purchase. A failed renewal does not extend access
to unpaid materials.

An unfinished checkout offers **Continue checkout** and **Cancel checkout**.
Continuing reuses the existing Stripe checkout. Cancelling closes that checkout
before another plan can be selected. A completed checkout awaiting payment
confirmation shows a message asking the customer not to pay again.

Once a Stripe subscription is fully cancelled or marked incomplete-expired,
and no paid access or unfinished checkout remains, the customer can select a
new plan. Subscription checks that fail keep purchase buttons unavailable.

Checkout attempts are stored in the private `data/staging-db.json` database
alongside accounts and subscriptions. They never grant access or create paid
invoices. Only verified Stripe payment notifications do that. This JSON-backed
server is designed to run as one Node.js process; running multiple server
instances requires a shared transactional database and distributed checkout lock.

Files updated for current-plan display and duplicate-payment protection:

- `app.js`: subscription status, current-plan labels and checkout actions.
- `styles.css`: responsive status panel and current-plan highlighting.
- `server.js`: customer-only checks, checkout locks and private attempt storage.
- `stripe-payments.js`: Stripe subscription checks, checkout reuse and cancellation.
- `tests/stripe.test.js`: subscription, payment-race and customer-isolation checks.
- `KT_GUIDE.md`: these demonstration instructions.
- `data/staging-db.json`: added an empty `checkoutAttempts` array. Existing records
  and private environment settings were preserved.

### Key message

The website preserves the selected plan and billing frequency when sign-in
interrupts checkout.

## Part F: My Library and document viewer

### Demonstrate

1. Select **Open My Library** after checkout.
2. Show:
   - Active plan
   - Covered years
   - Monthly or annual billing
   - Next payment date
   - Live countdown showing days, hours, minutes and seconds left in the paid period
     (the plan renews automatically unless renewal has been cancelled)
3. Explain that **Your materials** contains full documents included in the
   customer's plan. **Sample materials** shows page 1 and the top half of page 2
   from other year groups. The rest stays blurred.
4. Select **Open in viewer** on a resource.
5. Demonstrate:
   - Online page viewing
   - A white reading page with dark text
   - **Previous**, **Next** and page-number entry
   - **Zoom in** and **Zoom out** in the dedicated zoom bar, from 75% to 300%
   - The percentage between the buttons shows the current zoom level
   - **Fit page** to restore the page width (100%)
   - Scroll inside the viewer while the controls stay visible
   - **Print**, which prepares all permitted PDF pages before opening the print window
   - Customer email watermark
   - No download control
6. Close the viewer.

The same labelled zoom controls appear in full documents and sample materials,
on phones and desktop computers. Zoom applies to all pages in a scrolling sample.
Use the viewer's horizontal scrollbar or swipe sideways to read an enlarged page.
Zoom does not unlock blurred content and does not change the printed page size.

The watermark keeps the customer email and **Redistribution prohibited**.
There is no printing-permission/prohibition wording in the watermark.
Expired subscriptions return to sample-only access. Customers can still view their
Profile, invoices and sample pages, and choose another plan. Materials without an uploaded PDF show
**PDF not uploaded yet**. Upload a real PDF first; the viewer never uses
separately entered text or a sample worksheet.

### Demonstrate public samples and subscription tiers

1. Sign out and open **Browse materials**.
2. Select **View sample** on a material with an uploaded PDF.
3. Confirm the viewer shows **Sample preview**, page 1 and the top half of
   page 2 clearly. No sign-in or separate sample upload is needed.
4. Scroll through the whole document. The bottom half of page 2 and every later
   page stay blurred and show **Subscribe to view the whole document** with a
   **View plans** button. Previous, Next and page-number entry work for every
   page, but do not unlock blurred content.
5. **Print sample** prepares page 1 and the already-blurred page 2 only.
   A one-page PDF prints just its one page. Printing does not reveal locked text.
6. Repeat while signed in with each active plan:

| Customer | KS3 PDFs | KS4 PDFs |
|---|---|---|
| Visitor, unpaid or expired customer | 1½ readable pages; rest blurred | 1½ readable pages; rest blurred |
| KS3 Library subscriber | Full document | 1½ readable pages; rest blurred |
| KS4 IGCSE subscriber | 1½ readable pages; rest blurred | Full document |
| Complete Library subscriber | Full document | Full document |

Complete Library is the combined KS3/KS4 collection, not a separate PDF copy.
The material's stage controls access wherever that material appears.
A one-page PDF is entirely visible as a sample. A two-page PDF still has the
bottom half of page 2 blurred. Unpublished materials and removed or missing PDFs
have no public sample.

For signed-in customers, samples retain their email watermark plus a
**Sample preview** label. Anonymous samples use **Sample preview** without an
email address. All pages keep **Redistribution prohibited**.

Files updated for sample previews:

- `server.js`: full-versus-sample access checks on every PDF request.
- `pdf-service.js`: server-side blurred pixels, hidden-text filtering and sample watermark.
- `pdf-viewer.js`: continuous sample scrolling, lazy loading, print limits and access changes.
- `app.js`: sample buttons, viewer notices and dashboard samples.
- `styles.css`: responsive sample notice and material actions.
- `tests/pdf.test.js`: tier rules, short PDFs, URL bypasses and access rechecks.
- `tests/pdf-viewer.test.js`: sample navigation and print limits.
- `tests/helpers/pdf-fixture.js`: original PDFs used only for isolated tests.
- `KT_GUIDE.md`: these demonstration instructions.

### Important production note

The server checks the customer's active plan, expiry and the material's
publication status before serving PDF metadata or each page, and again after
rendering. Without full access, page 2 is readable only above its midpoint.
Every later page is served as a heavily reduced, server-blurred preview with
no document text. Page 2's hidden text is also removed from the response,
including the screen-reader text. Changing a URL or sending a different plan
or customer ID does not bypass this check. Removing the viewer's message or
changing CSS cannot restore the original locked pixels.
Customers receive personalised images of the actual PDF pages. The blur is
already part of these images; it is not a browser-only visual effect.
Uploaded originals stay in private storage and have no public download route.
Checks also apply while preparing a print job. Pages already displayed or saved
cannot be taken back after expiry.
Long samples load pages as they enter view and release distant images to limit
memory use on phones. Subscribers with the matching plan keep the existing full
viewer and full-document printing.

Standard browser print windows often include a **Save as PDF** option. A normal
web application cannot reliably allow physical printing while preventing that
option. Screenshots and saving rendered page images are also possible. Use
visible customer watermarks and clear licence terms to discourage
redistribution. If the business requires stricter control, the production design
needs a specialised print service or another controlled delivery method.

## Part G: Account controls

### Google registration, sign-in and account linking

Google sign-in is available on the customer **Sign in** and **Create account**
pages. Email/password sign-in remains available. Owner and tutor accounts
continue to use their existing password sign-in; this feature does not grant
owner or tutor access.

For local Google testing, open `http://localhost:4173/#/signin`. The local site
redirects page visits from `127.0.0.1:4173` to `localhost:4173`, and
`PUBLIC_BASE_URL` uses the same address so Stripe returns to the same cookie
host. A server restart or hostname change requires signing in again.

**New customer**

1. Select **Continue with Google**, then choose a Google account.
2. Google asks the customer to approve sign-in if needed.
3. The website creates one customer account after verifying Google's signed
   response on the server. It never receives the Google password.
4. Complete the remaining details in **Profile**: date of birth, billing
   address and mobile number.
5. Sign out, then use **Continue with Google** to return to the same account.

An account created through Google has no website password. It uses Google
sign-in, and changes to its Google password are managed in the Google account.
The site does not invent a password or email one to the customer.

**Existing customer**

Customers whose accounts already use Google can continue signing in with
**Continue with Google**. Customers who registered with a website password
continue using their email and password.

Profile no longer includes the Google linking section. Matching email
addresses alone never merge accounts or change their sign-in method.
Existing Google connections, purchases and invoices remain unchanged.

**Private settings and Google Console**

- `GOOGLE_CLIENT_ID` is in the ignored root `.env`; `.env.example` has an empty
  placeholder. The Client ID is a public identifier and must be provided to
  the browser. No Google Client Secret is required for this popup/ID-token flow.
- The Google Cloud project uses **External** audience. For local development,
  add `http://localhost` and `http://localhost:4173` as authorised JavaScript
  origins. The popup flow needs no authorised redirect URI.
- Request only basic sign-in information (`openid`, `email`, `profile`).
  The website does not request Gmail, Drive, contacts or payment information.
- Before launch, create separate production credentials with the actual HTTPS
  website origin(s), publish the app as appropriate and configure branding,
  support email and public privacy-policy details. Follow any verification
  requirements Google displays. Set `NODE_ENV=production`, the production
  `PUBLIC_BASE_URL` to the same HTTPS address and `COOKIE_SECURE=true`, then
  restart. Production Google sign-in rejects HTTP requests.
- An internet connection is required. Browser extensions, popup restrictions
  or Google Workspace policies can interfere. Email/password sign-in remains
  available for accounts that already have a website password.

The official Google Node SDK checks the token's signature, audience, issuer
and expiry. The site also requires a verified email and a short-lived,
single-use browser-bound nonce, checks the request's origin, limits attempts,
and rechecks the signed-in account after verification. Tokens and Google
passwords are never saved in local storage, the database or logs. The private
account stores only the Google account identifier, its linking email and the
linking time alongside the existing account record.

Automated tests use temporary databases and locally signed test tokens
verified by the real Google SDK against test-only public certificates. They
do not log in to a person's Google account or change Google Console settings.
Complete one real Google sign-in manually before launch.

Files added/updated for this feature:

- `google-auth.js`: official SDK verification and safe errors.
- `google-signin.js`: official Google button, popup callback and retry handling.
- `server.js`: challenges, customer registration/linking, private sessions and
  narrowly scoped Google browser-security permissions.
- `app.js`, `styles.css`, `index.html`: customer auth and Profile controls.
- `site-validation.js`: required password confirmation for linking.
- `.env`, `.env.example`: Google Client ID and consistent local return address.
- `package.json`, `package-lock.json`: official Google SDK and checks.
- `tests/google.test.js`, `tests/google-ui.test.js`: account, cryptographic and
  browser-controller safeguards.
- `tests/site-validation.test.js`, `tests/helpers/test-env.js`: validation
  fixtures and isolated Google test settings.
- `KT_GUIDE.md`: these setup and demonstration instructions.

### Demonstrate invoices

1. Sign in as a parent/customer and open **My Library**.
2. Find **Invoices** below the learning materials. This section also appears
   when there is no active subscription. With an active plan, **Billing → View
   invoices** jumps to this section.
3. Select **Refresh invoices** to check for earlier or recent paid Stripe invoices.
4. Select **View invoice** to see the invoice number, payment date, billed
   customer, subscription, billing period and actual amount paid.
5. Select **Print invoice** to print it. The browser may also offer **Save as PDF**.
6. Return to **My Library**. Repeat payments and subscription renewals each have
   their own invoice. A repeated payment notification does not add a duplicate.

The website saves invoice details only after a verified Stripe notification
or a server-side check of that customer's paid Stripe invoice history. Failed
payments and manually assigned access do not create paid invoices. Changing
your profile or a plan price does not change an invoice already saved.

Invoice snapshots are kept in the private `data/staging-db.json` file under
`invoices` (or your configured `STAGING_DB_PATH`). Back up this database as well
as uploaded files. Each customer can only read their own invoices. Cancellation
or expiry blocks learning materials, not invoice history.

If Stripe cannot be reached, saved invoices remain readable. Refresh can check
for missing payments once the connection is restored. Stripe sandbox invoices
are labelled **Test invoice — no real money was charged**.

These are saved subscription payment invoices. They are not MyInvois-validated
Malaysian e-invoices; submission to MyInvois needs a separate integration and
the merchant's required business/tax details.

Files added or changed for this feature: `invoices.js` (new), `stripe-payments.js`,
`server.js`, `app.js`, `styles.css`, `package.json`, `tests/stripe.test.js`,
`tests/staging.test.js`, `tests/tutor-removal.test.js` and this guide.

### Demonstrate Profile

1. In **My Library**, find **Profile** and select **View and edit profile**.
   You can also select your name in the header, then **Profile**.
2. Show **Name**, **Email**, **Date of birth**, **Billing address** and
   **Mobile number**.
3. Update approved details, then select **Save profile**.
4. Refresh the page and confirm the saved details remain.

The name can be changed. Date of birth, address and mobile number are optional.
The sign-in email is shown but cannot be changed here. Passwords have a separate
**Change password** page. Billing address is saved to the library account; it
does not replace payment details in Stripe.

Customers can also add an optional **Profile photo** here. Choose a JPG or PNG
up to 2 MB, then select **Upload photo**. Use **Replace photo** to save a new
image or **Remove photo** to delete it. The saved photo also appears in the
**My Library → Profile** summary. Saving personal details works without a photo
and keeps any photo already saved.

Customer photos are private and can only be viewed or changed by the signed-in
customer. The server validates and re-encodes them as PNGs. They are stored in
`storage/profile-photos` locally, beside `storage/materials`; the account record
keeps the private file reference. When `STAGING_STORAGE_PATH` points to a
Hostinger directory such as `app-data/pdfs`, the photo folder is automatically
`app-data/profile-photos`. Include it in private backups and keep it outside
deployment folders. No new `.env` setting is needed. Replacing or removing a
photo deletes the old image after the account record is saved.

For the owner, open **Admin Dashboard → Profile**. The fields are the same,
except **Address** replaces **Billing address**. These private details are not
shown to website visitors.

For tutor listings, open **Admin Dashboard → Tutors → Edit**. The editor includes
**Private profile details**: Email, Date of birth, Address and Mobile number;
Name is at the top of the editor. Only the owner can view these private fields.
A listing alone does not grant sign-in access. The owner can separately select
**Create tutor login**. That tutor can use **Tutor dashboard → Profile**, or
their name in the header → **Profile**, to manage their own account details.

### Demonstrate payment controls

In **My Library**, select **Update payment details**.

For a locally activated staging subscription, the website explains that the
account is not linked to Stripe. For a Stripe test subscription, this opens a
Stripe Customer Portal session.

### Demonstrate cancellation

1. Select **Cancel future billing**.
2. Review the confirmation message.
3. Explain that access continues until the paid period ends.
4. Select **Keep subscription** during the KT unless you specifically want to
   demonstrate the cancellation confirmation.

### Demonstrate sign-out

1. Select the customer name in the top-right corner.
2. Select **Sign out**.

The server ends the browser session. The customer and subscription records
remain in the staging database.

## Part H: Admin Dashboard

### Website Pages

Open **Admin Dashboard → Website Pages** to edit Homepage, About,
Contact and FAQs, Policies and terms, Online Tuition or Maintenance.
Choose a page tab, edit its fields and use its Save button.
About, Contact and FAQs, and Policies and terms support adding or removing
sections or questions. Use **View saved page** to check the public result.
See `WEBSITE_PAGES_GUIDE.md` for the full steps.

Public tutor profiles and About the Tutor formatting are now under
**Website Pages → Online Tuition**. Tutor records, private details and
login accounts remain under **Tutors**.

### Maintenance mode

Open **Admin Dashboard → Website Pages → Maintenance** to turn maintenance on or off, edit its
page and preview the saved content. Admin access remains available at
`/admin#/admin` while visitors see the maintenance page.

The optional timer accepts months, days, hours and minutes. Choose automatic
reopening or keep maintenance on until an admin turns it off. Save to apply
changes. Editing text keeps a running timer; changing its duration restarts it.
No new `.env` settings are required. See `MAINTENANCE_GUIDE.md` for the full steps.

Open the website's `/#/admin` address. The Admin Dashboard is not a public
footer link.

Sign in with the staging administrator credentials from section 3.

### Overview

Show the calculated staging data:

- Active subscriptions
- Monthly recurring revenue
- Published materials
- Open tuition enquiries
- Recent activity

### Plans & Pricing

Select **Plans & Pricing** in the dashboard, then choose one of its two tabs:

- **Subscription:** enable or disable new subscription sales, edit monthly
  prices and set the annual discount. Annual prices are calculated automatically.
- **Individual Pricing:** edit one-time chapter prices, individual purchase
  availability and chapter PDFs.

To demonstrate subscription settings:

1. Open the **Subscription** tab. Change **Enable subscriptions**, then select
   **Save sales options** to apply the sales setting.
2. Enter the **Annual discount (%)**, then select **Save annual discount**.
   Use 0–100%, with up to two decimal places.
3. Confirm that all annual prices changed, while monthly prices stayed the same.
4. Open the homepage and Plans page to show the updated savings percentage.
5. Select **Edit plan** or **Create plan**. Change the monthly price, show the
   automatic annual-price preview, then select **Save plan**.

Each setting has its own Save button. Switching tabs does not save changes.
Confirm that the catalogue reflects the saved plan changes. For chapter prices,
open **Individual Pricing → Edit chapter**, then use **Save chapter**.

Annual price = monthly price × 12, minus the annual discount, rounded to the
nearest sen. The starting discount is 10%. Annual prices can no longer be
entered separately; older manually entered annual prices become calculated
prices when this update is installed.

Example: RM20/month with a 20% discount costs RM192/year. A zero discount hides
the savings claim; annual billing still works.

Existing paid subscriptions and their renewal amounts remain unchanged.
Already-started checkouts keep their original quoted price. If prices changed,
the customer sees a notice under Plans and can cancel the earlier checkout,
then select the plan again to use the current price. A completed checkout
cannot be cancelled while payment confirmation is pending.

This feature needs no new `.env` variables or API keys.

### Website Pages → Homepage

1. Select **Website Pages → Homepage** in the Admin Dashboard.
2. Edit the **Main headline**, **Main introduction**, **Book cover text**,
   **Subject section heading** or **Subject section introduction**.
   **Book cover text** changes the wording on the purple book illustration,
   not the website logo. Use up to 40 characters and two lines.
3. Select **Save homepage**, then **View homepage** to confirm the new text.
4. Return to the Admin Dashboard and select **Website Pages → Homepage**.
5. Select **Add subject**. Enter a name, short icon or symbol, and description.
6. Leave **Availability** set to **Coming soon**. Tick **Show on homepage** if
   you want to announce the subject; otherwise leave it hidden.
7. Select **Save subject**, then show the new card on the homepage. Coming-soon
   cards have a badge and do not open materials.
8. Use the subject's **Edit** button to change its details or mark it
   **Available now** when its published materials are ready.
9. Use **Hide** or **Show** to control card visibility. Use the up/down arrows
   to change its position.
10. Refresh the page, reopen **Website Pages → Homepage**, and confirm that changes
    remain saved.

For available subjects, the card opens materials with a matching subject name.
Keep the name consistent with the subject field in **Materials**. Changing a
card's name does not rename its existing materials.

Hiding a subject card does not hide or revoke access to its materials. Unpublish
those records separately under **Materials** when needed. If every subject card
is hidden, the subject section disappears from the homepage.

All changes affect staging only. They are not automatically copied to production.
Existing staging records are preserved; no reset is needed for this feature.

### Materials

#### Find materials and choose subjects by stage and year

Open **Admin Dashboard → Materials**.
**Learning materials** opens first whenever you select Materials in the owner
dashboard. There are two tabs:

- **Learning materials** (left): upload, edit, publish/unpublish and remove PDFs.
- **Subjects customers see** (right): choose subject visibility for each stage and year.

**Materials filters** appears only inside **Learning materials**. It has
Search title or topic, Key stage, Year group and Subject, matching the customer
materials page. These filters narrow only the learning materials list and
keep your selections when you switch tabs.

The **Subjects customers see** tab always shows all stage/year settings,
independent of learning materials filters. Use Left/Right arrow keys or
Home/End while a tab is focused to switch with the keyboard.

1. Open the **Subjects customers see** tab.
2. Find the stage/year section, such as **KS4 · Year 10**.
3. To add a subject, choose or type its name and select **Add subject**.
   Existing names are suggested. For a new subject, you can enter an optional
   four-digit syllabus code. Existing subjects keep their saved code.
4. To remove a subject from that year, select **Remove** beside it.
5. Select **Save changes** in that year's section to update customer browsing.
   Add and Remove only edit a draft until you save. **Discard changes** restores
   the saved list. You can also save an empty list to hide all subjects in a year.
6. Check the customer Materials page with the same stage and year selected.

Each year has a separate list and Save changes button. For example, Physics can be shown in
KS4 Year 10 and hidden in KS4 Year 11. With **All** years selected, customers
see subjects shown in at least one matching year; hidden-year materials
remain hidden even when browsing All years.

Switching dashboard tabs keeps your unsaved lists in the current browser session.
Reloading the website or signing out discards unsaved changes. If another save
changes the same year's list, saving is blocked: select **Refresh data**, then
**Discard changes** for that year and edit the latest saved list.
Removing a subject does not delete its record or uploaded PDFs; you can add it
back later. Adding a material subject does not add a homepage card or tutor profile.

Learning materials filters only narrow the list; changing a filter does not
save customer visibility settings or narrow the subject lists.
The owner can still find unpublished
materials and materials in hidden subjects. **Clear filters** restores
the owner's full list without changing customer settings.

The starting KS3 subjects are **Mathematics** and **Science**.
Other subjects stay disabled until the owner enables them.
The starting KS4 subjects are **Mathematics (0580)**,
**Additional Mathematics (0606)**, **Physics (0625)**,
**Biology (0610)** and **Chemistry (0620)**. The owner can disable or re-enable
any of them separately for Year 10 and Year 11. KS4 Science starts disabled.
On an existing site, each year's initial setting follows the owner's previous
stage setting. Later restarts preserve the saved year choices.

These settings control the materials page's subject filter and resource list.
An enabled subject appears in the filter even if it has no published resources
yet. Changing stage or year clears a subject filter that is unavailable in
the new selection. Year choices match the selected stage.

Disabling a subject does not delete PDFs, unpublish material records, change
subscription access, or change homepage cards and tutor profiles. Existing
customers can still use their entitled materials in My Library. Use the
material's separate **Published / Unpublished** switch and save its change to remove access when
needed. Settings are stored in the existing private database; no new `.env`
variables are needed.

Older/custom subjects are kept as disabled options for the owner. New subject
names entered in Materials or homepage subject cards also start disabled in
every year. Keep material subject names consistent; the KS4 codes are display
labels, not new subject names.

#### Upload and manage PDFs

In **Learning materials**, publication toggles edit a draft.
After toggling Published or Unpublished, select **Save changes** above the list.
The save applies every pending publication change, including materials hidden
by the current filters. The unsaved-change count stays visible.
**Discard changes** restores the saved statuses. Until saved, customers still
see the old publication statuses. Switching tabs keeps the draft; reloading or
signing out discards it. Uploads and edits still use their own **Save material**
button. The tutor dashboard's existing publication controls are unchanged.

1. Select **Materials**.
2. Open the **Learning materials** tab. Use the filters to find a material;
   the list shows its year, subject, source file and publication status.
3. Select **Edit** or **Add material**.
4. Upload an unlocked PDF up to 8 MB and 100 pages, or replace the existing PDF.
5. Save the record and confirm the update persists.
6. Select **Remove PDF**, review the confirmation, then select **Remove PDF**
   again. Confirm the file status changes to **PDF not uploaded**.
7. The material's details and publication setting remain. Its customer viewer
   is unavailable until another PDF is uploaded.

Tutors have the same removal option for their own materials. The owner can
remove any material's PDF. A private recovery copy is kept in
`storage/materials/.removed`; removal is recoverable and does not free that
copy's disk space. No files are removed merely by installing this update.

### Tutors

1. Select **Tutors** in the Admin Dashboard.
2. Select **Add tutor** and enter approved staff details.
3. Demonstrate the name, role, initials and optional subjects.
4. Explain that Email, Date of birth, Address and Mobile number stay private.
5. Select **Save tutor**. Use **Edit** to update the saved details.
6. Select **Create tutor login** separately if upload access is needed.
7. Refresh or restart staging and confirm saved edits remain.

There are no public tutor cards, biography pages, Publish or Hide controls.
Staff details stay in the Admin Dashboard. Saving them does not create a login
or grant owner access. Tuition requests go to the library and remain available
when no tutors have been added. These changes affect staging, not a separate
production deployment.

### Tutor accounts and PDF publishing

1. In **Admin Dashboard → Tutors**, select **Create tutor login** beside an
   tutor whose private details have been saved.
2. Enter a unique email and an initial password of 15–128 characters.
3. Share the login privately and ask the tutor to change their password.
4. Sign out. The tutor uses the regular **Sign in** button.
5. In **Tutor dashboard**, select **Add material**.
6. Enter the material's details and choose its PDF.
7. Tick **Published** when ready, then save.
8. Sign in as a customer with a current plan covering that key stage.
9. Open the new material in **My Library**. Confirm it shows the uploaded PDF,
   including all pages, diagrams and the email watermark.
10. Demonstrate page navigation, zoom, Fit and Print. Cancel the print window
    during KT unless you intend to print.

The owner uses the existing owner login. Additional tutors can edit only their own material
records, not another tutor's uploads, customers or payments. The owner can
manage every material. Private tutor records are not shown publicly.
Do not put newly created tutor passwords in a public handover document.

### Customers

1. Select **Customers**.
2. Review the customer's plan, access status and paid-through date.
3. Select **Manage**.
4. Assign a plan, billing frequency and staging access status.
5. Save and confirm that My Library follows the updated access.

### Enquiries

1. Select **Enquiries**.
2. Show the example customer, student, subject, selected tutor, timing and
   enquiry status. The tutor name is kept as it was when the enquiry was sent.
3. Select **View submission** to read the complete form, including the phone
   number and learning goals or notes.
4. Select **Quick reply**, check the saved recipient, enter a subject and message,
   then select **Send email**. The popup shows whether the email provider accepted
   the reply. Sending requires the private SMTP settings.
5. If the result is uncertain, use **Check email status** when offered, and
   check the email service before composing another email to avoid duplicates.
6. Change an enquiry between New, Contacted, Matched and Closed.
   Sending a reply does not change this status automatically.
7. Refresh the page and confirm that the saved status remains.

See [ENQUIRY_REPLIES.md](ENQUIRY_REPLIES.md) for setup and delivery troubleshooting.

## Part I: Information pages

Show these footer links:

- **About**
- **Contact and FAQs**
- **Policies and terms**

The current policy text is placeholder content. The business must approve final
privacy, terms, cancellation and refund wording before launch.

## 6. Direct page addresses

Use these addresses during KT if you need to jump directly to a page:

| Page | Address |
|---|---|
| Homepage | `http://127.0.0.1:4173/#/home` |
| All materials | `http://127.0.0.1:4173/#/materials` |
| KS3 materials | `http://127.0.0.1:4173/#/materials?stage=KS3` |
| KS4 materials | `http://127.0.0.1:4173/#/materials?stage=KS4` |
| Trial Papers | `http://127.0.0.1:4173/#/trials` |
| Plans | `http://127.0.0.1:4173/#/pricing` |
| Request a tutor | `http://127.0.0.1:4173/#/request` |
| Sign in | `http://127.0.0.1:4173/#/signin` |
| My Library | `http://127.0.0.1:4173/#/library` |
| Private account Profile | `http://127.0.0.1:4173/#/profile` |
| Admin Dashboard | `http://127.0.0.1:4173/#/admin` |
| Contact and FAQs | `http://127.0.0.1:4173/#/contact` |
| Policies | `http://127.0.0.1:4173/#/policies` |

## 7. Reset staging

To end only the current session, select the account name and **Sign out**.

To restore fresh seed accounts, plans, materials and enquiries:

1. Stop the server with `Control + C`.
2. Run:

   ```bash
   npm run reset:staging
   ```

3. Run `npm start`.

The reset command archives the current database. The next start creates fresh
data using the initial account settings in `.env`. Use this only for disposable
staging data, not to change a password or preserve active accounts.

## 8. Presenter checklist

Before starting KT:

- [ ] Start the website and confirm the homepage loads.
- [ ] Use a desktop or laptop for the main demonstration.
- [ ] Open a phone-sized window for the responsive demonstration.
- [ ] Reset staging if the session requires clean data.
- [ ] Retrieve current customer and owner credentials privately; keep `.env` off-screen.
- [ ] Confirm the Annual and Monthly plan buttons work.
- [ ] Confirm catalogue search and filters work.
- [ ] Confirm tuition requests work without selecting a tutor, including with an empty tutor list.
- [ ] Demonstrate private tutor editing and separate upload-login creation in the Admin Dashboard.
- [ ] Confirm checkout opens My Library.
- [ ] Upload a real PDF and confirm its pages, zoom, watermark and Print button work.
- [ ] Confirm the Admin Dashboard loads.
- [ ] Confirm homepage text saves and coming-soon subjects display correctly.
- [ ] Explain which functions are staging-ready and which still require production services.

## 9. What is working now

Functional staging includes:

- Responsive public website
- Desktop and mobile menus
- KS3 and KS4 catalogue
- Search and filters
- Resource details
- Trial Paper catalogue
- Tuition subject pages
- Private tutor records and separate upload logins, with no public biography page
- Owner controls to add and edit private staff details and create tutor logins
- Tutor request form and confirmation
- Monthly and annual plan comparison
- Server-managed customer, tutor and administrator sign-in
- Owner-created tutor logins and a tutor dashboard for their own PDF uploads
- Preserved plan selection through sign-in
- Optional, explicitly enabled no-payment demos (disabled in this setup)
- Official Stripe SDK, sandbox Checkout and verified webhooks
- Persistent subscription display
- Plan-based My Library content
- Server-side material access checks
- Actual uploaded-PDF viewer with page navigation, zoom, printing and watermark
- Saved account cancellation controls
- Working plan and material management
- Homepage text editing and subject card management
- Coming-soon subjects, card visibility and card ordering
- Working customer access management
- Saved tutor enquiries and statuses
- Persistent JSON staging data
- Automated staging API tests
- About, FAQs and policy pages

## Individual chapter purchases

Customers can buy chapter PDFs once without subscribing. Individual purchases
are the default. The three subscription cards return only after the owner
enables subscriptions and saves the sales options.

The owner controls prices under **Admin Dashboard → Plans & Pricing → Individual Pricing → Edit chapter**. The same editor has an optional PDF upload; leaving it blank keeps the current PDF. You can save without a PDF even when **Allow individual purchase** is selected. Such chapters show **Waiting for PDF** and cannot be bought until a PDF is uploaded. Select **Save chapter** to save.
Use **Remove PDF** beside **Edit chapter** or inside the editor to remove a PDF after confirmation. The price, publication setting, purchases and invoices stay; buyers cannot open the chapter until another PDF is uploaded. A private recovery copy is retained.
Upload one PDF per chapter, set its price, select **Allow individual purchase** and
save. Prices can be changed later without altering completed payments or invoices.

Customers select **Add to cart** beside individual materials, then open the cart
icon or **View cart** to review prices, remove items and pay once through Stripe.
The total is the sum of the material prices; for example RM10 + RM15 + RM20 = RM45.
Each material can appear only once. The cart carries through sign-in and page
refreshes in the same browser, with separate carts for different signed-in customers.
It is not synchronized across devices.

Current prices and access are checked before checkout. Changed prices require
**Accept updated prices**; unavailable items must be removed. An existing Stripe
checkout can be continued at its original prices or cancelled before changing the
cart. Already owned or subscription-included materials cannot be bought again.

Paid chapters appear under **My Library → Purchased chapters**, with no access
expiry. The existing private viewer, watermarks, zoom and printing remain in use.
One itemized invoice for the entire payment appears in the same private invoice
history as subscription payments.

See `CHAPTER_PURCHASES.md` for setup, Stripe events, the restore point, price-change
rules and safe rollback instructions. No new `.env` settings are required.

### Customer signup and verification emails

New email/password customers receive a welcome email with a single-use link that
expires after 24 hours. They can browse immediately and must verify before paying.
Existing accounts and purchased access stay available. Gmail and verified Google
Workspace addresses can use Google's verified identity; other Google addresses
must confirm through the email link.

New Gmail and Google Workspace signups receive a separate welcome with an
**Open My Library** button. They do not need a second verification email.
Returning Google sign-ins and account linking do not create another welcome.
Older Google accounts are not emailed retrospectively.

To change the wording, open **Admin Dashboard → Website Pages → Maintenance →
Email Templates**. Maintenance opens on **Maintenance Page**; each tab keeps its
own draft and save controls. Preview and test use the current draft. A test goes only to the
signed-in admin's address and cannot verify an account. Select **Save email
template** to apply changes to future emails. **Restore default** also needs saving.

The sender comes from the private `MAIL_FROM` setting, currently intended to be
`hello@igcselibrary.com`. The existing SMTP settings and `PUBLIC_BASE_URL` are used;
there are no new secret settings. Before launch, test delivery to a real mailbox
and confirm the link uses the correct public domain. See [EMAIL_VERIFICATION.md](EMAIL_VERIFICATION.md).

## 10. What production still requires

The staging website is functional, but a production launch still requires:

- Production hosting, HTTPS and domain configuration
- Managed database and durable session storage
- A real-mailbox test of signup verification and a working password-reset flow
- Production administrator security and account recovery
- Live Stripe account and production integration
- Monthly and annual recurring billing
- Payment failure and retry handling
- Receipt and notification email service
- Durable private document storage and tested backups
- Production load and browser testing for the PDF viewer; physical-print-only
  protection cannot be guaranteed in a normal browser
- Confirmed tutor biography, qualifications, subject coverage and availability
- Approved privacy, terms, cancellation and refund policies
- Backups, monitoring and security logging
- Analytics, accessibility and browser testing
- Real logo, brand assets, tutor photograph and learning documents

Do not use local staging activation or staging credentials in production.

## 11. Stripe payment gateway setup

The website supports Stripe test-mode endpoints but has no Stripe credentials
configured by default. For production, use **Stripe Billing** with hosted Stripe
Checkout for monthly and annual plans.

The complete setup, security, testing, webhook and go-live instructions are in:

```text
/Users/daniel.raj/igcse-library/STRIPE_PAYMENT_SETUP.md
```

The payment guide includes:

- Stripe account onboarding
- Six monthly and annual Stripe Price mappings
- Test and live API credentials
- Stripe-hosted Checkout
- Stripe Customer Portal
- Server-side webhook signature verification
- Recurring-payment webhooks
- My Library access checks
- Cancellation and failed-payment handling
- Test-mode and production launch checklists

Do not put the Stripe secret key or webhook signing secret in `app.js`, HTML,
Git or this guide. Real credentials belong in protected server-side secret
storage.

## 12. Publishing the website

Functional staging requires a Node.js web service. Static-only hosting such as a
drag-and-drop Cloudflare Pages deployment cannot run the authentication,
database, administrator or Stripe endpoints.

Use a Node.js host with:

- Node.js 24 or newer
- Install command: `npm ci` (including optional dependencies)
- Start command: `npm start`
- Host setting: `HOST=0.0.0.0`
- HTTPS staging address in `PUBLIC_BASE_URL`
- `COOKIE_SECURE=true`
- A persistent disk for `data` and `storage`
- Protected environment settings copied from `.env.example`

Do not upload `.env`, the staging database, private PDF files or Stripe secrets
to Git.

Before sharing hosted staging:

1. Change the default administrator password.
2. Set `STAGING_ALLOW_TEST_ACTIVATION=false` if testers must use Stripe.
3. Add matching Stripe sandbox keys and the staging endpoint's signing secret.
4. Register the staging HTTPS webhook address.
5. Confirm the data and storage directories survive a redeployment.
6. Run `npm run check` and `npm test`.
7. Complete customer and administrator user-acceptance testing.

### Connect a custom domain

After the Node.js staging service is running:

1. Add the staging domain in the hosting provider.
2. Add the required DNS record with the domain registrar.
3. Wait for the host to issue the HTTPS certificate.
4. Update `PUBLIC_BASE_URL`.
5. Restart the service.
6. Update the Stripe test webhook address.
7. Test sign-in, checkout, My Library, printing and the Admin Dashboard through
   the custom domain.

Never place a Stripe secret key, webhook signing secret or live customer
credential in `app.js`, HTML or Git.

## 13. Troubleshooting

### The page does not open

Confirm that Terminal still displays:

```text
IGCSE Library staging is running at http://127.0.0.1:4173
```

If it does not, start the website again with `npm start`.

### Port 4173 is already in use

Stop the earlier server with `Control + C`, then run `npm start` again.

Alternatively, start it on another port:

```bash
PORT=4174 npm start
```

Then open:

```text
http://127.0.0.1:4174
```

### My Library is empty

Complete Stripe sandbox checkout with the webhook listener running. An administrator can
also assign access from **Customers**.

### The website skips sign-in

The server already has an active browser session. Sign out or restart the server
to clear in-memory sessions.

### The dashboard changes do not save

Confirm the server can write to `data/staging-db.json`. On hosted staging, confirm
that the `data` directory uses persistent storage.

### Stripe checkout does not open

Confirm that `.env` contains matching sandbox publishable/secret keys and the
signing secret from your running Stripe CLI listener. Restart the server after
changing `.env`. Price IDs are no longer required: the server reads saved plan
prices. Follow `STRIPE_SANDBOX_QUICKSTART.md` for the exact steps.

## 14. Suggested KT closing statement

> This functional staging website supports customer and administrator testing
> with persistent staging data, protected material access and optional Stripe
> test checkout. Production still requires managed infrastructure, live payment
> approval, email delivery, monitoring, security review and final business
> policies.

## 15. Form validation

Forms check details before sending them. The server repeats those checks before
saving, so someone cannot bypass them by switching off the browser checks.

- Sign-up and sign-in: valid email, required details and password length limits.
  New accounts, tutor logins and password changes use 15–128 characters.
  Existing passwords still work for sign-in. New passwords must match their
  confirmation and differ from the current password.
- Profiles for customers, tutors and owner: a name is required. Phone, date of
  birth and address stay optional. If entered, phone numbers need 7–15 digits;
  dates must be real, from 1900 onwards, and not in the future.
- Tutor requests: contact name, valid email, listed year group, subject and
  preferred times are required. Phone and notes stay optional, except that
  choosing **Other** requires notes explaining the subject.
- **Be a tutor**: every field except the photo is required. Choose at least one
  listed subject and year group. CV and photo checks include file type and size.
- Owner editors: homepage, tutor, subject, plan and material fields have length
  limits. Monthly plan prices must be whole ringgit, zero or more. Annual plan
  prices are calculated automatically to the nearest sen. Annual discounts
  allow 0–100%, with up to two decimal places. Lists reject duplicates and
  extra entries. Plan IDs use letters, numbers, hyphens or underscores and cannot
  be changed after creation.
- Material uploads: KS3 matches Years 7–9; KS4 matches Years 10–11. PDFs must be
  readable, unlocked, no larger than 8 MB, and contain 1–100 pages.
- Subscription forms: only existing plans and listed billing/access options are
  accepted. Stripe still handles payment details on its own checkout page.

To demonstrate, enter an invalid phone number in a tutor request. Submit the
form: the website explains the problem beside that field and focuses it. Fix the
number and try again. A rejected submission does not save a record.

Email validation checks the address format; it does not confirm ownership or
delivery. Phone validation checks the format, not whether the number is active.

Shared website rules are in `site-validation.js`. Application rules and shared
email/phone checks are in `application-validation.js`. Neither file contains
credentials.

## 16. Stripe sandbox payments

Use `STRIPE_SANDBOX_QUICKSTART.md` for Dashboard keys, local webhook commands,
test cards and production preparation.

The checkout button opens Stripe's hosted page. Enter
`4242 4242 4242 4242` there with a future expiry and any three-digit CVC. Never
use a real card in a sandbox. The website does not collect card data.

Show that **My Library** opens only after a verified webhook confirms payment.
Visiting the success address by itself must not grant access. Failed renewals
do not extend paid access. Event IDs prevent duplicate fulfilment.

The private `.env` now includes Stripe placeholders. Replace them privately;
do not display them during KT. The `.env.example` contains empty Stripe values.
The publishable key is not needed in browser code for this redirect-only flow.

## 17. Customer account controls

Open **Profile → Account controls** to deactivate or request deletion.
Both options cancel subscriptions and stop access. Customers who deactivate
can sign in later and confirm **“Do you want to reactivate your account?”**
Reactivation does not restart billing.

In **Admin Dashboard → Customers**, closed accounts appear below active
customers in **Deactivated Users** and **Past Customers**. Past Customers
shows the deletion date and an option to remove the account early. Automatic
deletion is 60 days after the request, once billing cancellation is confirmed.

The email stays reserved until permanent deletion. Signing up afterwards
creates a new account without the old purchases or invoices. Private
accounting records remain saved separately.

See [ACCOUNT_LIFECYCLE.md](ACCOUNT_LIFECYCLE.md) for the complete flow,
automatic cleanup and cancellation retry behavior.

