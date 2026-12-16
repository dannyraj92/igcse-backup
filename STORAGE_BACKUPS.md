# Storage and backups

This production package stores records in MySQL and uploaded files in private
durable storage. See [HOSTINGER_ENV.md](HOSTINGER_ENV.md) for all deployment
settings and [PASSWORD_RECOVERY.md](PASSWORD_RECOVERY.md) for password recovery.
The storage tests use temporary data; the real Hostinger connection, private
paths, backup schedule and recovery procedure still need to be checked on
your hosting account.

## What is stored where?

With `DATABASE_DRIVER=mysql`, the website saves customer accounts, password
hashes, purchases, invoice records, enquiries and editable website settings in
your Hostinger MySQL database. Login sessions are saved there too.

Uploaded PDFs, profile photos and tutor application files stay in a separate
private folder on Hostinger. Files must be outside `public_html`, `hbuilds`,
the source-code checkout and any folder replaced during deployment.

An example layout is:

```text
app-data/
  .app.lock
  uploads/
    materials/
    profile-photos/
    tutor-applications/
  backups/
    backup-.../
      database.json
      manifest.json
      uploads/
```

The live database is MySQL. The `database.json` file above is a private recovery
export, created only inside a backup set.

The website continues checking access before serving uploaded materials.
The database, original uploads and backup sets must never be uploaded to
GitHub or exposed as public website files.

## Set up Hostinger storage

1. Keep the empty MySQL database and username you created in Hostinger.
2. Save the full database name and username, including Hostinger's prefix.
3. In Hostinger, confirm the database host and port available to the Node.js
   application. Use those exact values; do not assume `localhost` is correct.
4. Choose a dedicated, writable private folder that survives redeployment.
   Verify that this location is outside the deployment and public folders.
5. Enter the settings privately through Hostinger's environment settings or
   the private `.env` file.

The required setting names are:

```dotenv
NODE_ENV=production
DATABASE_DRIVER=mysql
MYSQL_HOST=
MYSQL_PORT=3306
MYSQL_DATABASE=
MYSQL_USER=
MYSQL_PASSWORD=
MYSQL_SSL=false
APP_DATA_DIR=
BACKUP_ENABLED=true
BACKUP_INTERVAL_HOURS=24
BACKUP_KEEP_DAILY=7
ADMIN_EMAIL=
ADMIN_PASSWORD=
```

Set `ADMIN_EMAIL` to your administrator's email and `ADMIN_PASSWORD` to a
unique password of 15–128 characters before the first production start.
They create the initial administrator in an empty database. Changing these
settings later does not overwrite an existing administrator or reset their
password. Never put this password in GitHub.

Set `MYSQL_SSL` according to the connection provided by Hostinger. Remote
database connections must use verified TLS; certificate checks are never
disabled. Keep database credentials private.

`APP_DATA_DIR` must be the full server path to your chosen private folder.
For example, replace the marked parts below with the actual hosting account
and current hostname:

```text
/home/<hosting-user>/domains/<current-hostname>/app-data
```

Confirm that the Node.js application can read and write this location and
that the host preserves it during restart and redeployment. Symbolic links
in private storage paths are rejected.

If your settings still include `HOSTINGER_PRIVATE_DIRECTORY`, remove that old
variable or give it the same path as `APP_DATA_DIR`.

The application creates its own upload and backup subfolders there.
It creates the required database tables when it first starts. A fresh
production database contains only the configured administrator, without
demo customers or demo transactions.

Use these Hostinger Node.js deployment settings:

- Node.js version: **24**
- Build command: `npm run build`
- Entry file: `start.js`
- Output directory: leave unset

This website runs as a Node.js application; the build checks source files
and does not generate a static output folder. `npm start` uses the same
`start.js` entry point.

The app refuses to open a second process using the same private data folder.
During startup it binds the assigned port, returns a temporary retry response
until storage is ready, and then serves the website. An ongoing startup error
must be resolved in the runtime logs.

## Automatic backups

With backups enabled, the running application makes recovery sets at the
configured interval. Each set includes a consistent database export and all
private uploaded files. It pauses storage-changing work while taking that
copy, verifies its checksums, and publishes the completed set together.

Website requests wait while this copy holds the storage lock. With a large
upload library, the copy can take long enough for some requests to time out.
Measure backup duration with your expected upload volume on Hostinger before
opening the site to customers.

`BACKUP_KEEP_DAILY=7` keeps the latest seven completed backup sets. It is a
count, not seven guaranteed distinct calendar days: extra manual backups also
count towards retention. Failed or incomplete copies do not replace a valid
backup. Old completed sets are removed only after a new set is complete.

Backups run while the Node.js application is running. An application that is
stopped or sleeping cannot take a scheduled copy. After deployment, confirm
that a new completed backup appears and check it regularly. A server backup
alone does not protect against losing that server or hosting account; keep a
second private copy on another computer or storage provider.

Hostinger's managed Web/Cloud limits do not guarantee continuous background
workers. Treat the configured daily interval as a schedule to verify on the
actual plan. Monitor the age of completed backups and arrange an independent
recovery copy if the managed app cannot meet the required schedule.

Backups contain customer and payment records, password hashes and private
materials. Store downloaded copies privately and remove old copies according
to the same retention policy.

## Confirm the hosting recovery procedure

The offline commands below require a stopped application and a compatible
Node.js command line with the same private settings. Hostinger's current
managed Web/Cloud documentation says its app dashboard has no Stop control
and npm commands cannot run through SSH. Confirm Node.js command-line access
separately. Do not assume
these commands can be run in that dashboard or SSH session.

Before launch, agree and test a recovery procedure with Hostinger or use a
separate, isolated recovery environment that can securely reach the intended
database and private upload files. Confirm how the live process is stopped,
how its private settings become available to the recovery tools, and how the
database and uploads are restored together. Maintenance mode alone does not
stop the process or release the storage lock.

See the official [Hostinger service limits](https://www.hostinger.com/support/hostinger-node-js-limits-for-web-and-cloud-plans/)
and [Node.js app controls](https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/).

## Make a manual backup

Run these terminal commands from the matching project folder in the confirmed
recovery environment, with the intended private environment settings available.

1. Confirm the Node.js application has stopped using the hosting procedure
   established above.
2. Run:

   ```bash
   node scripts/storage-backup.js --offline
   ```

3. The command prints the completed backup directory after checking it.
4. Copy the entire backup directory to private storage outside Hostinger.
5. Start the application again.

The command acquires the same private process lock as the application. It
refuses to continue while another app or storage command holds that lock.
Never remove a lock while its process may still be running. After a crash,
verify that the old process has stopped before manually removing a stale
`.app.lock` file.

The command backs up an existing database. It does not create demo data or
silently initialise a missing database. For recovery into a new replacement
database, initialise the application tables once with the private production
settings, stop the application, then follow the restore steps.

## Restore a backup

Restoration replaces the database and private uploads with an earlier copy.
Use it only while the application is stopped.

1. Keep a separate copy of the current database and uploaded files before
   restoring, when they are still readable.
2. Stop the Node.js application.
3. Upload the complete recovery directory into a private location.
4. Run the command below, replacing the path with the recovery directory:

   ```bash
   node scripts/storage-restore.js --offline --confirm-restore /absolute/path/to/backup
   ```

5. The command validates every file against the backup manifest before
   replacing anything. A normal database failure rolls the database and
   uploads back to their previous state. If it reports that rollback also
   failed, keep the application stopped and preserve all recovery folders
   for administrator recovery.
6. Keep public access restricted while starting and checking the restored app.
   Review accounts, purchases, invoices, maintenance settings and a PDF before
   reopening it to customers.
7. Reconcile any payments, refunds and account deletions that happened after
   the backup was taken. A recovery copy can otherwise bring back records
   that were subsequently deleted or miss more recent purchases.
8. Check queued emails and the sender mailbox before retrying older messages.
   A message recorded as `sending` may already have been accepted by the mail
   provider before the process stopped. It is deliberately not automatically
   resent. Likewise, restoring an older pending email can resend a message
   that was delivered after that backup. Do not reset every email to pending;
   confirm delivery individually before retrying.

Customers must sign in again after restoration. Old sessions, verification
links and password-reset links are not revived. Unverified customers can
request a new verification email.

Checksums detect missing or changed backup files. They are not proof that an
untrusted third party created a legitimate backup, so restore only your own
private recovery sets.

## Before opening the website to customers

Check that:

- Accounts and purchases remain after restarting the app.
- Uploaded PDFs and photos remain after redeployment.
- A completed backup contains the database and all uploaded files.
- A test restore brings back the matching invoice records and PDFs.
- Backup and original file paths cannot be opened through a public URL.
- Backup copies exist outside the hosting account.
- The actual hosting plan supports the agreed stopped-app recovery procedure
  and the required backup frequency.

Stripe live keys and the final Google configuration can be supplied later.
