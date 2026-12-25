# Hosting & Database on AWS Amplify Basic ($0/month) — Evaluation

_Phase 3 · 2026-12-25 · Status: draft for owner review. Nothing provisioned on AWS._
Sources: official AWS pages read on 2026-12-25 (list at the end). AWS can change plans and limits; re-check before going live.
Labels: **Doc** = stated in AWS docs · **Not documented** = we could not find it · **Our estimate** = our arithmetic.

## 1. Verdict in one paragraph
Amplify Basic **can run Yaana correctly**: it hosts Next.js (16.2+) with Server Actions, gives a real PostgreSQL database
that Prisma connects to with the standard `pg` driver, and is available in **Mumbai**. Billing stays atomic because we use
ordinary PostgreSQL transactions. Data is never lost when limits are hit (the backend pauses and keeps its data).
**But Basic is not reliable enough for a shop billing all day**: its 100 backend-hours/month runs out in roughly 2–3 weeks
of normal shop hours, and then the app **stops until the 1st of the month** (or until you upgrade). Basic also has **no restore**
from AWS backups. Recommendation: build and pilot on Basic at $0 with our own nightly backups and usage alerts, and
**upgrade the same app to Amplify Pro ($20/month)** before the shop depends on it daily — no code or data migration needed.

## 2. Checklist
| Question | Finding | Source |
|---|---|---|
| Next.js full-stack | Supported from Next.js **15.5.15**, **16.2+ recommended**; SSR, Server Actions, route handlers, middleware/`proxy.ts`, ISR, images. Node.js 24. Function limits: 2 GB memory, **60 s timeout**, 6 MB request body, 512 MB package. Edge runtime for routes not supported (we don't use it) | Doc (ssr-supported-features, ssr-amplify-support, quotas) |
| Prisma compatibility | Official example: `new PrismaPg(await db.pgConfig())` using `@prisma/adapter-pg` + `@aws-amplifygen3/db-js`. Prisma 7 uses this driver-adapter style anyway (no native engine binary) | Doc (backend-database-connect) |
| Database engine / version | Only "serverless PostgreSQL"; engine and server version **not documented** | Not documented → check `SELECT version()` in the Phase 5 test |
| Connection | PostgreSQL protocol over TLS; password is a short-lived AWS-signed token (valid ~1 h for new connections), login role `amplify_admin`; env vars `AMPLIFY_DATABASE_HOST/PORT/NAME`, no `DATABASE_URL`. **150 connections** at 1 BCU (Basic max). Connection pooler not documented | Doc (backend-database-connect, quotas) |
| Migrations | Only SQL files in the backend's `migrations/` folder are applied on deploy, each in its own transaction (rolled back on failure). AWS says **don't** use `prisma migrate dev` / `db push` against it | Doc (backend-data, backend-database-connect) |
| Atomic transactions | Normal direct PostgreSQL sessions (statement timeout 30 min, idle-in-transaction 10 min), so `BEGIN … COMMIT`, unique constraints and foreign keys work as in any PostgreSQL. `SELECT … FOR UPDATE` not explicitly mentioned | Doc (quotas, backend-data) + Phase 5 test |
| Built-in authentication | Email + password, password-reset emails (100/day free via AWS sender), can disable self sign-up. **No roles/groups/custom claims** (AWS suggests an admins table). Amplify user accounts are **not included in database dumps** | Doc (backend-auth-password, backend-rls, backend-backups) |
| Backups | Continuous automatic backups exist, but **Basic cannot restore** ("does not include point-in-time restore"); Pro keeps 7 days, Pro Plus 14. Manual export: `aws amplifygen3 db dump` (pg_dump 17+) | Doc (backend-backups, pricing) |
| Regions | 9 Regions incl. **Asia Pacific (Mumbai)**; allowances are global across Regions | Doc (quotas) |
| Free compute / storage | Hosting: 5 vCPU-hours (builds + server rendering), 400 GB-hours memory, 1 M CDN requests, 100 GB transfer. Backend: **100 BCU-hours per backend**, max 1 BCU. Database storage **1 GB per branch** (docs also say 2 GB-months per account) | Doc (pricing) |
| When limits run out | Basic is never billed. Hosting compute exhausted → server pauses, builds blocked until reset. Backend hours exhausted → backend **paused until manually resumed** after the monthly reset or an upgrade. Storage full → paused; monthly reset does not help. CDN/transfer exhausted → site stops until next cycle | Doc (pricing, backend-capacity) |
| Pause / resume | Sleeps after **5 min** idle (wakes "in seconds" on next request). **Paused after 7 days without use**; requests do not wake it — run `aws amplifygen3 backend resume --app <app>`, takes a few minutes; data kept | Doc (pricing, backend-capacity) |
| Monitoring & upgrade | Usage page in the Amplify console; notifications at 50 %, 80 %, 100 %. Upgrade in console (Basic → Pro $20 → Pro Plus $45), prorated, allowances apply at once, data stays. No payment method needed for Basic | Doc (pricing) |

## 3. Problems that matter for billing, and what we do
| # | Issue | Impact | Our handling |
|---|---|---|---|
| P1 | **100 BCU-hours/month**; the backend uses at least 0.5 BCU whenever awake and only sleeps after 5 idle minutes | Our estimate: 100 ÷ 0.5 = **≈200 awake hours/month**. A shop open 10 h × 26 days ≈ 260 h → the backend pauses around day 20 and **billing stops** until the 1st | Pilot/low-traffic use only on Basic; alerts at 50/80 %; **upgrade to Pro before relying on it daily** (Pro: 4 BCU max, overages allowed so it never stops). The POS must never make background polling requests (keeps the backend awake) |
| P2 | Hosting compute 5 vCPU-hours/month shared by **builds and** server requests | Each deployment build uses part of it; exhaustion stops the site | Deploy only on milestones; check build time in the first deploy; same upgrade rule |
| P3 | **No restore on Basic** | A bad mistake or corruption can't be undone from AWS backups | **Our own nightly `db dump`** (see §5) + monthly test restore. Pro adds 7-day point-in-time restore |
| P4 | **7-day inactivity pause** needs a CLI command to resume | After a shop closure (e.g. festival week) the app is down for minutes until someone runs `backend resume` | Documented resume steps for the owner; the nightly backup job also connects daily (whether that counts as "use" is not documented — verify in pilot) |
| P5 | Wake-up after 5 idle minutes takes "seconds" | First scan after a quiet spell may take a few seconds (AC-13 asks < 300 ms) | POS keeps an in-browser copy of the product list (barcode → product) refreshed on open and after saves, so scanning stays instant; only Finalise waits for the server. Small change inside the existing POS design, no new feature |
| P6 | Amplify auth has **no roles** and its users are **not in database dumps** | Admin/Staff would need our own table anyway; a restore from our dump would lose logins | **Keep our own auth** (users, sessions in our tables — Phase 3 design unchanged). Users then are backed up with everything else |
| P7 | Amplify's Data API can expose tables over HTTP | Accidental public access to billing data if tables were granted | We don't use the Data API. A first migration **enables row-level security with no policies** on every table and revokes access from `anon`/`authenticated`; only server code (as `amplify_admin`) reads data |
| P8 | Database version not documented | Local PostgreSQL 18 might allow features the cloud lacks | Use only common PostgreSQL features (no extensions until confirmed); Phase 5 smoke test prints the version |
| P9 | 60 s function timeout, 6 MB request body | Large imports or PDF batches could time out | Product import in chunks (≤ 2,000 rows per request); PDFs generated per invoice |

Data integrity is **not** compromised by any of these: transactions, unique constraints and the stock/ledger rules are plain
PostgreSQL. The risks are **availability** (P1, P2, P4) and **recovery** (P3), handled above.

## 4. How Yaana connects (local stays the same)
```
src/server/db.ts
  if AMPLIFY_DATABASE_HOST is set  → pg config from @aws-amplifygen3/db-js (signed token, TLS) → PrismaPg adapter
  else                             → DATABASE_URL from .env (local PostgreSQL 18)              → PrismaPg adapter
  Pool size small (max 3 per server instance) — 150-connection cap on Basic
```
- **Local development unchanged:** local PostgreSQL + `.env` `DATABASE_URL` + `prisma migrate dev`. No Docker emulator required.
  (The Amplify local emulator exists but is only needed if we used Amplify auth/Data API — we don't.)
- **Migrations:** Prisma creates `prisma/migrations/<name>/migration.sql` locally as usual; a small script copies each new
  file into the Amplify `migrations/` folder, which Amplify applies on deploy. Never run `prisma migrate dev` against Amplify.
- **Token expiry:** the connector's signed password is valid ~1 h for new connections; the pool asks the connector for a
  fresh config when it opens connections (verify in Phase 5; fallback: recreate the pool every 45 min).
- **Packages added:** `pg`, `@prisma/adapter-pg` (needed by Prisma 7 with any PostgreSQL), `@aws-amplifygen3/db-js`
  (deployed connection only). Nothing else.

## 5. Backups at $0
| What | How |
|---|---|
| Nightly copy | Windows Task Scheduler on the owner's PC runs `aws amplifygen3 db dump --env production --output-file yaana-YYYY-MM-DD.sql` (needs AWS CLI + pg_dump 17+, and an IAM user limited to this app) |
| Storage | Encrypted archive in a folder synced to the owner's existing cloud drive; keep 30 daily + 12 monthly |
| Restore drill | Monthly: load the latest dump into local PostgreSQL and run the reconciliation checks (stock, balances, ledger) |
| Disaster restore | Load dump into the production database with `psql` (AWS's documented manual path) after Admin confirmation |
| Extra safety | In-app CSV exports of invoices, products, parties |
| After upgrade to Pro | Keep nightly dumps **and** use 7-day point-in-time restore |
Warning (AWS): deleting the Amplify app or deploying with `--allow-destroy` deletes the database **and its backups**.

## 6. Email at $0
Password reset is only for Admins (Staff passwords are reset by the Admin in the app). Send through the shop's existing
mailbox SMTP (e.g. its business email) with nodemailer — no new paid service. Amazon SES is the upgrade path if volume grows.

## 7. When to upgrade (rule for the owner)
Upgrade to **Pro ($20/month)** when any one is true: the shop starts daily billing on the system; usage alert reaches **50 %**
before mid-month; you need AWS point-in-time restore. Upgrading keeps the same app, database and data.
If AWS changes or withdraws Basic, the app moves to any PostgreSQL host by changing one environment setting (plain Prisma + `pg`).

## 8. Phase 5 smoke test on Basic (free, before building features)
Deploy a tiny page that: prints `SELECT version()`; runs a transaction with `SELECT … FOR UPDATE` and a unique-constraint
violation (expect rollback); opens 20 parallel transactions on one number series (expect 20 distinct numbers); confirms the
Data API cannot read our tables; runs `db dump` and restores it locally. Then delete the test tables.

**Phase 5 status:** built and passing locally — `runSmokeTest` (version, rollback, 20-way `FOR UPDATE` locking, RLS on every
table) behind Admin-only `POST /api/admin/smoke-test`; `db.ts` switches to the Amplify connector when `AMPLIFY_DATABASE_HOST`
is set (connector loads and reports a clear error without AWS settings); `npm run amplify:migrations` copies Prisma SQL into
`amplify/migrations/` (folder name to confirm on first deploy). **Not yet run on AWS** — needs the owner to create/sign in to
an AWS account (free; MFA on the root user, a limited IAM user, AWS CLI) and approve the first deploy. Still to measure on
AWS: PostgreSQL version, connection-token refresh after 1 h, cold start after 5 idle minutes, `db dump` + local restore.

## Sources (read 2026-12-25)
- https://aws.amazon.com/amplify/pricing/
- https://docs.aws.amazon.com/amplify/latest/userguide/pricing.html
- https://docs.aws.amazon.com/amplify/latest/userguide/backend-capacity.html
- https://docs.aws.amazon.com/amplify/latest/userguide/quotas-chapter.html
- https://docs.aws.amazon.com/amplify/latest/userguide/backend-database-connect.html
- https://docs.aws.amazon.com/amplify/latest/userguide/backend-data.html
- https://docs.aws.amazon.com/amplify/latest/userguide/backend-backups.html
- https://docs.aws.amazon.com/amplify/latest/userguide/backend-rls.html
- https://docs.aws.amazon.com/amplify/latest/userguide/backend-auth-password.html
- https://docs.aws.amazon.com/amplify/latest/userguide/backend-auth-server-side.html
- https://docs.aws.amazon.com/amplify/latest/userguide/backend-local.html
- https://docs.aws.amazon.com/amplify/latest/userguide/ssr-supported-features.html
- https://docs.aws.amazon.com/amplify/latest/userguide/ssr-amplify-support.html
