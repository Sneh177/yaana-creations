# Running the shop on one laptop (D-049)

The app, the database and WhatsApp auto-send run on the shop's laptop. The shop owner only double-clicks an icon.
The database is on the laptop too (D-051); Neon is not used.
Set up once by the support person. After that there are no commands.

## What runs by itself
- **Icon "Yaana Creations"**: starts everything if needed and opens the app in the browser.
- **At Windows sign-in** (with `--autostart`): the same, without opening the browser. If the app stops, it starts again after 3 seconds.
- **Every hour while the laptop is on:** a checked backup in `backups\`, copied to the Google Drive folder. A laptop that slept or was off catches up at once.
  Kept: every backup of the newest two days, then one a day, 60 days in all. Backups made by hand are never removed.
- **On the Admin dashboard:** a yellow warning when backups stop, are only on the laptop, or do not reach the Google Drive folder.

## Set up once
1. Install Node.js 24 and PostgreSQL 18 (untick nothing; its own service may stay on). Copy the project, then `npm ci`.
2. `npm run db:local -- init` makes the database server on this laptop (port 5433).
3. `npm run db:local -- shop` makes the empty shop database `yaana_shop`. Every line must say `OK`. It writes the addresses to `.env.shop`. **Never use `yaana_dev`: it has test bills.**
4. Install Google Drive for desktop, sign in with the **shop's own private account**, and make a folder in it. In `.env.shop` fill in that folder, for example `BACKUP_COPY_DIR="G:\My Drive\Yaana backup"`.
   Then replace `.env` with it: `Move-Item -Force .env.shop .env`. Never share this file or put it in Google Drive.
5. `npm run build`, then `npm run shop -- icon --autostart`. Open the icon, go to `http://localhost:3000/setup`, enter the `SETUP_TOKEN` from `.env` and make the first Admin.
   Remove the `SETUP_TOKEN` line. Then follow `docs/PRODUCTION_SETUP.md` §3.
6. Windows power settings: do not sleep while plugged in, also with the lid closed. Turn on BitLocker or device encryption: the laptop holds customer data.
7. Restart the laptop, wait a minute, open the icon, make a backup check: `npm run db:restore-check -- backups\<newest file>`.

## A new laptop after a loss
Do steps 1 and 2. In place of step 3 run `npm run db:local -- shop "<newest file from Google Drive>"`, then steps 4 to 7 without the first Admin (users and passwords come back too).
Link WhatsApp again in Settings. Rehearsed on 2026-12-26 on the development computer (database and users deleted, brought back in 6 seconds, billing went on with the next number); **not yet on a second laptop.** What is lost: bills since the last backup that reached Google Drive.

## Limits
- The app answers only on the laptop itself. A phone needs an https address (billing and the camera do not work on a plain Wi-Fi address): a Cloudflare
  tunnel, set up later. Then also remove `SESSION_COOKIE_SECURE` and use strong passwords.
- The dashboard sees that the file reached the Google Drive **folder**, not that Google finished uploading it.
- Updates: `npm run shop -- stop`, back up, update, `npm run build`, open the icon.
