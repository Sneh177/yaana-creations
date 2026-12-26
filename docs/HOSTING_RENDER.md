# Hosting on Render Free + Neon Free, Singapore (D-052)

`render.yaml` holds the settings; it has no secrets. The app runs with WhatsApp auto-send off (`WA_AUTO_SEND=off`): the till opens WhatsApp with the message and the bill link ready.

## Databases in the Neon project `yaana-shop`
- `yaana_trial`: for testing. Finished bills can never be deleted, so tests must not touch the shop's database.
- `neondb`: empty, for the real shop. Prepare it with `npm run db:production` (`docs/PRODUCTION_SETUP.md` §1) after the trial passes.
- New migrations go in from the developer's computer **before** the new version is pushed: `npm run db:production -- --update` with the owner's address.
  They are not run on Render, because the owner's address could switch off the history protection.

## First deployment
1. Push `main` to GitHub.
2. Render → New → Blueprint → choose the repository. Do not add a card. Check: plan **Free**, region **Singapore**.
3. Enter `DATABASE_URL` and `SETUP_TOKEN` from `.env.render` (private file on the developer's computer).
4. After the first Admin exists, delete `SETUP_TOKEN` in Render → Environment.
5. A ping service opens `https://<site>/api/health` every few minutes. It must be that address: it does not use the database, so Neon can rest.

## Checks on the live site (https://yaana-creations.onrender.com, trial database, 2026-12-26)
Done from the owner's computer:
- 10 bills in a row: 0.3 to 0.75 s each, the first 1.7 s. Sales, profit, cash and stock were right afterwards.
- Pages 0.5 to 1.6 s. PDF about 1 s, the first after a start 4.3 s, the slowest of five at once 3.1 s. Excel export 0.3 s.
- `/setup` closed itself after the first Admin. The shared bill link and its PDF open without sign-in; a wrong link gives 404.
- Database checks on the live site passed (rollback, locking, row-level security); a POST from the site itself is accepted.

Still open:
- [ ] A bill and the shared link on a real phone, printing, the camera, a real WhatsApp message.
- [ ] Memory in Render → Metrics while bills and PDFs are made.
- [ ] Which header holds the visitor's address; until then `TRUSTED_IP_HEADER` stays unset and only the per-username sign-in limit works.
- [ ] First use after Neon slept.

## Nightly backup (first run on GitHub passed on 2026-12-26, reported by the owner; first run by schedule not seen yet)
Files in `ops/backup` are copied to a **private** GitHub repository `yaana-backups` (`backup.sh`, `README.md`, and `backup.yml` as `.github/workflows/backup.yml`).
Never run it in this public repository: anyone could download the files with the customers' data.
- The job reads with its own read-only database user (`npm run db:production -- --backup-user`), restores the file into a throw-away PostgreSQL, compares the counts and the accounts, and fails loudly. Files stay 180 days.
- The one secret there is `BACKUP_URL` (private file `.env.backup`, now the **trial** database). Change it when the real shop starts.
- Tried on 2026-12-26 from Windows on the live trial shop: 32 s, all counts matched. Recovery into an empty database, with a new site user, worked too. Steps: `ops/backup/README.md`.

## Keeping it awake
Waking took 33 s on 2026-12-26. UptimeRobot Free: every 5 minutes, commercial use allowed, no card. Monitor `https://yaana-creations.onrender.com/api/health` only. Added by the owner on 2026-12-26 (Up, 5 min). Before that, one 502 at 16:10 while the app was most likely waking: Render Events showed no crash. Second check: `.github/workflows/uptime.yml` in this repository, about every 10 minutes (free for public repositories). GitHub may start it late or skip runs, and switches it off after 60 days without a change to the repository: then press Enable workflow under Actions.

## Limits
- Render says free instances are not for production, may restart at any time, sleep after 15 minutes without use, and get 0.1 CPU and 512 MB.
- Neon Free goes back 6 hours only, so the nightly backup below is needed before real bills.
