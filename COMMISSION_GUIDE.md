# Teacher commission tracking

## What this feature does

Open **Admin Dashboard → Commission Reports**.

This is an internal accounting tool. It has **no connection to Stripe** or any
other payment provider. It does not collect money, change subscriptions, reserve
money, pay teachers or issue refunds.

The owner records completed package sales. The website then calculates each
assigned teacher's commission automatically.

Accounting packages are separate from the customer-facing materials and
subscription plans. Adding an accounting package does not publish a PDF or put
a new product on sale.

## First-time setup

1. Under **Tutors**, add the teacher or examiner as a contributor. You can leave
   their public tuition profile hidden. Applicants must be approved first.
2. Open **Commission Reports → Teachers & fees**.
3. Each contributor receives a permanent internal code, such as `TCH-001`.
   Customers never need to enter this code.
4. Select **Edit fee** to record their agreed preparation fee in RM. This fee is
   separate from sales commission; it is not included in commission reports.
   The fee field records the agreed amount, not whether it has been paid.
5. Open **Packages & rates → Add package**.
6. Enter the package name, subject and price per unit in RM.
7. Select its teachers and set each commission percentage. The initial rate is
   10%, but you can change it, including to zero. Rates allow two decimal places.
8. Save the package as active.

A package can have multiple contributors. Each receives their own percentage of
the full sale amount. For example, two teachers at 10% each earn a combined 20%.
Combined rates cannot exceed 100%.

## Record a sale

1. Open **Sales recorded → Record sale**.
2. Choose an active accounting package.
3. Enter the sale's Malaysian calendar date and units sold.
4. Enter a unique receipt or batch reference. Add optional notes.
5. Select **Record sale**.

The server calculates:

```text
Sales amount = saved package price per unit × units sold
Teacher commission = sales amount × assigned percentage
```

One entry can record several units of the same package. Use separate entries for
different packages. The sale total uses the accounting price you configured;
this feature does not fetch actual receipts, discounts, taxes or payment status
from another system. Only record verified completed sales and configure the
price on the intended accounting basis before recording them.

Money is stored in sen and commission is rounded to the nearest sen for each
teacher and sales entry. Changing a package's name, subject, price or commission
rates affects new entries only. Existing entries retain their original details.
Backdated entries use the settings present when you record them, so check those
settings before entering older sales.

Duplicate receipt/batch references are blocked. Retrying the same submission
does not create another entry. Future sale dates are not accepted.

## Generate a report

1. Open **Reports**.
2. Choose a month, or select **Custom date range** and enter both dates.
3. Optionally filter by teacher code, subject or package.
4. Select **Generate Commission Report**.
5. Select **Export CSV (Excel)** to download the report and open it in Excel.

Both ends of a custom date range are included. Dates refer to the Malaysian
calendar dates entered for sales, not the date when they were typed into the site.

The report has one row per package and teacher code, plus a subtotal for each
teacher and a total commission amount. When a price or rate changed during the
period, the row adds the original recorded amounts and lists the rates used.

Shared package sales appear under every assigned teacher. Do not add those
teacher sales subtotals together to calculate overall business revenue, because
that would count shared sales more than once.

The report excludes voided entries. A month with no matching sales shows an empty
report; its CSV contains the column headings and a zero commission total.

## Correct an entry or exclude a refunded sale

Under **Sales recorded**, select **Void entry**, enter a reason and confirm.
This keeps the original entry and an audit record while excluding it from reports.
It does not delete the entry or refund any payment.

For a correction, record a replacement entry with the right settings. You can
reuse the reference of a voided entry. Voiding changes reports for the original
sale period, including reports generated again for a past month.

Refunds are not detected automatically because this tool has no payment-provider
connection. Handle the actual refund separately, then correct the accounting
entry as needed. This version does not have a separate partial-refund ledger.

## Privacy and storage

- Only the owner can configure, view or export commission records.
- Customers, tutors and anonymous visitors cannot access the report or CSV,
  even by editing its URL.
- Teacher codes and accounting packages are absent from the public catalogue.
- Data is saved in the production MySQL database, alongside the
  other site records, not in GitHub or the browser.
- The database collections are `commissionTeachers`, `commissionPackages` and
  `commissionSales`. Teacher records remain in the existing `tutors` collection.
- Preserve the existing MySQL database across deployments. Back up the database
  and private uploads together using [STORAGE_BACKUPS.md](STORAGE_BACKUPS.md).
- No new API keys, services or paid subscriptions are required for this feature.

## Production setup

Use Node.js 24 and the `start.js` entry file. Follow
[README.md](README.md) and [HOSTINGER_ENV.md](HOSTINGER_ENV.md) for the required
MySQL and administrator settings and durable `APP_DATA_DIR` outside the source
and public hosting directories. Commission records do not require Stripe
settings; all sales are entered manually.

## Files

- `commissions.js`: server-side validation, codes, fees, package settings, sale
  calculations, report grouping and CSV generation.
- `server.js`: private database initialization and owner-only accounting routes.
- `app.js`: dashboard controls, forms and report display.
- `styles.css`: dashboard/table styling.
- `package.json`: includes the module and tests in the syntax check.
- `tests/commissions.test.js`: calculations, validation, privacy, persistence,
  duplicate prevention, CSV safety and report checks.

Teacher commission is not calculated from Stripe transactions.
