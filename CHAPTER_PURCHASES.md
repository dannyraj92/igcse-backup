# Individual chapter purchases

The website now starts with **individual purchases only**. Customers choose chapter PDFs and pay once. New subscription offers are hidden until the owner enables them.

## Owner: enable subscriptions later

1. Open **Admin Dashboard → Plans & Pricing → Subscription**.
2. Turn on **Enable subscriptions**.
3. Select **Save sales options**.

This brings back the Plans cards, monthly/annual billing choices and annual discount banner. Individual purchases remain available below the plan cards. Turn the setting off and save again to return to individual purchases only.

The saved setting is in MySQL (`subscriptionsEnabled`), not in environment
settings. It uses the configured Stripe integration; enabling the switch does
not configure payments.

Turning subscriptions off blocks new website subscription checkouts, including direct API requests. It does **not** cancel existing subscriptions, stop renewals, remove paid access or delete accounts, invoices or purchases. Earlier Stripe-hosted checkout links may still complete. Verified payments and renewal webhooks continue to be processed, even when new subscription sales are paused. Existing customers can still manage or cancel their subscription from their account.

The **Subscription** tab also contains monthly plan prices and the annual
discount, ready for later. Use **Save annual discount** to apply the discount,
or **Edit plan → Save plan** to apply a plan change. Annual prices are calculated
from the monthly price and discount. The discount affects subscription prices
only, never individual chapter prices.

The other tab, **Individual Pricing**, contains chapter prices and PDF controls.
Each editor has its own Save button; switching tabs does not save changes.

## Owner: set or change a price

1. Open **Admin Dashboard → Materials → Learning materials**.
2. Upload one PDF for each chapter you want to sell. Use the title for the chapter name, for example “Chapter 5 — Fractions”.
3. Publish the material. Under **Subjects customers see**, make sure its subject is enabled for the correct stage and year.
4. Open **Admin Dashboard → Plans & Pricing → Individual Pricing**.
5. Select **Edit chapter** beside a chapter.
6. Enter its one-time price in RM, with up to two decimal places.
7. Optionally upload or replace its PDF in the same editor. Leave the file field blank to keep the current PDF.
8. Set **Allow individual purchase**, then **Save chapter**. A PDF is never required to save these settings, even when this option is selected. Chapters without a PDF show **Waiting for PDF** and cannot be bought until a PDF is uploaded.

The minimum price is RM2.00. Existing materials start with individual sales disabled until you configure them. Setting a chapter price does not change any subscription price.

You can change the price or disable new individual sales at any time:

- A new checkout uses the saved price.
- An existing checkout keeps the price already quoted. The customer can cancel it and choose again to use the new price.
- Completed orders and invoices retain their original amounts.
- Turning off individual sales, hiding the subject or unpublishing the material does not remove access from existing chapter buyers.

To remove a chapter PDF, select **Remove PDF** beside **Edit chapter**, or use **Remove PDF** inside the chapter editor. Confirm removal. Its status returns to **PDF not uploaded**; its price, publication setting, purchases and invoices stay unchanged. A private recovery copy is retained. Save any price edits before removing a PDF.

Keep purchased chapter PDFs available. Removing a PDF detaches it from the material, so existing buyers cannot open it until a PDF is uploaded again. Replacing a PDF updates the document available to existing buyers.

## Customer: buy chapters

1. Open **Buy materials**.
2. If subscriptions are enabled, this link is called **Plans**; select **Buy individual chapters** below the three subscription cards.
3. Choose a key stage, year and subject.
4. Select **Add to cart** beside each material you want. The button changes to **In cart** to prevent duplicate copies.
5. Open the cart icon in the header, or select **View cart**. Review each material and its price; use **Remove** or **Clear cart** to change the order.
6. Select **Sign in to checkout** if asked, then sign in or create an account. Your cart returns for review. Select **Checkout** and pay once on Stripe's hosted checkout.
7. After verified payment confirmation, open **My Library → Purchased chapters**.

When Stripe settings are blank, the cart and subscription checkout show
**Payments unavailable**. No unpaid activation alternative is offered.
New email/password customers must verify their email before checkout.
See [EMAIL_VERIFICATION.md](EMAIL_VERIFICATION.md).

The total is the sum of the owner's saved material prices, in RM. For example, RM10 + RM15 + RM20 is one RM45 payment. Each material has quantity 1. There is no automatic bulk discount or recurring charge.

The cart stays when filters change, you navigate to another page, or you refresh the page in the same browser. It is saved in browser storage as material IDs and quoted prices. Guest items are carried into the customer account on sign-in; different signed-in accounts have separate carts. The cart is not synchronized across computers or browsers. If browser storage is unavailable, it works in memory until the page closes.

Before payment, the website checks current prices and account access with the server. A changed price is shown beside the material, and the customer must select **Accept updated prices** before checkout. An unavailable material stays visible and must be removed before paying. Materials already purchased or included in the customer's active subscription are excluded from the cart and cannot be purchased again. Up to 50 materials can be bought per order.

If a Stripe checkout is already open, cart edits are locked. The customer can **Continue checkout** at its original quoted prices or **Cancel checkout** before changing the order. Returning from Stripe without paying opens the cart and grants no access. Paid items are removed from the cart only when the server confirms ownership; other cart items remain.

Available chapters are grouped under year headings, from Year 7 to Year 11. Only years with available chapters appear. Selecting a year filter shows just that year's group.

The Materials page also offers available individual chapters and sample viewing. When subscriptions are enabled, selecting a subject shows both options: subscribe to the relevant full library or select individual chapters.

The existing subscription tiers still cover their key stages. A Year 7 Mathematics selection shows the KS3 Library's current monthly price, not a new subject-only subscription. Chapter counts and prices come from the actual uploaded catalogue; no example “16 chapters” or RM100 price is hard-coded.

## Access and invoices

- Chapter purchases have no access expiry and do not require an active subscription.
- The existing viewer, customer email watermark, redistribution notice, zoom and printing controls remain in use.
- The original uploaded PDF is not served publicly. Browser printing can still offer “Save as PDF”; this is not a physical-print-only guarantee.
- The server checks the signed-in customer's purchase before serving full pages.
- Another customer cannot gain access by changing a resource, order, user or invoice ID in the URL.
- A customer cannot buy a chapter they already own or that their active subscription currently includes.
- One itemized invoice for the entire paid cart appears in the customer's existing invoice history. It lists each material and the combined total. It is a website invoice snapshot, not a new Malaysian government e-invoice integration.

## Stripe settings

Use [STRIPE_PAYMENT_SETUP.md](STRIPE_PAYMENT_SETUP.md) for the authoritative
Stripe keys, Snapshot webhook events, controlled testing and live-launch checks.
Enter real values privately in Hostinger as described in
[HOSTINGER_ENV.md](HOSTINGER_ENV.md). Blank settings leave payments unavailable;
production does not grant test access without payment.

The chapter checkout uses `mode: payment`, not `mode: subscription`. The server calculates prices from saved owner settings, checks the prices the customer reviewed and stores an immutable order quote. A verified webhook is the only route that grants access; visiting the return page does not.

Make sure your existing Stripe webhook destination sends these events:

```text
checkout.session.completed
checkout.session.async_payment_succeeded
checkout.session.expired
charge.refunded
```

Keep the existing subscription and invoice events enabled too. If your destination already receives all events, no event-selection change is needed.

Full refunds received through `charge.refunded` revoke that order's chapter access and preserve its invoice history. Partial refunds do not revoke individual chapters automatically; the owner must handle those cases separately. This feature does not issue refunds or transfer teacher commissions.

## Storage and deployment

Orders are stored as `chapterOrders` in MySQL. Quoted prices, paid access and
invoice snapshots remain with the other private account records. Deployment
must preserve the existing MySQL database and the private uploaded PDFs under
`APP_DATA_DIR/uploads/materials`.

Deploy the complete source package with Node.js 24 and the `start.js` entry
file. Follow [README.md](README.md) and [HOSTINGER_ENV.md](HOSTINGER_ENV.md);
production does not use a source-folder JSON database.
Back up MySQL and private uploads together using
[STORAGE_BACKUPS.md](STORAGE_BACKUPS.md).

Relevant source and tests:

```text
app.js
server.js
stripe-payments.js
styles.css
package.json
chapter-purchases.js
tests/chapters.test.js
tests/cart.test.js
tests/subscription-sales.test.js
CHAPTER_PURCHASES.md
```

## Change the sales layout or recover the site

For the previous subscription-and-chapter layout, enable subscriptions and save. This changes no customer records.

To pause an individual material's new sales, disable **Allow individual purchase**
and save its chapter settings. Existing purchases and invoices remain.

Use a verified production recovery set and the procedure in
[STORAGE_BACKUPS.md](STORAGE_BACKUPS.md) when recovery is necessary. Old local
development snapshots are not included in this package. Replacing current data
with an older snapshot can lose newer accounts, orders or invoices. A code
rollback does not refund payments or reverse Stripe cancellations.
