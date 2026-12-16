# Be a tutor — setup and handover

## What is ready

Open **Online Tuition → Be a tutor**, or use the **Be a tutor** footer link.
On the deployed website, the page path is:

```text
/#/be-a-tutor
```

Applicants do not need an account. The form collects:

- Full name
- Email address and a separate phone number
- Qualifications and teaching experience
- Mathematics, Additional Mathematics, Physics and Science selections
- Year 7, Year 8, Year 9, Year 10 and Year 11 selections
- Optional profile photo: JPG or PNG, maximum 2 MB
- Resume/CV: PDF, DOC or DOCX, maximum 5 MB
- Permission to use these details and files to review the application

All fields except the profile photo are required. Applicants must choose at least one subject and year.
A thank-you message and application reference appear after a successful save.
The form does not take payment or create a login.

### Validation

The form and server use the same checks:

- Full name, qualifications and experience cannot be blank or whitespace-only.
  Names must contain a letter. The limits are 100 characters for names and
  5,000 characters each for qualifications and experience.
- Email addresses must have a valid format, including a domain such as
  `example.com`. Spaces, repeated dots and malformed domain names are rejected.
- Phone numbers must contain 7–15 digits. Local and international formats are
  accepted, with optional spaces, hyphens and balanced area-code brackets.
  A single `+` is allowed only at the start; letters and repeated-digit dummy
  numbers are rejected.
- At least one listed subject and one listed year group must be selected.
- The applicant must tick the consent checkbox and upload a readable CV.
  CVs must be PDF, DOC or DOCX, up to 5 MB; the server checks the actual file.
- The profile photo stays optional. If supplied, it must pass the existing
  JPG/PNG, image-content and 2 MB checks.

These are format checks, not email or phone ownership verification. They do not
send an OTP or confirm that a mailbox or phone number is active.

## Where applications go

The submitted fields are saved as private `tutors` records in the production
MySQL database. Production does not use a JSON database in the source folder.
Use [README.md](README.md) and [HOSTINGER_ENV.md](HOSTINGER_ENV.md) for the
Node.js 24 runtime, `start.js` entry file and required database settings.

| Form field | Private tutor record |
|---|---|
| Full name | `name` |
| Email address | `email` |
| Phone number | `mobileNumber` |
| Qualifications | `qualifications` |
| Experience | `experience` |
| Subjects taught | `subjects` |
| Year groups taught | `yearGroups` |
| Profile photo (optional) | `profilePhoto` file details, or `null` when omitted |
| Resume/CV | `resume` file details |

New applications have `applicationStatus: pending`. They do not appear on
public pages or in the public catalogue.

## How the owner reviews an application

1. Sign in to the **Admin Dashboard**.
2. Open **Tutor applications**.
3. Select **View application**.
4. Review the applicant's details, optional photo and CV. If no photo was
   provided, the review screen shows their initials.
5. Select **Approve application** or **Decline application**.
6. An approved applicant appears under **Tutors**.
7. If the tutor needs material-upload access, select **Create tutor login**.
   Set an initial password, share it privately and ask the tutor to change it.

Approval alone does not create a login, publish a profile or send an approval
email. The automatic applicant email confirms receipt of the application,
not acceptance as a tutor. Contact applicants separately about the decision.
Declined or pending applicants cannot be given a tutor login through this flow.

The owner can edit qualifications, experience, year groups and contact details
in the private tutor editor. Editing details preserves the uploaded files.
To publish an approved tutor's teaching details and optional photo, use
**Website Pages → Online Tuition → Edit profile**, select
**Show profile on tuition pages**, and save. Contact details and CVs remain
private.

## Where the files are stored

The production runtime creates this private folder beneath the configured,
durable `APP_DATA_DIR`:

```text
APP_DATA_DIR/uploads/tutor-applications
```

Files use random names, not the applicant's name. Photos are converted to PNG
and resized to a maximum of 1200 pixels per side. The uploaded CV is retained.
File permissions are private to the server's operating-system user.

Only a signed-in admin can use the protected application photo and CV routes. Customers,
tutors and anonymous visitors cannot access them. CV download is allowed for
the owner to review applications; it does not change customer learning-material
viewing and printing rules.

Keep `APP_DATA_DIR` outside the source checkout, public hosting folders and
deployment replacement directories. Do not configure legacy per-feature
storage overrides in production; the runtime supplies the upload paths.
Preserve the existing MySQL database and uploads across deployments and back
them up together using [STORAGE_BACKUPS.md](STORAGE_BACKUPS.md).

File validation is not an antivirus scan. Before public launch, arrange malware
scanning for applicant documents, review the privacy/retention policy, and add
hosting-level upload and abuse limits. Never enable macros in an applicant's
Word document. The current anonymous upload limit uses the server's observed
IP address; a reverse proxy needs an appropriately configured hosting-level
limit so it does not group every visitor under one IP.

## Connect application emails

Applications can save while email sending is unavailable. Check their email
statuses in the dashboard rather than assuming a message was delivered.
Follow [HOSTINGER_ENV.md](HOSTINGER_ENV.md) for the sender mailbox, TLS settings
and domain authentication. Enter the values privately in Hostinger's
environment settings:

| Setting | What to enter |
|---|---|
| `SMTP_HOST` | Your provider's outgoing email server |
| `SMTP_PORT` | The provider's port, normally 465 or 587 |
| `SMTP_USER` | The sending mailbox's sign-in username |
| `SMTP_PASSWORD` | Mailbox password or the provider's app password |
| `MAIL_FROM` | Authorized plain sender address `hello@igcselibrary.com` |
| `TUTOR_APPLICATION_ADMIN_EMAIL` | Owner notification address; blank uses the owner account's email |
| `PUBLIC_BASE_URL` | Current working HTTPS website origin used for dashboard links |

Do not enter your Stripe key or website-login password as the email password.
Do not put these values in `app.js`, documentation, screenshots or a public
hosting folder. Do not send passwords in chat.

Restart the server after filling the settings. Queued emails are then processed
automatically while the server runs. A new application queues:

1. An owner notification with the applicant's contact details and a dashboard
   link. The private files are not attached to the email.
2. An applicant email thanking them and confirming receipt.

Emails use encrypted SMTP: port 465 uses TLS directly; other ports require a
TLS upgrade before login. Use the settings supplied by your provider. Configure
the provider's sender-domain authentication records before live use.
Use the current working HTTPS Hostinger origin until the final domain is
connected; update `PUBLIC_BASE_URL` and restart when the origin changes.
Already queued emails can retain their previous links.

## Check that emails work

1. Use an isolated test site with disposable data and test mailboxes you control.
2. Configure that site's email settings using [HOSTINGER_ENV.md](HOSTINGER_ENV.md).
3. Submit one application with a test CV. A profile photo is optional.
4. Check the owner mailbox and applicant mailbox, including spam.
5. Open **Tutor applications → View application** to check both email statuses.
6. If either is pending, check the settings and select **Retry pending emails**.

Once a provider accepts an email, it is not intentionally resent by a retry.
Acceptance does not guarantee inbox delivery. If the connection breaks after
acceptance, a later retry can still produce a duplicate email; SMTP cannot
guarantee exactly-once delivery.

Queued emails persist in the private database. Failed messages are retried with
increasing delays while the server runs. Missing credentials
do not discard applications. Pending entries and document files currently remain
until a retention/deletion workflow is implemented.
Verify queue processing after restart on the actual hosting plan. Managed
hosting does not guarantee a continuously running background worker; see
[README.md](README.md) for the launch checks.

The automated tests use disposable data and fake email transports. They do not
send real emails or add test applicants to your normal website database.

## Technical files

- `app.js`: form, navigation links, thank-you message and owner review screens
- `application-validation.js`: shared required-field, email, phone and selection checks
- `server.js`: public submission and protected owner endpoints
- `tutor-applications.js`: field validation, image conversion and private files
- `email-service.js`: SMTP sending and persistent email queue
- `tests/tutor-applications.test.js`: submission, privacy, approval and email tests

For a local checkout with Node.js 24, run:

```bash
npm ci
npm run build
npm test
```

Deploy the complete production package, not these feature files alone.
Hostinger's entry file is `start.js`; the build checks syntax and creates no
static output directory. The committed lockfile and `.npmrc` use the public npm
registry. Hostinger installs dependencies from the package; keep real settings,
local dependencies and private uploads out of the source upload.
