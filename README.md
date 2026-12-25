# Yaana Creations

Billing and stock web app for Indian retail shops (GST and non-GST).

**Status:** Phase 5 — application foundation (local). See `docs/PROJECT_STATUS.md`.

**Repository:** https://github.com/Sneh177/yaana-creations (public, branch `main`).
Clone: `git clone https://github.com/Sneh177/yaana-creations.git`

## Stack
Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · PostgreSQL 18 · Prisma 7 · Zod · Lucide icons · Vitest · Playwright.
Hosting plan: AWS Amplify Basic (`docs/HOSTING_AMPLIFY.md`).

## Local setup (Windows)
Needs Node.js 24.22+, and PostgreSQL 18 binaries in `C:\Program Files\PostgreSQL\18\bin` (or set `PG_BIN`).

```powershell
npm install
npm run db:local -- init     # private database in .devdb\ on port 5433, writes .env
npx prisma migrate dev       # create the tables
npm run db:seed              # demo shop + users "admin" and "staff" (passwords in .env)
npm run dev                  # http://localhost:3000
```
After a restart: `npm run db:local -- start`.

## Checks
```powershell
npm run typecheck
npm test                     # unit + integration (uses the separate test database)
npm run test:e2e             # browser tests in Microsoft Edge
npm run build
npm run db:backup            # then: npm run db:restore-check -- backups\<file>.dump
```

## Folders
- `src/` — app (`app/` routes, `components/`, `server/` services, auth and database, `lib/` shared helpers)
- `prisma/` — schema, migrations, demo seed · `scripts/` — local DB, backup, restore drill, Amplify migrations
- `tests/` — unit, integration, e2e · `docs/` — requirements, architecture, decisions, status
- `design/` — approved prototypes and brand kit (reference; not part of the app) · `research/` — Ezo research notes
