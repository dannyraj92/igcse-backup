# Edit the website in the Admin Dashboard

Sign in at `/admin#/admin`, then choose **Website Pages**.
All page content editors are grouped here.

| Page tab | What you can edit |
| --- | --- |
| Homepage | Main heading, introduction, book text and homepage subject cards |
| About | Page heading, introduction and sections |
| Contact and FAQs | Heading, introduction, email, optional phone number, opening hours and questions with answers |
| Policies and terms | Heading, introduction and policy sections |
| Online Tuition | Public tutor profiles, profile visibility and About the Tutor text formatting |
| Maintenance | Maintenance page text, on/off switch, timer, automatic/manual reopening and welcome email template |

## About, Contact and FAQs, and Policies and terms

1. Choose the page tab.
2. Change its heading, introduction and other fields.
3. Use **Add section** or **Add question** to add content.
4. To remove a section or question, select its **Remove** button.
5. Select **Save page** to publish the changes.
6. Select **View saved page** to check the public result in another tab.

You can add up to 20 sections or questions per page. Use blank lines between
paragraphs. The editor accepts plain text; HTML and scripts are displayed as text.
Email and phone numbers are checked before saving.

Draft text stays in the current admin session when you switch page tabs.
**Discard changes** restores the last saved version of the selected page.
Refreshes, sign-out or closing the tab discard unsaved drafts.
Adding or removing a draft section has no public effect until **Save page**.

The initial content matches the existing pages. Replace the policy placeholders
with your business's approved wording before launch. Contact FAQs are editable
content: review their answers if you later change your sales or subscription model.

## Existing editors

- **Homepage:** use **Save homepage** for the text. Subject cards keep their
  existing Save, Show/Hide and ordering controls.
- **Online Tuition:** select **Edit profile**, change public teaching details,
  then select **Save profile**. Private contact details and account settings are
  managed under **Tutors**. **Format text** retains the existing formatting
  controls and **Save formatting** button.
- **Maintenance:** choose **Maintenance Page** or **Email Templates**.
  Maintenance Page opens first; use **Save maintenance settings** there. The existing timer,
  preview and admin access work as before. The **Email Templates** tab
  has its own **Save email template**, **Preview email**, **Send test email** and
  **Restore default** controls. Restoring defaults needs a save; previewing and
  testing do not save. Switching tabs preserves unsaved drafts.
  See [MAINTENANCE_GUIDE.md](MAINTENANCE_GUIDE.md) and
  [EMAIL_VERIFICATION.md](EMAIL_VERIFICATION.md).

## Business tools

Materials and PDF uploads, pricing and sales settings, customer accounts, tutor
applications and login accounts, enquiries and commission reports remain in
their own dashboard sections.

Changing an information page does not change prices, customer access, payments,
PDF files or policy acceptance records. This editor publishes page text only.

## Storage and deployment

The three information pages are saved as `websitePages` in the existing private
database. Installing the update adds defaults once without replacing existing
records. Saved pages survive restarts and redeployments when the database path
uses persistent private storage.

The welcome email template is saved separately as `signupEmailTemplate` in the
same private database. SMTP settings and `PUBLIC_BASE_URL` stay in private
environment settings. No new `.env` keys or dependencies are needed.

Deploy the complete updated source, including `website-pages.js`,
`email-verification.js` and `signup-email.js`, alongside the existing server and
assets. Final implementation and mailbox checks remain required before
deployment. The update folder is refreshed only when requested.
