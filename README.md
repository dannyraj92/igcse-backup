# IGCSE Library website

For Hostinger database storage, private uploads, daily recovery copies and
restore instructions, see [STORAGE_BACKUPS.md](STORAGE_BACKUPS.md).
Use **start.js** as the Hostinger entry file and **npm run build** as the build
command, with no output directory. Local JSON demo mode remains available;
production storage uses MySQL. Password recovery is implemented using the existing
email settings; see [PASSWORD_RECOVERY.md](PASSWORD_RECOVERY.md). Final live
Stripe/Google settings still need to be supplied and tested.

Page editors are grouped under **Admin Dashboard → Website Pages**.
See [WEBSITE_PAGES_GUIDE.md](WEBSITE_PAGES_GUIDE.md) for Homepage, About,
Contact and FAQs, Policies and terms, Online Tuition and Maintenance.

Open **Admin Dashboard → Plans & Pricing** for two pricing tabs.
**Subscription** contains the sales switch, monthly plan prices and annual
discount; annual prices are calculated automatically. Use **Save sales options**,
**Save annual discount** or **Save plan** for the setting you change.
**Individual Pricing** contains chapter prices and PDF controls; select
**Edit chapter → Save chapter** to apply changes. Switching tabs does not save.
See [CHAPTER_PURCHASES.md](CHAPTER_PURCHASES.md) for the chapter buying flow.

Under **Admin Dashboard → Enquiries**, use **View submission → Quick reply**
to read the full tuition request and send an email to its saved contact.
See [ENQUIRY_REPLIES.md](ENQUIRY_REPLIES.md) for the email settings and sending steps.

Maintenance controls are available under **Admin Dashboard → Website Pages → Maintenance**.
See [MAINTENANCE_GUIDE.md](MAINTENANCE_GUIDE.md) for editable page content, timed
maintenance, automatic/manual reopening and admin access during maintenance.

New email-and-password customers can browse after signup and must verify their
email before paying. Edit the welcome and verification email under
**Website Pages → Maintenance → Email Templates**. Maintenance has separate
**Maintenance Page** and **Email Templates** tabs, each with its own save controls. See
[EMAIL_VERIFICATION.md](EMAIL_VERIFICATION.md) for setup, existing account access,
Google sign-in, previews and test emails. Test delivery to a real mailbox before
deployment.

This is a working functional staging environment based on the
supplied developer brief.

Customer account deactivation, reactivation and 60-day deletion are described
in [ACCOUNT_LIFECYCLE.md](ACCOUNT_LIFECYCLE.md). The controls are under Profile;
closed accounts are listed under Admin Dashboard → Customers.

## Run it

```bash
npm ci
npm start
```

Then open `http://127.0.0.1:4173`.
Use Node.js 24 or newer. Run `npm ci` once after copying the project, and again
when its dependencies change. Keep optional dependencies enabled: server-side
PDF rendering uses the canvas package installed with PDF.js.

## Staging accounts

Initial staging login details are in the private `.env` file, not this guide:

- Customer: `STAGING_CUSTOMER_EMAIL` and `STAGING_CUSTOMER_PASSWORD`
- Owner: `STAGING_ADMIN_EMAIL` and `STAGING_ADMIN_PASSWORD`

Sign-in fields are blank. Enter the details privately. If you have already
changed an account's password, use that new password instead.

Customer and administrator sign-in uses server-managed sessions. Subscriptions,
catalogue changes, homepage text, subject cards, private tutor records and tuition enquiries are saved
in the staging database. The Admin Dashboard includes **Website Pages → Homepage**
for editing text, announcing coming-soon subjects, and showing, hiding or
reordering cards. Stripe test mode can be
enabled with protected environment settings. The official Stripe SDK creates
hosted Checkout sessions using server-saved plan prices. The no-payment demo
shortcut is disabled in this project's private settings.

Follow [STRIPE_SANDBOX_QUICKSTART.md](./STRIPE_SANDBOX_QUICKSTART.md) to add your
sandbox keys, run the local webhook listener and test the checkout button.

## Private settings

This Mac's private settings file is:

```text
/Users/daniel.raj/igcse-library/.env
```

It contains server settings and initial staging credentials. Stripe keys use
placeholders until you replace them privately. Price IDs are not required.
The server reads this file using `dotenv`; settings supplied by your host take
priority. Restart the server
after changing settings.

The file is restricted to your operating-system user, excluded from Git and
blocked from browser access by this server. Do not share it, put it in a public
hosting folder or include it in KT screenshots. On a fresh project copy without
`.env`, copy `.env.example` and fill the four staging account fields before
creating a new database. Do not overwrite an existing `.env`.

Existing accounts keep their passwords. `.env` seed settings apply only to a
new database; use the website's **Change password** page for existing accounts.
Customer and tutor passwords stay hashed in the private database. Profile
details and uploaded PDFs remain in their separate private storage.

Change previously shared staging passwords before hosting the site. A private
`.env` prevents further exposure; it does not change those passwords.

## Content and tutors

There is no public tutor page, tutor biography section or tutor-selection field.
Tuition requests go directly to the library, even when no tutors have been added.
The owner display name is **Library Owner**; existing login credentials remain
unchanged.

The dashboard's **Tutors** section manages private staff details. Select
**Add tutor**, save the details, then **Create tutor login** to give that tutor
access to their own material uploads and account Profile. Saving details alone
does not grant sign-in access. Private staff records never appear in the public
catalogue. The owner uses the existing owner account.

Visitors can select **Online Tuition → Be a tutor** or the footer link to
submit their details, photo and PDF/DOC/DOCX CV. Applications map to private
tutor records and appear in **Admin Dashboard → Tutor applications**.
Approval does not create a login or publish a profile.

Application emails are implemented but need SMTP settings in the private `.env`.
With blank settings, applications save and both emails remain queued. See
[`TUTOR_APPLICATION_SETUP.md`](./TUTOR_APPLICATION_SETUP.md) for email setup,
private storage, owner review and the KT walkthrough.

Owners and tutors upload unlocked PDFs up to 8 MB and 100 pages. Customers with
current, matching subscription access see the actual PDF pages with navigation,
zoom and printing. Original files stay private; the server sends watermarked
page images, not the source PDF. The viewer has no download or open-original
controls. Browser “Save as PDF,” screenshots and saving rendered pages cannot
be reliably prevented. Existing catalogue examples need a PDF attached before
customers can read them.

See [`STAGING_SETUP.md`](./STAGING_SETUP.md) for setup, private login settings, environment
settings, reset instructions and administrator workflows.

## Knowledge transfer

See [`KT_GUIDE.md`](./KT_GUIDE.md) for the full end-user demonstration script,
navigation map, private login instructions, reset steps and production handover notes.

For the Malaysian production payment setup, see
[`STRIPE_PAYMENT_SETUP.md`](./STRIPE_PAYMENT_SETUP.md). It covers Stripe
Billing, price mapping, protected credentials, hosted Checkout, webhooks, the
Customer Portal, testing and go-live.
