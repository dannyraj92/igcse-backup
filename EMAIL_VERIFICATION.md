# Customer welcome emails and email verification

## What customers see

New customers who register with an email and password can sign in and browse
the website. They must verify their email before paying for individual materials
or a subscription.

When email delivery is configured, registration queues a welcome email with a
**Verify my email** button. Opening that link shows a confirmation page. The
customer must select **Verify email** on that page to finish verification.
Opening or checking the link alone does not verify an account, and verification
does not sign the customer in automatically.

Each link works once and expires after 24 hours. Customers can request another
email from the verification page or the notice in My Library. They must wait
60 seconds between requests, with a maximum of five requests per hour,
including the initial signup email. A new request invalidates the previous link.

If delivery is unavailable, the customer can still browse. They can retry
verification later or contact the library, but checkout remains blocked.

## Existing accounts and Google sign-in

Existing accounts retain their access and purchases. They are not falsely
marked as verified; the new verification requirement applies to new
registrations.

Google sign-in accepts Google's verified email for Gmail accounts and
Google-controlled Workspace accounts. A new account using one of these addresses
receives a separate welcome email with an **Open My Library** button. It does not
ask the customer to verify again. Other email addresses used through Google
receive the normal welcome and verification email.

The Google welcome is queued only when an account is created. Returning sign-ins
and linking Google to an existing account do not create another welcome email.
Accounts created before this update do not receive a welcome retrospectively.
Linking still requires the existing account's approval; matching email addresses
are not silently merged.

Both email types use the website's private SMTP settings. A successful Google
sign-in does not confirm that SMTP works. The public website address must be
valid to create either email. A queued Google welcome waits if SMTP is temporarily
disabled, and failed deliveries are retried by the existing email worker.

## Private email settings

This feature uses the existing settings:

| Setting | Purpose |
| --- | --- |
| `SMTP_HOST` | Your email provider's outgoing mail server |
| `SMTP_PORT` | The outgoing mail port supplied by the provider |
| `SMTP_USER` | The outgoing mail username |
| `SMTP_PASSWORD` | The outgoing mail password |
| `MAIL_FROM` | The authorised sender address |
| `PUBLIC_BASE_URL` | The website address used in verification links |

Set `MAIL_FROM` to the authorized plain address `hello@igcselibrary.com`; do not
include a display name in that setting. Follow
[HOSTINGER_ENV.md](HOSTINGER_ENV.md) for the mailbox provider, TLS settings and
sender-domain authentication. Enter real values in Hostinger's private
environment settings and restart the application.

Set `PUBLIC_BASE_URL` to the actual working HTTPS Hostinger origin until the
final domain is connected. Use the origin only, without a page path, query or
`#` fragment. Local HTTP is supported only for loopback testing. Do not copy a
temporary address from an old guide or upload credentials with the source.

When moving to the final domain, update `PUBLIC_BASE_URL` before sending new
emails. Already queued emails keep the address and template saved when they
were created. A customer can request a fresh email after the address changes.

Password recovery uses the same SMTP settings and website origin, with a
separate 30-minute reset link. A password reset revokes existing sessions and
does not verify an email or sign the account in. Follow
[PASSWORD_RECOVERY.md](PASSWORD_RECOVERY.md) for its account rules and checks.

## Edit the template

Open **Admin Dashboard → Website Pages → Maintenance → Email Templates**.
Maintenance opens on **Maintenance Page**; select **Email Templates** for the
email editor. Switching tabs preserves drafts without saving them.
The email editor is separate from the maintenance switch and timer. Editing or
sending an email does not put the website into maintenance mode.

| Field | Limit |
| --- | --- |
| Welcome email subject | 160 characters |
| Resent email subject | 160 characters |
| Greeting | 200 characters, one line |
| Welcome message and instructions | 3,000 characters |
| Verification button text | 60 characters |
| Footer message | 1,500 characters |
| Support email address | A valid email address, up to 254 characters |
| Google welcome email subject | 160 characters |
| Google welcome message | 3,000 characters |
| Google welcome button text | 60 characters |

Use `{name}` in the greeting, either welcome message or footer to insert the customer's name,
for example `Hi {name},`. Other placeholders are rejected. The verification
link, 24-hour expiry notice and resend guidance are inserted automatically and
cannot be removed through the editor.

The Google welcome has its own subject, message and button text. The greeting,
footer and support address are shared. Existing saved templates keep their wording
and receive default values for the new Google fields.

The fields accept plain text. Message and footer line breaks are preserved;
HTML and scripts are displayed as text. The logo, purple background and lime
button use the website's existing style. The support address appears in the
email body; changing it does not change the sender or SMTP account.

- Choose **Welcome and verification** or **Google welcome** under
  **Email to preview or test**.
- **Preview email** shows the selected email type using the current draft and sample details.
- **Send test email** sends the current draft only to the signed-in admin's
  saved email address.
- **Save email template** applies the draft to future emails.
- **Restore default** puts the original wording into the draft. Select
  **Save email template** to keep it.

Previews and test emails are clearly marked **SAMPLE** and cannot verify an
account. Previewing or testing does not save the draft. Emails already queued
keep their original template.

## Understand test email results

A successful test means the outgoing email provider accepted the message.
It does not prove delivery to the inbox; check the inbox and spam folder.

The app saves a request reference before sending a test. Retrying the same
request, including after a restart, does not send another copy. If a request
is still processing, wait for its result. An unconfirmed result can mean the
provider accepted the email before a timeout; check the mailbox or provider
logs before starting a new test. Each admin can request up to five tests per
hour.

## Where the settings and links are stored

The saved template is stored as `signupEmailTemplate` in MySQL and is available
only to admins. Verification records and pending emails use the same production
database.

The account stores a secure hash of its verification token and the expiry time.
The pending email temporarily contains the working link in the private email
queue so it can be delivered. Its message content is removed after sending,
cancellation or expiry. Verification invalidates the token and cancels any
pending copy.

Keep the database, email queue and their backups private. Verification tokens
are not part of the public catalogue or customer account response.

## Check before deployment

Use a disposable customer account and a mailbox you control to check:

1. Signup permits browsing but checkout asks for verification.
2. The welcome email is readable on mobile and desktop.
3. Opening the link requires the confirmation button before verification.
4. Verification enables checkout without automatically signing anyone in.
5. A used link fails, and requesting another email invalidates the old link.
6. Expiry, resend limits and existing account access behave as expected.
7. A new Gmail or Workspace Google signup receives a welcome email linking to
   My Library, with no verification request. Signing in again sends no new welcome.
8. Test both email types from the admin editor and check the admin inbox and spam.

Run `npm test` and `npm run build` under Node.js 24 before deploying.
Automated email tests use a fake sender and send no real emails. They do not
prove inbox delivery. Complete a real mailbox test before relying on delivery.

Deploy the complete production package with Node.js 24 and `start.js`, following
[README.md](README.md) and [HOSTINGER_ENV.md](HOSTINGER_ENV.md).
Preserve the existing MySQL database, private `APP_DATA_DIR` outside the source
and public hosting directories, and environment settings. Verify email-worker
processing on the actual host after restart; automated tests do not establish
background-worker availability.
