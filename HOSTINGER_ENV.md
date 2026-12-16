# Hostinger deployment and environment settings

This guide describes this production package. Enter real values privately in
Hostinger; the committed [.env.example](.env.example) deliberately leaves secrets
blank. No production `.env`, database export or uploaded file belongs in the
source upload.

## Application settings

In hPanel, add or manage the Node.js web app and review its build settings:

| Field | Set to |
| --- | --- |
| Framework preset | Other |
| Runtime | Node.js |
| Node.js version | 24 |
| Package manager | npm |
| Build command | `npm run build` |
| Entry file | `start.js` |
| Output directory | Leave unset |

These values match the source: `npm start` runs `node start.js`, and the build
only checks source files. Keep `package-lock.json` in the project so the managed
installation uses the recorded dependency versions. The tests remain in the
package because the build checks some of their source files.

Open **Environment variables** in the Node.js dashboard for the private
configuration. Save changes and restart or redeploy for them to take effect.
Host-provided variables take priority over the application's optional local
`.env` loader. Use the template to copy setting names; keep filled-in files
out of the source upload.

### Required to start a new site

| Variable | Value or rule |
| --- | --- |
| `NODE_ENV` | `production`. This is also the startup default when omitted. |
| `HOST` | `0.0.0.0`; this is the runtime default. |
| `PORT` | Let Hostinger supply it. Do not replace it with a guessed port. The fallback outside managed hosting is `4173`. |
| `DATABASE_DRIVER` | `mysql`; production never falls back to JSON. |
| `APP_DATA_DIR` | Full private, durable server path outside source, `public_html` and `hbuilds`; no symbolic links. |
| `MYSQL_HOST` | Exact host supplied for the database connection. Hostinger's standard same-server instructions use `127.0.0.1`; confirm the value for this app and database. |
| `MYSQL_PORT` | Provider's port; default `3306`. |
| `MYSQL_DATABASE` | Full existing database name, including the hosting prefix. |
| `MYSQL_USER` | Full existing database username, including the hosting prefix. |
| `MYSQL_PASSWORD` | That database user's password. Preserve any intentional spaces. |
| `ADMIN_EMAIL` | Valid administrator email for the first start of an empty database. |
| `ADMIN_PASSWORD` | Unique password of 15–128 characters for that first administrator. |

Create the database and user in hPanel first, or reuse the empty database
already prepared for this site. Confirm the user has permission to create the
application's tables and read/write its data. On first startup, the app creates
`igcse_storage_meta` and `igcse_storage_records` inside that database. You do not
need a SQL import for a new site.

Only the configured administrator is seeded. Production starts with no demo
customer, material, tutor, enquiry or purchase records. It retains default
editable website settings and plans; subscription sales start disabled.
`ADMIN_EMAIL` and `ADMIN_PASSWORD` do not reset an existing account on restart.
Keep the administrator credentials in your private password manager.

### Private storage

Choose the actual durable path available to the hosting account. A layout might
look like this; replace the marked account and hostname with your own values:

```text
/home/<hosting-user>/domains/<current-hostname>/app-data
```

Confirm that the Node.js process can create and read this directory and that a
redeployment does not replace it. The app restricts its directory permissions
and creates `uploads/materials`, `uploads/profile-photos`,
`uploads/tutor-applications` and `backups` beneath it.

Hostinger overwrites `public_html` on deployment and manages source versions
under `hbuilds`. Keep private data outside both. Use one application process per
`APP_DATA_DIR`; its `.app.lock` protects uploads and offline recovery operations.
Use one canonical HTTPS hostname. Hostinger documents that apex and `www` can
start separate processes; confirm aliases redirect at the hosting layer rather
than starting another app against the same private directory.

The legacy `HOSTINGER_PRIVATE_DIRECTORY` alias is optional. Prefer
`APP_DATA_DIR`; if both exist they must identify the same directory. Leave
`STAGING_DB_PATH`, `STAGING_STORAGE_PATH`, staging account credentials and
`TUTOR_APPLICATION_STORAGE_PATH` out of production settings. Production
startup supplies its private upload paths.

### MySQL TLS and backups

| Variable | Value or default |
| --- | --- |
| `MYSQL_SSL` | `true` or `false`; default `false`. Follow the database provider's connection requirements and use verified TLS for a remote connection. |
| `MYSQL_SSL_CA_FILE` | Optional absolute private CA certificate path when the provider supplies one; requires `MYSQL_SSL=true`. |
| `BACKUP_ENABLED` | `true` by default. |
| `BACKUP_INTERVAL_HOURS` | `24` by default; whole number from `1` to `168`. |
| `BACKUP_KEEP_DAILY` | `7` by default; whole number from `1` to `365`. Counts completed sets, including manual sets. |
| `BACKUP_DIRECTORY` | Blank uses `APP_DATA_DIR/backups`. An override must be private and separate from source and uploads. |

TLS verification stays enabled when MySQL TLS is selected. A custom CA file
must be a private regular file, at most 1 MB, outside source and public hosting
folders. The settings parser does not infer TLS requirements from a hostname;
confirm the provider's requirements before connecting.

See [STORAGE_BACKUPS.md](STORAGE_BACKUPS.md) for retention, offsite copies,
recovery commands and the managed-hosting recovery limitation.

## Website origin and email

| Variable | What to enter |
| --- | --- |
| `PUBLIC_BASE_URL` | Current public HTTPS origin, such as the working Hostinger address. No path, query, fragment or embedded credentials. Set before email or payments launch. |
| `COOKIE_SECURE` | `true`. Production session cookies require HTTPS. |
| `SMTP_HOST` | Actual sender mailbox provider's SMTP hostname. |
| `SMTP_PORT` | Provider's port. Template uses `465` for implicit TLS; code defaults to `587` and requires STARTTLS on ports other than `465`. |
| `SMTP_USER` | Authorized mailbox login, normally the full mailbox address. |
| `SMTP_PASSWORD` | Mailbox's SMTP password or provider-issued application password. |
| `MAIL_FROM` | Authorized sender `hello@igcselibrary.com`. Plain address only. |
| `TUTOR_APPLICATION_ADMIN_EMAIL` | Optional owner notification recipient; blank uses the existing administrator email. |

If the mailbox uses **Hostinger Email**, the current provider instructions list
`smtp.hostinger.com` and port `465`. Another provider, including Titan, can use
different settings; confirm the mailbox product before entering credentials.

Configure the sender domain's required authentication records with the mailbox
provider, then test real inbox delivery. A configured indicator checks settings
format; it does not prove successful login or delivery.

Before the final domain exists, use the actual working HTTPS Hostinger address
for `PUBLIC_BASE_URL`. SMTP can use `hello@igcselibrary.com` even while the web
app uses the Hostinger address, provided that mailbox and sender domain are
authorized. Restart after changes. Newly generated links use the new origin;
already queued emails can keep an older one.

Without complete SMTP settings and a valid origin, verification and password
recovery remain unavailable. New customers can browse but cannot pay until
verified. Read [PASSWORD_RECOVERY.md](PASSWORD_RECOVERY.md) for delivery checks.

## Stripe and Google

These values can remain blank during storage and content preparation. They are
not required for startup.

| Variable | Purpose |
| --- | --- |
| `STRIPE_PUBLISHABLE_KEY` | Stripe publishable key matching the selected test or live secret key. |
| `STRIPE_SECRET_KEY` | Matching private server API key. |
| `STRIPE_WEBHOOK_SECRET` | Signing secret for the registered endpoint in the same Stripe environment. |
| `GOOGLE_CLIENT_ID` | Google OAuth Web client ID; no client secret is used by this app. |

Matching test Stripe keys are supported for owner-controlled prelaunch checks.
The UI identifies sandbox mode. Public commercial launch requires live keys,
the live endpoint's signing secret, and the checks in
[STRIPE_PAYMENT_SETUP.md](STRIPE_PAYMENT_SETUP.md). Leave all three Stripe
values blank until intentionally configuring payments.

For Google, create a Web application client and add the current HTTPS origin
under **Authorized JavaScript origins**. Include the scheme and hostname, with
no path. Add the final domain origin when it is connected. This app uses the
Google Identity Services browser flow and verifies ID tokens on the server; it
does not use a client secret or an OAuth redirect callback. Confirm the consent
screen, audience/test-user and publishing requirements in your Google project.

Leave `GOOGLE_CLIENT_ID` blank until that setup is ready. Do not assume an origin
change is complete until sign-in works from the actual deployed page.

## Restart, readiness and hosting checks

The runtime binds Hostinger's assigned port before opening MySQL. While storage
and the backup scheduler initialize, requests receive `503` with `Retry-After`.
The log reports **IGCSE Library is ready.** once startup finishes. Persistent
startup failures close the listener; inspect the fixed diagnostic in runtime
logs and correct the named setting.

Check `/api/status`, administrator sign-in, a private upload, restart persistence
and redeployment persistence. Do not interpret a successful build as a working
database connection.

The managed Web/Cloud service currently has no app Stop control and does not
support npm commands through SSH. Confirm Node.js command-line access separately. Hostinger also does not guarantee continuous
background workers, and applies a 120-second request limit. Verify the actual
email queue, account maintenance and backup behavior under this plan.
The app's offline backup/restore scripts need a stopped process and a compatible
Node.js command line. Arrange and prove that recovery procedure with Hostinger
or an isolated recovery environment before launch.

## Official references

- [Hostinger: deploy and manage Node.js settings](https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/)
- [Hostinger: managed Node.js service limits](https://www.hostinger.com/support/hostinger-node-js-limits-for-web-and-cloud-plans/)
- [Hostinger: connect MySQL to a Node.js app](https://www.hostinger.com/support/connecting-a-hostinger-mysql-database-to-a-node-js-application/)
- [Hostinger: email client and SMTP settings](https://www.hostinger.com/support/4430453-how-to-set-up-hostinger-email-on-your-applications-and-devices/)
- [Google: Web client ID and JavaScript origins](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)
