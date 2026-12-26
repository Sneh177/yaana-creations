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
5. A ping service opens `https://<site>/api/health` every 10 minutes. It must be that address: it does not use the database, so Neon can rest.

## Checks on the live site (not done yet)
- [ ] `/api/health`, `/setup`, sign-in, a bill from start to end, its time over at least 10 bills, PDF, the shared bill link on a phone.
- [ ] Memory in Render → Metrics while bills and PDFs are made.
- [ ] A POST route from the site itself works (same-origin check needs the right `Host` header).
- [ ] Which header holds the visitor's address; until then `TRUSTED_IP_HEADER` stays unset and only the per-username sign-in limit works.
- [ ] First use after Neon slept.

## Limits
- Render says free instances are not for production, may restart at any time, sleep after 15 minutes without use, and get 0.1 CPU and 512 MB.
- **No automatic backup yet.** Neon Free goes back 6 hours only. A Neon backup needs its `pg_attver` lines removed before an ordinary PostgreSQL can restore it (D-050).
