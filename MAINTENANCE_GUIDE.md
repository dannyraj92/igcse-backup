# Admin Dashboard: maintenance mode

## Open the controls

1. Sign in through `/admin#/admin`.
2. Open **Admin Dashboard → Website Pages → Maintenance**.
3. Select **Maintenance Page** and edit the settings or page text.
4. Select **Save maintenance settings**. Changes take effect only after saving.

Maintenance contains two tabs: **Maintenance Page** and **Email Templates**.
The first opens by default. Switching tabs keeps unsaved drafts; each tab has
its own save controls.

## Pause and reopen the website

Turn **Maintenance mode** on and save to show visitors the existing purple book
maintenance page. Customers and tutors cannot browse, open materials, submit
ordinary forms or start a checkout while maintenance is on. Admins can continue
using the website and dashboard. Email verification, resend requests and
password-recovery pages remain available. Verifying an email or resetting a
password does not bypass maintenance or sign anyone in.

To reopen early, turn **Maintenance mode** off and save. This overrides the timer.
The mode starts off when this feature is first installed.

The maintenance page includes **Admin sign-in**. You can also always use
`/admin#/admin`, including after a restart. The existing `/#/admin` link forwards
to that sign-in page during maintenance when JavaScript is available.

## Optional timer

1. Turn on **Enable timer**.
2. Enter **months, days, hours and minutes**. Unused units can stay at zero.
   At least one unit must be greater than zero when enabling timed maintenance.
3. Choose what happens when the timer ends:
   - **Automatic:** the public website reopens.
   - **Manual:** the countdown finishes, but maintenance stays on until an admin
     turns it off and saves.
4. Turn on **Maintenance mode** and save to start the timer.

Months are calendar months. If the destination month is shorter, its last day
is used. For example, one month from 31 January ends on 28 February (29 in a leap
year). Days, hours and minutes are then added. The saved end date is shown in the
dashboard using your browser's local time.

Saving only page text does not extend a running timer. Changing its duration
restarts it when saved. To restart without changing the duration, select
**Restart the timer from now when I save**. Turning the timer off removes the
countdown and keeps maintenance on until you turn maintenance off.

Visitors see a countdown when a timer is running. In manual mode the page
explains that an administrator must finish maintenance before reopening.

## Edit the page

The Maintenance Page tab lets you edit the status line, heading, main message, retry
button, thank-you message, book title, book caption and footer message. Plain text
and line breaks are supported; HTML and scripts are never executed.

Save first, then select **Preview saved page**. Previewing does not turn
maintenance on or change the timer.

## Edit welcome and verification emails

The **Email Templates** tab inside Maintenance lets you edit the
welcome and resent email subjects, greeting, message, button text, footer and
support email. It does not change the maintenance switch or timer.

Use **Preview email** to see a sample draft or **Send test email** to send it
only to your signed-in admin email. Neither action verifies an account or
saves the draft. **Restore default** also changes only the draft; select
**Save email template** to keep it. Saved changes apply to future emails;
queued messages keep their original wording.

The editor includes separate wording for **Google welcome** emails. New Gmail
and Google Workspace customers receive this welcome without another verification
step. Choose the email type under **Email to preview or test** to check either
version. The greeting, footer and support address apply to both.
Password-reset emails use the separate recovery flow; this editor does not
change their wording. See [PASSWORD_RECOVERY.md](PASSWORD_RECOVERY.md).

See [EMAIL_VERIFICATION.md](EMAIL_VERIFICATION.md) for the fields, private SMTP
settings and delivery checks. A provider accepting a test email does not
guarantee inbox delivery. Complete a real mailbox check before deployment.

## Data, payments and deployment

Settings and the end date are stored in MySQL with the other site records.
Preserve the existing database and private `APP_DATA_DIR` across restarts and
redeployments. Maintenance adds no separate environment settings.
Customer data, PDFs, purchases and invoices are preserved.

Deploy the complete package using Node.js 24 and `start.js`, with private
uploads outside the source and public hosting directories. Follow
[README.md](README.md) and [HOSTINGER_ENV.md](HOSTINGER_ENV.md) for production
settings and hosting limits. Use [STORAGE_BACKUPS.md](STORAGE_BACKUPS.md) for
backup and recovery operations; maintenance mode does not stop the application
or replace the offline recovery procedure.

Stripe's signed webhook endpoint continues working during maintenance, including
payment confirmations from checkouts opened earlier. Webhook signature
verification and normal access checks still apply.

Automatic expiry is checked on server requests, including visitor status polls.
If the server was stopped at the deadline, the first request after restart
reopens the website. Open visitor pages check the server every ten seconds and
refresh when maintenance ends. Already open website tabs also check every ten
seconds; their next API request is blocked immediately while maintenance is on.
The server cannot erase a document that was already rendered on someone's screen.

Public page requests return HTTP 503 with `Retry-After` and no-cache headers.
Keep HTML and `/api/*` excluded from any external CDN caching so customers receive
the current setting.

The integrated page is rendered by `maintenance.js`, with `maintenance.css`
and `maintenance-page.js`. All three files are included in this package.
