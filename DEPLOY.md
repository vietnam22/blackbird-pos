# Running Blackbird POS on the shop laptop

You need **Node.js 20.19 or newer** (https://nodejs.org, the LTS version) and git.

## First time
```bash
git clone https://github.com/vietnam22/blackbird-pos.git
cd blackbird-pos
npm start
```
`npm start` installs everything the first time, starts the server and the app together, and opens the browser at http://localhost:5173.

On the first run the server creates the shop's data folder (`server/data/`) by itself: the menu (105 items), rent Rs 700 a day, internet Rs 30 a day, a credit limit of Rs 3,000, the summary email address, and one admin login.

## First login
1. On the keypad, enter PIN **0000**. You'll be asked to set your admin password (letters and numbers, 6 or more characters). After that, use **🔒 Admin login**.
2. Add staff in Admin → Users → **+ Add User**: name, 4-digit PIN and hourly rate.
3. Then tap **Day Closed → Start Day & Open Shop**.

Add creditors, inventory items and menu changes as you go.

## Every day
```bash
cd blackbird-pos
npm start
```
To stop it, press **Ctrl+C** in that window. Don't press Ctrl+Z: that only pauses it and keeps the ports busy.

## Updating later
```bash
cd blackbird-pos
git pull
npm start
```
`server/data/` (bills, days, staff, creditors) is not in git, so updates never touch it. If an update changes the packages, `npm start` reinstalls them by itself.

## Good to know
- **Power cut:** everything up to the cut is saved. Run `npm start` again and carry on. The open day continues; if it was closed by mistake, **Reopen Today** picks it back up.
- **Last day of the month:** the close asks for the electricity units used and the price per unit.
- **Backups:** every day-end email has a zip of all the shop's data attached (`backup-YYYY-MM-DD.zip`). Keep those emails. The last 30 are also kept on the laptop in `server/data/backups/`, but that's the same disk, so the emails are the real backup.

## Getting the data back from a backup
If the laptop dies or the data is lost: set up the POS as in **First time**, then
1. Download the newest `backup-….zip` from the day-end emails.
2. Stop the POS if it's running (Ctrl+C in its window).
3. In the `blackbird-pos` folder run:
   ```bash
   node scripts/restore-backup.mjs ~/Downloads/backup-2026-12-20.zip
   ```
4. Start the POS again. Everything up to that close is back: bills, days, staff and PINs, creditors, menu and settings.

The data that was there before is copied to `server/data/before-restore-<time>/` first, so a restore can be undone.
