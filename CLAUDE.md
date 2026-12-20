# CLAUDE.md

Point-of-sale app for Blackbird Cafe: a React 19 + Vite frontend, plus a small Express 5 server that stores everything in JSON files. Plain JavaScript (no TypeScript), no router, no state library. Browser tests in `tests/e2e`, plus a month simulation in `tests/sim`.

## Running it

The frontend and the server are two separate processes. Both need to be running.

```bash
npm start              # the shop's one command: installs if needed, runs server + app, opens the browser (scripts/start.mjs)
npm install
node server/index.js   # API on http://localhost:3001 (or npm run server)
PORT=3099 DISABLE_EMAIL=1 node server/index.js   # for testing: other port, no real emails
npm run dev            # Vite dev server, usually http://localhost:5173
npm run lint           # ESLint (flat config, eslint.config.js)
npm run build          # production bundle -> dist/
npm run test:e2e       # browser tests (Playwright + its own Firefox); add -- --headed to watch
npm run test:month     # simulates a month at the shop on a fake clock, from server/seed
```

**Deploying:** follow [DEPLOY.md](DEPLOY.md). It's clone, then `npm start`. Node 20.19 or newer is required (`engines` in package.json, plus a warning at server start).

**Shop data is not in git:**
- `server/data/` is gitignored. `server/emailConfig.js` (the Gmail app password) **is** committed: the repo is private by the owner's choice.
- On first start, the server creates any missing data file from `server/seed/` (the menu, settings with `startDate` 2026-12-01, one admin with PIN `0000`, and empty records). It never overwrites an existing file.
- If `emailConfig.js` were missing, the app would still run and just skip emails. `server/emailConfig.example.js` is the template.
- `tests/e2e/fresh-start.spec.js` opens every screen against the bare seed and fails on any browser error.

**Month simulation** (`tests/sim/run-month.mjs`):
- It runs the real server under a fake clock (`tests/sim/fakeclock.mjs`, `FAKE_NOW`), restarting it between "days".
- It covers the first day, power cuts, early close and reopen, a closed day, a day that runs past midnight, the month-end electricity reading and emails.
- It checks that every month row equals its daily summary.

**Browser tests** (`tests/e2e/`, config in `playwright.config.js`):
- They start their own server on port 3199 with `POS_DATA_DIR=tests/e2e/.data` and `DISABLE_EMAIL=1`, plus their own Vite on port 5199 with `VITE_API_URL` pointing at it. They never touch `server/data` or a running shop server.
- Each test resets the data from `tests/e2e/fixtures/`. Test logins: Admin password `admin123`; staff PINs Sandhya `2222` and Shilu `3333`; Newboss `4444` is an admin who still has only a PIN.
- Screenshots go to `tests/e2e/screenshots/`. Look at them after UI changes.
- Add a test for every new flow.

- The API URL is hardcoded as `http://localhost:3001/api` in [src/utils/api.js](src/utils/api.js). The server listens on `PORT`, or 3001 if that isn't set.
- `DISABLE_EMAIL=1` turns off the day-start and day-end emails. Use it whenever you start or end days while testing, or real emails go out.
- Vite has no proxy configured. The browser calls the API directly, which works because the server uses `cors()`.
- Nothing watches the server for changes. Restart `node server/index.js` after editing anything in `server/`.
- The root `package.json` has `"type": "module"`, so the server uses ESM too. `require` is not available there; see the menu note under Gotchas.

## Layout

```
server/
  index.js          all Express routes (one file)
  storage.js        crash-safe readJSON/writeJSON (temp file + fsync + rename, .bak fallback)
  summary.js        THE calculation for sales, cash/QR, credit, inventory, wages, profit
  monthly.js        monthly summary (one row per date: Total In / Total Out), rent history
  credit.js         creditor balances, repayment allocation (oldest bill first)
  phone.js          Nepal phone validation (also imported by the screens)
  shifts.js         shift rules (half-hour times, no overlaps, hours from shifts); also imported by src/utils/staffHours.js
  emailService.js   nodemailer (Gmail): builds the day-end and monthly emails, sends the day-start one
  outbox.js         day-end/monthly email outbox: saved, sent, retried until Gmail accepts it
  backup.js         daily backup zip of the data folder (hand-written zip via zlib), attached to the day-end email
  emailConfig.js    sender address, app password, fallback recipients, shop name
  data/*.json       the database (NOT in git; created from seed/ on first start)
  seed/*.json       starting data for a new install
src/
  main.jsx          React entry
  App.jsx           top-level state and the view switcher
  components/       one file per screen (*View.jsx), DayManagement modal, StaffHoursForm
  utils/api.js      every fetch call, as methods on one `api` object
  utils/staffHours.js  helpers for the hours form
  utils/storage.js  old localStorage persistence, no longer imported anywhere
  data/menu.js      re-exports INVENTORY_UNITS from server/catalog.js (the live menu is server/data/menu.json)
  index.css         global reset and dark theme base
```

## How the frontend works

- **No router.** `App.jsx` holds `currentView` (`floor`, `bill`, `settle`, `sales`, `staff`, `admin`, `inventory`, `creditors`) and renders one view component at a time. The `DayManagement` modal can appear on top of any view.
- **App-level state:** `user`, `openTabs`, `completedBills`, `dayStatus`. Views receive these plus callbacks as props. Views that own other data (inventory, creditors, staff, admin, menu) fetch it themselves through `api`.
- **Login** ([server/auth.js](server/auth.js)): staff use a 4-digit PIN on the keypad. Admins use a password (6+ characters, letters and numbers), entered under "🔒 Admin login", so onlookers can't read it off the keypad.
  - `POST /api/login { secret }` handles both.
  - An admin who has no password yet logs in once with their PIN and is forced to set one (`mustSetPassword` → `SetPasswordView`). After that their PIN is deleted.
  - Passwords are stored as salted scrypt hashes (`passwordHash`).
  - `GET /api/users` never returns PINs or hashes (`publicUser`).
  - Day start/end confirmation asks admins for their password and staff for their PIN.
  - The logged-in user lives only in React state, so a page refresh logs them out.
  - **Admin sessions:** an admin is logged out after 10 minutes with no pointer, key or scroll activity. The timer is in `App.jsx`; a warning bar shows during the last minute. Staff never time out.
  - **Admins can't take orders:** FloorView locks the tables and the Counter while an admin is logged in, so staff have to log in to work. `tests/e2e/admin-session.spec.js` covers both rules (using Playwright's fake clock).
- **Admin screen:** three tabs: Users, History, and ⚙️ Settings (`AdminSettingsView`). Settings lists Menu, Inventory Items, Tracking Favorites, Fixed Costs, Credit Limit and Summary Emails. New admin settings go there, not in new tabs.
- **Roles** are `admin` and `staff`. They are enforced only in the UI, with checks like `user.role === 'admin'` (FloorView, InventoryView, CreditorView). The server checks nothing.
- **Styling** is mostly inline style objects (`const styles = {...}` at the bottom of each component). Keep using that pattern.
- `api.js` methods catch errors and return fallback values, such as `{ success: false }` or empty arrays, rather than throwing. Many GET calls add a `?_t=Date.now()` cache-buster.

## How the server works

- Every handler reads the whole JSON file, changes it, and writes it back with `readJSON` and `writeJSON` from [server/storage.js](server/storage.js). There is no database. The shop laptop loses power, so always use these helpers and never `fs.writeFileSync` on a data file. A cut-off write must never truncate a file. Handlers are synchronous, so requests effectively run one at a time.
- **Data files** in `server/data/`:
  - `bills.json`: `{ completedBills: [], openTabs: { [tableName]: { items, customerName } } }`
  - `users.json`: `{ users: [{ id, name, pin, role, hourlyRate }] }`
  - `days.json`: `{ currentDay, history: [] }`. Each day is `{ id, startedAt, startingCash, wages: [...], endedAt, summary }`. A wage entry is `{ userId, name, hourlyRate, shifts: [{ start: 'HH:MM', end: 'HH:MM' }], hours, amount }`. `summary` is the snapshot saved when the day closes.
  - `wages.json`: wage payments only. The shifts people worked are stored in each day's `wages`. Clock-in/out was removed.
  - `settings.json`:
    - `dailyRent`: the starting rent.
    - `rentHistory`: `[{ from, amount }]`. An admin changes rent through `PUT /settings/rent`, effective from today, so past days keep the rent they had.
    - `utcOffsetMinutes`: the shop time zone (345 for Nepal).
    - `monthlyEmailsSent`: the months whose full monthly email has already gone out.
    - `creditLimit` (default 3000): the most one creditor may owe. Changed via `PUT /settings/credit-limit`.
    - `startDate`: the first date the books cover (`firstDate` in `monthly.js`). Closed days from then on count fixed costs. Earlier months never ask for electricity or a monthly email.
  - `inventory.json`: `{ entries: [] }`. Staff and admins record restocks directly; there is no request/approve step. Every entry carries an `itemId` from the catalog, and the server copies its name and unit.
    - An admin can undo a mistaken entry (`POST /inventory/entries/:id/void`). The entry is kept with `voidedAt` and stops counting.
    - If its day is already closed, that day's snapshot is corrected (`withoutInventoryEntry` in `summary.js`).
  - `inventory_catalog.json`: `{ categories: [{ id, name }], items: [{ id, name, categoryId, unit, removedAt? }] }`. This is the admin-managed list of what can be restocked (Admin → Settings → Inventory Items).
    - Free-text inventory is refused.
    - Item names are de-duplicated ignoring case, spaces and punctuation (`server/catalog.js`).
    - The unit is required when an item is added and can't be changed afterwards. There is no edit route.
  - `creditors.json`: `{ creditors: [{ id, name, phone, removedAt? }] }`. The phone number is required, validated, and unique. Removed creditors are kept with `removedAt`.
  - `credit_logs.json`: the activity feed, plus `seen: { [userId]: iso }` for admin notifications. The money lives on the bills.
    - `GET /credit-logs/unseen?userId=` counts other people's activity since that user last opened the Activity Log; it drives the home-screen badge.
    - `POST /credit-logs/seen` marks it all seen.
    - The day-end email lists the day's creditor activity, taken from `summary.creditActivity`.
  - `email_recipients.json`: who gets the daily emails (editable from the admin UI)
  - `menu.json`: `{ items: [{ name, price, category, priceOnRequest? }], categories }`
- **Route groups** (all under `/api`): `data`, `bills` (including credit flows: `request-clear`, `approve-clear`, `reject-clear`, `credit-payment`), `tabs/:table` (add, remove, customer, complete, cancel, transfer), `users`, `login`, `wages` (pay, balances), `days` (current, start, end, `:dayId/wages`), `summary`, `inventory`, `creditors`, `credit-logs`, `email-recipients`, `menu` (items are keyed by `:name`).
- **One source for figures:** every number shown or emailed comes from `GET /api/summary`, which calls [server/summary.js](server/summary.js). Never calculate sales, cash or profit in a component. Add the field to `summary.js` instead.
  - `?dayId=current|latest|<id>` gives one business day.
  - `?period=today|week|month|all` gives shop-local calendar ranges (sales figures only, no profit).
- **What a "day" is:** one Start Day → End Day session. A day is never defined by a calendar date. When bills, inventory entries and credit payments are saved, the server tags them with `dayId`. Older records without a `dayId` fall back to "timestamp falls between the day's start and end".
- **Day lifecycle:** the open day is saved in `days.json` as soon as it starts, so a restart or power cut carries on with the same day. Nothing starts a day automatically.
  - **One day per calendar date.** If today's day has already been closed, `POST /days/start` reopens it instead of creating a new one. `GET /days/current` returns `reopenable`.
  - Reopening keeps the starting cash, bills and shifts. It moves the earlier close (with its counts) into `day.closes`, and drops the saved summary until the next close.
  - Every close's summary and email therefore cover the whole date.
  - At End Day, staff enter each person's shifts (start and end times on the half hour; several shifts a day are allowed), saved with `PUT /days/current/wages`. The server calculates the hours from the shifts. Hours are never typed in.
  - The End Day screens deliberately show no rates, wages or profit. Only Admin → History shows pay.
  - Next is a blind count: staff enter the cash in the counter and the QR received **without being shown any expected figure**. These are sent with `POST /days/end` (`countedCash`, `countedQR`, both required) and are never editable.
  - The summary (expected vs counted, with the difference) appears only after the day is closed. The email shows the same.
  - The number of bills (`summary.billCount`, the same figure as the home screen's "Today: N bills") shows on the closed screen, in history's Total In, and in the email's Total In and both Total Sales lines.
  - `POST /days/end` computes the final summary, saves it as `day.summary`, and emails that same object. **Never compute email figures anywhere else.** History and the monthly table read the same snapshot, which is why they always match the email.
    - **The day-end email is mandatory** ([server/outbox.js](server/outbox.js), `email_outbox.json`). At close the day-end email (and any monthly email due) is built once (`buildDayEndEmail` / `buildMonthlyEmail` in `emailService.js`) and queued in the outbox; the close is saved first, so a failed email never loses the day.
      - An email is marked `sentAt` only once Gmail accepts it (its `html` is then dropped). Unsent ones are retried on server start, every 5 minutes, and by `POST /api/emails/send`, which waits up to 20 s (`ATTEMPT_MS`). A send already running is never started twice. Reclosing a reopened day replaces its unsent email.
      - The Day Closed screen shows `EmailSendDialog` ([src/components/EmailStatus.jsx](src/components/EmailStatus.jsx)): "Sending…", "Still trying…" after 10 s; OK only once sent; on failure the WiFi/hotspot message and **Resend email**; after 3 failed tries, "Close without email".
      - `PendingEmailsBar` on the home screen (`GET /api/emails/pending`) shows a red "Not sent yet" bar with Resend until everything is sent.
      - `settings.monthlyEmailsSent` means queued in the outbox.
      - Test mode: with `DISABLE_EMAIL=1` sending counts as sent, unless `<data>/email-test-fail` exists (fails like no internet; content `slow` hangs 25 s first). `setInternet()` in `tests/e2e/helpers.js`; covered by `tests/e2e/day-end-email.spec.js` and the month simulation (unsent on Dec 31, sent by itself at the next start).
    - **Daily backup** ([server/backup.js](server/backup.js)): each close writes `<data>/backups/backup-<shop date>.zip` (every `*.json` except `email_outbox.json`; the newest 30 are kept; a reclose replaces that date's zip). It's attached to the day-end email (outbox `attachments: [{ filename, file }]`, the sent entry records `attached`), and the email says so. Restore: `node scripts/restore-backup.mjs <zip> [--to dir]` (refuses while the POS is running, copies current data to `before-restore-<time>/` first). See DEPLOY.md.
    - With `DISABLE_EMAIL=1`, the day-end email is also saved in full to `<data>/outbox/day-end-<dayId>.json`.
    - `tests/e2e/email-matches-history.spec.js` compares that saved email against history, figure by figure.
    - Corrections made after the close (shifts, inventory or exchange undo) update history, but don't resend the email.
  - After close, only an admin can change shifts (`PUT /days/<id>/wages`, checked against `editorId`). The first-entered shifts and hours are kept as `originalShifts`/`originalHours`, and the snapshot's wage and profit figures are recalculated. The email is not resent.
  - The hourly rate is fixed on each wage entry when it's first saved.
- **Creditors** ([server/credit.js](server/credit.js)): each creditor has one balance, made up of the credit part of each of their bills minus repayments.
  - `POST /creditors/:id/payments { amount, method }` records one repayment and applies it to unpaid bills, oldest first.
  - Each part of a repayment is stored in that bill's `creditPayments` (`paymentId`, `dayId`). A bill whose remaining amount reaches zero is marked `creditPaid`.
  - A repayment needs an open day, so it's counted in that day's cash or QR.
  - **Credit limit:** `POST /api/bills` refuses a credit or partial bill if the creditor's balance plus the bill's credit part would exceed `settings.creditLimit`. The pay screen shows how much room is left and disables Confirm.
  - `GET /creditors` also returns `lastActivityAt` (`lastActivityOf`: their latest credit bill or repayment). The list shows it as "Last activity: N days ago".
  - Staff can add creditors and record payments. Only an admin can remove a creditor, and only when the balance is zero (`DELETE /creditors/:id?editorId=`). A credit bill must have a valid `creditorId`.
- **Monthly summary** (`GET /api/months`, `GET /api/months/YYYY-MM`, [server/monthly.js](server/monthly.js)):
  - One row per calendar date (shop time). The month **does no calculating of its own**: each row's Total In and Total Out are copied from that date's daily summary (the snapshot, or the live summary for the open day). The only exception is a date with no day at all, which gets In 0 and Out = that date's fixed cost.
  - Rent is charged once per date, even with several sessions that day, and on closed days too (In 0, Out = rent).
  - Rows start at the first day ever recorded.
  - Daily fixed costs are **rent** (default 700) and **internet** (default 30, i.e. 12,000 ÷ 365 rounded to 10). Each has its own history (`rentHistory`, `internetHistory`), is changed via `PUT /settings/rent` or `PUT /settings/internet` (Admin → Settings → Fixed Costs), and is resolved by `dailyFixedFor` in `monthly.js`. In summaries, `rent` holds their total, and `fixedCosts` holds `{ rent, internet }`.
  - **Electricity** is entered once a month (`electricity.json`, `/api/electricity`): units × price per unit. End Day asks for it on the month's last date, or at the next close if that date was missed, and `POST /days/end` refuses until it's entered. It counts on the month's last date: in that day's `summary.electricity` and Total Out, or in the monthly row if the shop was closed that date.
  - Older notes below that say "rent" mean the daily fixed costs. It is charged **once per calendar date**, on the first session of that date. Later sessions that day carry Rs 0 with `fixedCostCountedEarlier: true`, and their email and history say so. The monthly table also counts it once per date.
  - The day-end email includes the month so far, ending with "Profit/Loss so far (In − Out)". A single day never shows profit or loss, only Total In and Total Out; profit appears only at month level, in the month-so-far table, the monthly email and Admin → Monthly Summary.
  - The full monthly email goes out at the End Day on the month's last day. If that was missed, it goes out at the first End Day of the next month.
- **💱 Exchanges** (`exchanges.json`, `/api/exchanges`): a customer sends QR and takes the same amount in cash.
  - Staff record it, and it needs an open day. It lowers expected cash and raises expected QR. It is not a sale or an expense.
  - An admin can undo one (`/exchanges/:id/void`), which also corrects a closed day (`withoutExchange`).
- **⭐ Tracking Favorites** (`favorites.json`, `GET`/`PUT /api/favorites`, Settings → Tracking Favorites): admin-made groups of menu items with a unit, e.g. Cigarettes (pcs) or Coffee (cups). Each item sold counts as 1 unit of its group.
  - `favoritesSummary` in `summary.js` adds `summary.favorites` (`[{ name, unit, quantity, revenue }]`) to every day. It's saved in the snapshot, so later changes to the groups don't rewrite closed days.
  - Shown under "Sales by category", inside Money In in the day-end email and in history. Items are matched by menu item name.
- **Cash and QR breakdowns** (Admin → History → Daily Summary, and the email's Day Close Summary): opening cash + cash sales + cash credit repayments − cash inventory − exchanges = expected cash; QR sales + QR credit repayments + exchanges = expected QR. Each is followed by what was counted and the difference, all read from the saved summary.
- **Cash / QR line by line** (Admin → History → a day → 🧾 Bills → 💵 Cash / 📱 QR): `trail` in the `GET /api/summary?dayId=` response (`moneyTrail` in `summary.js`, built live, not part of the snapshot). Every movement behind expected cash (opening cash, cash parts of bills, cash repayments, − cash inventory, − exchanges) and expected QR (QR parts of bills, QR repayments, exchanges), in time order, with who recorded it. Each list adds up to the expected figure; the screen warns if it doesn't match the saved one. Lines can be ticked off while checking against the QR app (screen only). `billParts` is the one place a bill is split into cash / QR / credit.
- **Expected drawer amounts:** expected cash = starting cash + cash sales + cash credit repayments − inventory paid in cash − exchanges. Expected QR = QR sales + QR credit repayments + exchanges. QR inventory is *not* subtracted, because the owner tracks QR spending on the phone. It still counts as an expense in profit.
- **Split ("sub") bills** ([server/tabs.js](server/tabs.js), shared with the screens):
  - Each tab item has a `uid`. A sub bill is `POST /api/bills` with `split: { itemIds, extra }`.
  - The server takes those items off the tab in the same write. Any `extra` paid beyond the items is added to `tab.prepaid`.
  - What the table still owes = items − prepaid (`tabDue`). If a sub bill takes the last items, the prepaid amount comes off that sub bill instead (`splitBill`).
  - For every bill, the server works out the items and total from the tab. If the screen's `clientTotal` doesn't match, it refuses the bill.
  - A tab with prepaid money can't be cancelled, and items can't be removed if that would leave it owing less than the prepaid amount.
- **Cash change:** on the pay screen, the Cash option shows "Cash received" quick buttons from `src/utils/cash.js` (exact, then the bill rounded up to 10, 50, 100, 500 and 1,000: the notes customers hand over) and a big "Give back Rs X". The completed popup repeats it. This is screen-only; nothing extra is stored. Entering the cash is optional, but too little disables Confirm. Covered by `tests/e2e/cash-change.spec.js`.
- **Several QR payments for one bill:** on the pay screen, QR → "Several QR payments" lets staff enter each payment (e.g. friends paying 100 + 130; "Rs. X (the rest)" fills the remainder, "+ Another payment" adds one). Saved as `bill.qrPayments: [100, 130]` (only when 2+). `POST /api/bills` refuses them unless each is a positive whole number and they add up to the bill's QR part (`billParts`). The History QR view shows one line per payment ("QR payment 1 of 2"); All bills shows "QR in 2 payments: …". Covered by `tests/e2e/qr-several.spec.js`.
- **Bill items are always listed in full** (`src/utils/items.js`). Never truncate to "+N more".
- **Settling a bill:** `App.handleConfirmSettle` builds the bill. `POST /api/bills` then records it and deletes the table's open tab in the same write. It rejects the request (`alreadySettled`) if that table has no open tab, which stops a repeated tap from saving the same bill twice.
- IDs are made with `Date.now()`.

## Gotchas

- **`server/data/` on the dev machine is test data.** It's not in git; the real shop data lives on the shop laptop. Test against it freely. Changes to what a new install starts with go in `server/seed/`.
- **Credentials:** `server/emailConfig.js` contains a Gmail app password and is committed (private repo, throwaway account). Never print it, copy it elsewhere, or send it anywhere.
- **`TABLES` is defined in two places:** `FloorView.jsx` (the layout) and `BillView.jsx` (the transfer list). Update both when tables change.
- **Menu and categories:** `menu.json` (`/api/menu`) is the live menu. Admins add and delete categories with `POST`/`DELETE /api/menu/categories`. Only an empty category can be deleted, and a menu item must use an existing category. Its `categories` list is the **only** category list: BillView, AdminMenuView and the day summary's `soldByCategory` all read it, and the email and history use `soldByCategory`.
  - Old `herbal` items count as Tea. Items with an unknown category go under "Other".
- **Track Sales & Inventory** (Admin → History, `GET /api/track`, [server/track.js](server/track.js)):
  - Pick a date window plus any menu items and inventory items. Each pick becomes a column; each date with activity becomes a row.
  - It also shows when each item was last sold or bought.
- **Broken menu fallback.** `readMenu()` in `server/index.js` falls back to `require('./data/menu-default.json')`. That file doesn't exist, and `require` isn't defined in ESM anyway. The error is caught and an empty menu comes back. Don't delete `menu.json`.
- **Bill totals are computed inconsistently.** The client sums `item.price`, while the server's `/complete` route sums `price * (qty || 1)`. Check which convention a change relies on.
- **ESLint uses browser globals for every file**, server files included. Node globals in `server/` may produce lint noise.
- `README.md` is the unchanged Vite template and says nothing about this project.
