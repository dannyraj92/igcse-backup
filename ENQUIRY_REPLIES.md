# Reply to a tuition enquiry

1. Sign in as an admin and open **Admin Dashboard → Enquiries**.
2. Select **View submission** beside the request. The popup shows the full saved
   form, including the contact number, tutor choice, preferred times and notes.
3. Select **Quick reply**. The recipient is the email address saved on that
   enquiry; it cannot be changed in this popup.
4. Check the subject and write your message.
5. Select **Send email** once and wait for the result.

Replies use plain text. The subject can contain up to 160 characters on one line,
and the message can contain up to 5,000 characters. The form keeps your draft if
validation fails.

## Email setup

The website reuses the email service already used for tutor applications.
No new environment variable names or npm dependencies are required.

Fill these existing settings in your private `.env`, or in the hosting
provider's private environment settings:

| Setting | What to enter |
|---|---|
| `SMTP_HOST` | Your email provider's SMTP server |
| `SMTP_PORT` | The port supplied by the provider, usually 465 or 587 |
| `SMTP_USER` | The mailbox or SMTP login |
| `SMTP_PASSWORD` | Its SMTP password or app password |
| `MAIL_FROM` | The sender email address approved by that provider |

Restart the website after changing these settings. Keep the real values out
of GitHub and shared documents. Without the settings, enquiries still save,
but the reply popup explains the problem and disables **Send email**.

The sender is **IGCSE Library** using `MAIL_FROM`. Replies go only to the saved
enquiry contact. The reply form does not accept alternative recipients, CC or
BCC addresses.

## Understand the result

- **Email sent** means the provider accepted the message. It does not guarantee
  delivery to the inbox; spam filtering, later rejection or an incorrect customer
  address can still prevent delivery.
- **Check email status** checks the same request without automatically sending
  another copy. Use it if the browser loses the response or processing continues.
- **Unconfirmed** means acceptance could not be established. Check your provider's
  mail logs before using **Compose another email**, since an SMTP timeout can
  happen after a message was accepted.
- **Compose another email** deliberately starts a separate reply. It is offered
  after a completed or unconfirmed result, not while a request is still pending.

The server records a request reference before contacting the email provider.
Repeated requests with that same reference do not send the email again, including
after a server restart. A request left pending after an interrupted send needs
an administrator to check the provider before deciding whether to start a new
reply. Reopening the popup starts a fresh composition.

## Storage and access

The message, recipient, subject, admin account reference, timestamps and sending
status are saved with the enquiry in the existing private database. Only admins
can access the enquiry data or send replies. Customer and tutor accounts cannot.
SMTP errors and credentials are not returned to the browser or logged by this
feature.

Sending a reply does not change the enquiry's New, Contacted, Matched or Closed
status. Update that separately when appropriate.
