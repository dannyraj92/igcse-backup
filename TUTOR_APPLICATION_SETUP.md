# Be a tutor — setup and handover

## What is ready

Open **Online Tuition → Be a tutor**, or use the **Be a tutor** footer link.
The local address is:

```text
http://127.0.0.1:4173/#/be-a-tutor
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

This website is a custom Node.js app, not WordPress. It does not have WordPress
Custom Post Types. The submitted fields map to the existing private `tutors`
records in:

```text
/Users/daniel.raj/igcse-library/data/staging-db.json
```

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

## Where the files are stored

Default private folder:

```text
/Users/daniel.raj/igcse-library/storage/tutor-applications
```

Files use random names, not the applicant's name. Photos are converted to PNG
and resized to a maximum of 1200 pixels per side. The uploaded CV is retained.
File permissions are private to the server's operating-system user.

Only a signed-in owner can use the protected photo and CV routes. Customers,
tutors and anonymous visitors cannot access them. CV download is allowed for
the owner to review applications; it does not change the print-only rules for
customer learning materials.

`TUTOR_APPLICATION_STORAGE_PATH` can select another private folder. Leave it
blank for the default. If `STAGING_STORAGE_PATH` changes, the default application
folder sits beside that material-storage folder. Keep both outside your host's
public web folder. Back up application files with the private database.

File validation is not an antivirus scan. Before public launch, arrange malware
scanning for applicant documents, review the privacy/retention policy, and add
hosting-level upload and abuse limits. Never enable macros in an applicant's
Word document. The current anonymous upload limit uses the server's observed
IP address; a reverse proxy needs an appropriately configured hosting-level
limit so it does not group every visitor under one IP.

## Connect application emails

Email sending is implemented, but is not connected on this Mac: the email
credentials are blank. Applications still save and both emails remain queued.
There is no charge or paid email service configured by this change.

Ask your email provider for the SMTP settings for the mailbox you want the
website to send from. SMTP means the connection the website uses to send email.
Enter the values privately in:

```text
/Users/daniel.raj/igcse-library/.env
```

| Setting | What to enter |
|---|---|
| `SMTP_HOST` | Your provider's outgoing email server |
| `SMTP_PORT` | The provider's port, normally 465 or 587 |
| `SMTP_USER` | The sending mailbox's sign-in username |
| `SMTP_PASSWORD` | Mailbox password or the provider's app password |
| `MAIL_FROM` | The authorized sending email address, without a display name |
| `TUTOR_APPLICATION_ADMIN_EMAIL` | Owner notification address; blank uses the owner account's email |
| `PUBLIC_BASE_URL` | The website address, so the owner email links to the correct site |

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

## Check that emails work

1. Use a separate staging copy and test mailboxes you control.
2. Connect that copy's email settings.
3. Submit one application with a test CV. A profile photo is optional.
4. Check the owner mailbox and applicant mailbox, including spam.
5. Open **Tutor applications → View application** to check both email statuses.
6. If either is pending, check the settings and select **Retry pending emails**.

Once a provider accepts an email, it is not intentionally resent by a retry.
Acceptance does not guarantee inbox delivery. If the connection breaks after
acceptance, a later retry can still produce a duplicate email; SMTP cannot
guarantee exactly-once delivery.

Queued emails persist in the private database. Failed messages are retried with
increasing delays, up to once per day, while the server runs. Missing credentials
do not discard applications. Pending entries and document files currently remain
until a retention/deletion workflow is implemented.

The automated tests use disposable data and fake email transports. They do not
send real emails or add test applicants to your normal website database.

## Technical files

- `app.js`: form, navigation links, thank-you message and owner review screens
- `application-validation.js`: shared required-field, email, phone and selection checks
- `server.js`: public submission and protected owner endpoints
- `tutor-applications.js`: field validation, image conversion and private files
- `email-service.js`: SMTP sending and persistent email queue
- `tests/tutor-applications.test.js`: submission, privacy, approval and email tests

Run:

```bash
npm ci
npm run check
npm test
```

The new dependencies are Nodemailer for SMTP and a direct canvas dependency for
photo validation. No WordPress plugin is needed for this app.

The dependency lock file currently points to the npm registry configured on
this Mac. Before installing on an external host, have the deployer confirm the
host can reach that registry or prepare a verified, compatible public-registry
lock file. Do not copy private registry credentials into the website files.
