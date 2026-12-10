# backup2.0 — website source checkpoint

Created on 10 December 2026, Malaysia time.

This folder contains the complete current website source, including all existing
features and the latest MySQL storage and backup changes. The 113 project files
were copied without changing their contents.

## Upload to GitHub

Upload this folder's **contents** into the root of your website repository.
Keep the `assets`, `scripts` and `tests` folders in their existing structure.
Include `.env.example`, `.gitignore` and `.npmrc`; these filenames start with a dot.

On a Mac, press **Command + Shift + .** in Finder to show those hidden files.

## Private information

Real `.env` settings, credentials documents, customer records, invoices stored
in the database, uploaded PDFs, photos and CVs are excluded. Dependencies,
generated builds and Git history are also excluded.

This checkpoint restores the website code. Database records and changes saved
through the Admin Dashboard require a separate private database/upload backup.
See [STORAGE_BACKUPS.md](STORAGE_BACKUPS.md) for recovery instructions.

## Continue or deploy this version

Preserve the existing features and design. Change them only when explicitly
requested.

Use Node.js 24. Install dependencies with `npm ci`.
Keep your real environment settings private. On a new local copy, copy
`.env.example` to `.env` and fill it in; preserve an existing private `.env`.

For Hostinger:

- Build command: `npm run build`
- Entry file: `start.js`
- Output directory: leave empty
- Start command, if requested: `npm start`

Follow [STORAGE_BACKUPS.md](STORAGE_BACKUPS.md) to configure MySQL, the private
upload folder, the initial administrator and automatic backups. The real
Hostinger database connection still needs verification. Password recovery and
the remaining production launch checks are separate work.
