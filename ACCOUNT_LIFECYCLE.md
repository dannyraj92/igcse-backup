# Customer deactivation and deletion

Customers can find both options at **Profile → Account controls**.

## Deactivate an account

1. Choose **Deactivate account** and confirm.
2. The website blocks private access and signs the customer out.
3. All subscriptions are cancelled immediately. Existing open checkout pages are expired.
4. The customer appears under **Admin Dashboard → Customers → Deactivated Users**.
5. On their next password or Google sign-in, they see **“Do you want to reactivate your account?”**
6. Confirming restores the account. It does not restart subscriptions or billing. Previously purchased individual materials are available again.

If Stripe cannot confirm cancellation, the website keeps the account restricted
and displays a pending message. It retries automatically and also offers a retry
button. It does not claim cancellation is complete while billing is unconfirmed.

## Delete an account

1. Choose **Delete account** and confirm.
2. Private access is blocked and subscriptions are cancelled.
3. The account appears under **Admin Dashboard → Customers → Past Customers**,
   with its scheduled deletion date.
4. The admin can use **Permanently delete** to remove it earlier, after billing
   cancellation is confirmed.
5. Otherwise it is permanently removed 60 days after the customer's request.

Deletion requests cannot be reactivated. The email stays reserved until the
account is permanently removed. After that, the customer can sign up again with
the same email or Google account. The new account has a new ID and does not
inherit the old account's purchases, subscriptions or invoices.

## Automatic cleanup

The Node.js server checks on startup and every minute while it is running.
Deletion dates and pending cancellations are saved in the existing private
database, so restarting or redeploying does not restart the 60-day countdown.
Keep that database outside the deployment directory, as described in the
Hostinger setup instructions.

If the server is stopped at a deletion deadline, cleanup runs when it starts
again. A pending billing cancellation must finish before permanent removal.

## What is removed and retained

Permanent deletion removes the login, password hash, Google sign-in link,
profile details, profile photo and account email jobs. Sessions are revoked.

Paid invoices, purchase records, subscription history and accounting records
stay in the private database. Existing invoice snapshots can contain the
customer's billing details. A small record of old account and payment IDs is
also retained so delayed payment notifications cannot recreate an account.
These records are never linked to a replacement account by email.

Cancelling an account does not refund completed payments. A payment that was
already processing can still produce a private accounting record. Account
deletion does not erase existing backups or records held by Stripe.

## Setup and checks

No new environment variables or dependencies are needed. Subscription
cancellation uses the existing server-side Stripe settings.

The feature has automated checks for password and Google sign-in, cancellation
failures and retries, direct URL access, session revocation, the 60-day
deadline, profile photo cleanup and replacement-account isolation. Tests use
temporary databases and simulated payment and email services.

Before enabling this on a hosted site, deploy all changed server modules,
restart the Node.js app and test the complete flow with disposable accounts and
Stripe sandbox subscriptions.
