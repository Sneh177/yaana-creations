# Yaana Creations

Billing and stock web app for Indian retail shops (GST and non-GST).

**Status:** all MVP features built; Phase 8 final QA (local, not hosted yet). See `docs/PROJECT_STATUS.md`.

**Repository:** https://github.com/Sneh177/yaana-creations (public, branch `main`).
Clone: `git clone https://github.com/Sneh177/yaana-creations.git`

## Stack
Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · PostgreSQL 18 · Prisma 7 · Zod · Lucide icons · Vitest · Playwright.
Hosting: not decided (AWS on hold, `docs/PROJECT_STATUS.md`).

## Local setup (Windows)
Needs Node.js 24.22+, and PostgreSQL 18 binaries in `C:\Program Files\PostgreSQL\18\bin` (or set `PG_BIN`).

```powershell
npm install
npm run db:local -- init     # private database in .devdb\ on port 5433, writes .env
npx prisma migrate dev       # create the tables
npm run db:seed              # demo shop + users "admin" and "staff" (passwords in .env)
npm run db:demo              # optional: 5 example products and a few bills in an empty local shop
npm run dev                  # http://localhost:3000
```
After a restart: `npm run db:local -- start`.

## Checks
```powershell
npm run typecheck
npm test                     # unit + integration (uses the separate test database)
npm run test:e2e             # browser tests in Microsoft Edge (own database yaana_e2e, port 3100)
npm run build
npm run db:backup            # then: npm run db:restore-check -- backups\<file>.dump
```

## Folders
- `src/` — app (`app/` routes, `components/`, `server/` services, auth and database, `lib/` shared helpers)
- `prisma/` — schema, migrations, demo seed · `scripts/` — local DB, backup, restore drill, Amplify migrations
- `tests/` — unit, integration, e2e · `docs/` — requirements, architecture, decisions, status
- `design/` — approved prototypes and brand kit (reference; not part of the app) · `research/` — Ezo research notes

## Starting a real shop
`npm run db:production` prepares an empty live database and proves it has no demo data. Step-by-step: `docs/PRODUCTION_SETUP.md`.

## First Admin and recovery (live site)
No seed script runs on a live database. To create the shop and its first Admin:
1. Make a random code of at least 32 characters, for example `node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"`.
2. Set it as `SETUP_TOKEN` in the server environment and redeploy/restart.
3. Open `/setup`, enter the code, the shop details and the Admin username and password.
4. Remove `SETUP_TOKEN`. (The code works once anyway, and `/setup` is 404 once any user exists.)

If the only Admin forgets the password: set `ADMIN_RECOVERY_TOKEN` the same way, open `/recover`, enter the code, the Admin
username and a new password. That Admin is signed out everywhere, and the code works once. Remove the variable afterwards.
Codes shorter than 32 characters are ignored (the page stays 404 and a warning is logged).

