# Invoice Follow-Up

Keep track of invoices, see which ones need attention, prepare a polite reminder and record what happened.
Everything runs in your browser and stays on your device. Accounts exist only on this device, and there is no server.

## Use it

Open <https://invoice-follow-up-topaz.vercel.app>. The built files are static, so any HTTPS host can serve them; `vercel.json` holds the settings for Vercel.
The host only delivers the app.
Records are still encrypted and kept in the browser that opens it. Like any website, the host can see visitors' IP addresses and which
app files they load, but no records. Leave hosting extras such as Web Analytics and Speed Insights off.

Each address has its own storage, so records made at `localhost:5280` do not appear at a hosted address. To move them, save an encrypted
backup at one and restore it at the other. Keep using one address for daily work, because the two copies change separately.

An offline Windows version, with a launcher and installer, is handed out separately and is not in this repository.

## Offline

After one visit, the built app opens without a connection. A small worker (`sw.js`) keeps a copy of the app's own files. A new
version takes over once every tab of the app has been closed. The page itself still may not make any connection. The
worker alone may, so that it can fetch those files; it does not read records, and the audits allow nothing else in it.

## Run it with Node (any system)

Needs Node 22.12 or later.

```
npm install
npm start          builds the app and opens http://localhost:5280
npm run dev        development server on port 5281, with separate data
```

## Checks

```
npm run typecheck
npm test               unit tests
npm run test:audit     tests of the audit itself
npm run audit:network  scans the built files for remote addresses and network calls (build first)
npm run audit:browser  uses the built app in a real browser and records every request
npm run test:e2e       end-to-end tests
```

The browser checks need `npx playwright install chromium` once, or `CHROME_PATH` set to an installed Chrome.

## Where your data is, and the limits of that

- Records are kept in IndexedDB in one browser profile on one device, encrypted with a key made from your passphrase
  (PBKDF2 and AES-GCM from the browser's Web Crypto). The passphrase is never stored.
- Nothing syncs. To move to another device, save an encrypted backup there and restore it.
- A lost passphrase cannot be reset. Unless you made a recovery code, nobody can recover the records or backups made with it.
- Clearing site data, removing the browser profile or closing a private window erases the records. Save backups often.
- Account names, creation and login dates, theme, lock time, reminder, shortcut and alert choices, the date of the last backup, the backup folder and a count of changes are stored unencrypted.
- Unfinished invoices and reminders are kept, encrypted, and offered again after you log in. They are not part of backups. Other small forms are not kept.
- Encryption protects records while the app is locked. It cannot protect an unlocked app from someone at your keyboard,
  or from malware or browser extensions that can read pages.
- Encryption hides what the records say, but not how many there are or their approximate size.
- The security policy blocks requests and form posts. No browser policy can block every channel, such as a page navigating away,
  so the audits also check that the code never does it.
- CSV exports, printed PDFs, QR pictures and saved copies of attached files are not encrypted. Delete them when you are done with them.

## Accounts

Several people can use the app in one browser profile, each with an account of their own. *Create account* on the login page adds one,
empty, with samples or from a backup. Everything else is in *Settings*: rename, change passphrase, log out and delete.

- Each account is stored and encrypted separately, under its own passphrase. One account's passphrase never opens another.
- Account names, creation and last login dates are not encrypted, because the login page shows them.
- These are not online accounts. The same name on another device is a different, empty account until you restore a backup there.
- *Log out* returns to the list of accounts. *Lock now* keeps your account in front. Both act at once in every tab with that account open,
  and both drop the key and the records from memory.
- Anyone who can open this browser profile can delete an account without its passphrase, just as they could clear the browser's data.
  Use separate Windows users if that matters, and keep backups.
- Theme, lock time and the backup reminder choice are shared by all accounts.

## Payments

Record each payment with the amount received, any TDS the customer deducted, and the date. Both count towards the invoice, and
lists, totals and reminders use the balance left. An invoice whose payments cover it becomes paid; removing a payment reopens it.

## Import from Excel or CSV

*Invoices*, then *Import*. It reads .xlsx and .csv files; save older .xls files as one of those first. The app matches common column names,
including those in accounting exports, and you can change the match. It shows every problem before anything is saved. Rows it can't read
are left out, and so are invoices the customer already has under that number. A payment without a date is recorded on the issue date.

## Your business, GST invoices and UPI

Fill in *Your business* in *Settings* first.

- **GST invoices:** tick *List the items and work out GST* on an invoice, then *Print or save as PDF* from its menu. The app picks CGST with
  SGST/UTGST or IGST from the place of supply. It covers ordinary domestic invoices in rupees. It can't register e-invoices (IRN), which
  larger businesses must do on the government portal, and it does not file returns. Have your accountant check the first one.
- **UPI code:** each unpaid rupee invoice shows a code with the balance filled in. The app can't see whether it was paid.
- **Late interest:** simple interest on the balance from the due date. It is shown and can go into a reminder, but never changes the invoice.
- **Repeating invoices:** *Repeat this invoice* in an invoice's menu. A draft appears on each date, once you open the app.
- **Files:** PDFs and pictures up to 5 MB each and 60 MB in all, encrypted and included in backups.

## Customers and reports

*Customers* lists everyone you have invoiced, with what they owe, whether they usually pay late and any promise not kept. A customer needs
two paid invoices before the app says how they pay. *Statement* prints their account. *Reports* shows who owes what by age, and an estimate
of the cash due each week.

## Undo, shortcuts and alerts

*Undo* takes back the latest change until the next one or until the app locks, unless files were added or deleted. Press *?* for the keyboard shortcuts.
Desktop alerts are off until you turn them on. They show counts, never names or amounts, and only while the app is open.

## Recovery code

*Settings*, *Recovery code* makes a code of 24 letters and digits, shown once. With it you can open the account and set a new passphrase, from
*Forgot your passphrase?* on the login page. It also opens backups made while it was on. The app never stores the code, only the account's
key sealed with it. Using the code or changing the passphrase ends it, so make a new one afterwards. Anyone with the code and your device, or
one of those backups, can read the records. Turning a code off does not change backups already made.

## Automatic backups

In Chrome and Edge on a computer, *Settings*, *Automatic backups* saves an encrypted backup in a folder you choose, about 20 seconds after a
change. It keeps one file for each day of the week, so each is replaced a week later. A change made just before locking is saved after the
next login. The browser may ask for permission again after a restart; the overview then says that backups are paused. If the folder syncs to
a cloud service, that service receives the encrypted files. Phones, Firefox and Safari can't do this, so save backups by hand there.

## Backup reminders

The overview suggests a backup when records have changed and the last one is a week old, or the day after your first invoice.
Change or turn this off in *Settings*. The app knows that it made a file, not whether you still have it.

## Reminders, WhatsApp, text messages and email

The app prepares wording in English, Hindi or your own templates. It never sends anything, and a prepared reminder is not logged as contact. You can copy the message
or open it in your email app. A message too long for a link, as many in Hindi are, is copied for you to paste into the app that opens. Opening it hands the message to that app, which has its own rules for storing and syncing drafts.
After you send it, record the contact yourself.

*Open in messages* passes the text to the phone's SMS app. Your mobile operator may charge for it.

To remind several customers, tick their invoices on *Invoices* and choose *Remind selected*. The app shows one message at a
time, and you send each yourself. Paid invoices, drafts and archived invoices are left out.

WhatsApp works the same way and needs the WhatsApp app on the device. The app opens it directly and never uses a wa.me web link,
because that would send the phone number and message to a website.

## How it is built

| Folder | What it holds |
|---|---|
| `src/data` | Encryption, storage, backup, CSV, status rules, privacy check |
| `src/app` | Login and create-account screens, navigation, inactivity lock |
| `src/features` | Overview, invoices and payments, import, reminders, customers, reports, printing, UPI codes, settings |
| `src/ui`, `src/styles` | Shared components and design tokens for the Paper and Night Desk themes |

React, React DOM and `qrcode-generator` (MIT, makes the UPI code) are the only runtime dependencies. The security policy in `index.html` blocks all connections from the page
(`connect-src 'none'`; the offline worker may load the app's own files), remote scripts, images, fonts and form posts. Instrument Sans is bundled under the SIL Open Font License
(`src/assets/fonts/OFL.txt`).
