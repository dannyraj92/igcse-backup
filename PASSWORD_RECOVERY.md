# Forgot password and password recovery

Customers, tutors and admins who have a website password can reset it by email.
Google-only accounts continue using Google sign-in; this flow does not add a
password to those accounts or merge accounts.

## How to use it

1. Select **Forgot password?** on the customer/tutor sign-in page. Administrators
   use the same recovery page at `/#/forgot-password`.
2. Enter the account's email address and select **Send reset link**.
3. Open the newest password-reset email from IGCSE Library.
4. Select **Reset password**, enter a new password twice and submit the form.
5. Sign in again using the new password.

Passwords must contain 15–128 characters. Opening the email link does not change
the password. Links expire after 30 minutes, work once, and are replaced by a
new link when another email is issued. A new email can be issued once per minute,
up to five times per hour for an account. A separate request limit protects the
public endpoints.

The request screen gives the same confirmation for eligible accounts, unknown
emails and Google-only accounts. This confirmation does not promise an email was
sent to an address that cannot use password recovery.

The reset token is removed from the browser address and kept only in memory
while the form is open. If you refresh or leave the page, reopen the email link.
An expired or used link offers **Request a new link**.

## Email settings

No new environment variables or dependencies are required. Use the same private
settings as welcome and verification emails:

- `SMTP_HOST`
- `SMTP_PORT`
- `SMTP_USER`
- `SMTP_PASSWORD`
- `MAIL_FROM`
- `PUBLIC_BASE_URL`

The intended sender is `hello@igcselibrary.com`. The hosting environment must
contain working, authorised email settings. `PUBLIC_BASE_URL` must be the current
public HTTPS website origin, with no page path, query or fragment. Local HTTP
is accepted only for localhost/loopback testing.

After changing these settings, restart the website. Update `PUBLIC_BASE_URL`
when connecting the final domain. Newly issued emails use the new address;
emails already queued retain their original link.

Until the final domain is connected, use the actual working HTTPS Hostinger
origin in `PUBLIC_BASE_URL`. The authorized sender can remain
`hello@igcselibrary.com`. See [HOSTINGER_ENV.md](HOSTINGER_ENV.md) for provider
settings and [README.md](README.md) for the full launch checklist.

Leave SMTP credentials blank until the mailbox is ready. The website can start
without email settings, but password recovery returns an unavailable message
and verification emails cannot be sent. A settings indicator checks the
configuration format; only a delivered message proves the real mailbox works.

The existing email worker sends reset emails asynchronously. If the provider
temporarily fails, pending emails retry while their links remain valid. Never
share a reset link or put real SMTP credentials in GitHub.

## Accounts and access

A successful reset signs out all existing sessions for that account and does
not sign the customer in automatically. Purchases, invoices, subscriptions,
profile details and email-verification status remain unchanged.

A deactivated customer can reset an existing password. The account remains
deactivated; the usual reactivation confirmation is still required after login.
Recovery is unavailable for accounts awaiting deletion or whose closure/billing
cancellation is still being processed. Resetting a password never restarts billing.

An ordinary password change or an account closure invalidates outstanding reset
links. Backup recovery also removes reset links and pending reset emails, so
restoring a backup cannot revive an old reset link.

Recovery pages and endpoints remain accessible during maintenance. This does
not grant customer access to the rest of the website during maintenance.

## Checks before launch

Using disposable accounts on the hosted website:

1. Request a link and confirm it arrives in the inbox or spam folder.
2. Open it on mobile, choose a new password and sign in with that password.
3. Confirm the old password no longer works and other sessions are signed out.
4. Confirm a used or expired link is rejected.
5. Check recovery for a tutor and the administrator.
6. Check Google-only sign-in still works normally.
7. Restart the app and confirm queued messages are processed on the actual
   hosting plan. Expired links must be replaced, rather than resent.

Automated tests use temporary accounts, databases and a simulated email sender.
They do not prove that the real hosting mailbox delivers messages. Check real
inbox and spam-folder delivery before opening registration or relying on admin
password recovery.
