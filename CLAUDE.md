# CLAUDE.md — Yaana Creations

Permanent context for every Claude Code session on this project. Read this first, then `docs/PROJECT_STATUS.md`.

## What we are building
**Yaana Creations** — our own billing, inventory and accounting web app for Indian small businesses (GST and non-GST),
inspired by the publicly visible functionality of Ezo Books (https://store.ezobooks.in/). Independent implementation:
never copy Ezo's source code, branding, names, images or text.

- Platform: responsive **web app only** (desktop, tablet, mobile browsers). No Android/iOS/React Native/Flutter/Electron/native apps.
- Owner OS: Windows. Project root: `D:\Yaana-Creations`.

## Scope (owner, 2026-12-25): simple billing + stock for general retail — NOT an ERP
MVP = the 20 core features in `docs/PRODUCT_REQUIREMENTS.md` §2. Two roles: Admin, Billing Staff. One business per
installation (keep `businessId` for later). Anything else goes to `docs/DEVELOPMENT_ROADMAP.md` → Future backlog —
do not build it. Keep complexity behind the scenes; screens stay simple.

## Stack
Confirmed: Next.js (App Router) + TypeScript, PostgreSQL + Prisma. Other libraries only when a core feature needs them,
chosen and justified in Phase 3 (D-019). One full-stack Next.js app; no separate backend service without approval.

Code conventions (Phase 5, D-027): Next **16** — read `node_modules/next/dist/docs` before using an API; `src/proxy.ts`
(not middleware); `cookies()`/`params` are async. Prisma **7** — client generated to `src/generated/prisma` (gitignored),
config in `prisma.config.ts`, DB access only via `getDb()` in `src/server/db.ts`. Services in `src/server/services` take the
Prisma client as an argument (testable). Permissions: `src/server/auth/permissions.ts`; pages use `requirePermission`,
actions/APIs use `authorize` (through `runAction` in `src/server/action.ts`). Team lead since 2026-12-25: the former QA ("Swarm") session (D-033);
teammates work in parallel in the main folder, one writer per file: `docs/TEAM_PLAN.md`. Only the lead edits the schema, migrations and shared files; applied migrations are never edited — changes are new migrations. UI: own components in `src/components/ui` on tokens in `src/app/globals.css` (no shadcn).
Local DB: `npm run db:local -- start` (port 5433). Tests: `npm test`, `npm run test:e2e` (own database `yaana_e2e`, port 3100). Demo rows: `npm run db:demo`. New screen text: `tr(...)` plus a Gujarati entry in `src/i18n/gu.ts` (D-041). Commands: README.md.

## Non-negotiable engineering rules
- Money: never floating point. Store amounts as integer paise or Postgres `numeric` via Prisma `Decimal`; round once, at defined points.
- Billing, payments and stock changes run inside a single DB transaction.
- Invoice numbers are unique per business + series + financial year (DB unique constraint, not just app logic).
- Idempotency keys on create-invoice / record-payment endpoints to stop double submits.
- Stock is derived from an append-only stock-movement ledger; never edit stock counts directly.
- All data access goes through the service layer with `businessId`; authorization (Admin / Billing Staff) is checked server-side.
- Finalised invoices, purchases, returns and payments are never deleted or edited — cancel (Admin) or return instead.
- Profit uses moving average cost captured on each sale line; a missing cost is flagged, never treated as zero (D-028).
- Cost, stock value, profit and margin are Admin only — left out of Billing Staff replies on the server (D-028).
- Stock movements, ledger entries and the audit log are never updated or deleted; corrections are reversal/adjustment entries.
- Audit log for financial create/update/delete/cancel.
- Secrets only in `.env` (gitignored); commit `.env.example`.
- GST/accounting rules must be validated against current Indian requirements before production.

## Working rules (from the owner)
1. Step by step; one phase at a time. **Do not start the next major phase without the owner's approval.**
2. Explain major architecture decisions in simple language; record them in `docs/DECISIONS.md`.
3. No unnecessary packages. No mock data in place of real backend; label any demo/seed data clearly.
4. Do not claim a feature done until it is tested. Fix errors before moving on.
5. Keep docs current (`docs/PROJECT_STATUS.md` after every working session).
6. Git: public repo https://github.com/Sneh177/yaana-creations (branch `main`, approved public, D-032). Commit/push only
   with the owner's approval; never force push. This repo commits as `172357605+Sneh177@users.noreply.github.com` (local config).
   Never commit Ezo screenshots, captured page text or raw research (gitignored; private copy in `D:\Yaana-Creations-private`).
7. Do not finalize brand colours, typography or logo without discussing with the owner.
8. Do not overwrite unrelated files or projects.

## Research rules
- Label every Ezo finding **Verified / Inferred / Proposed / Not Verified**, with source URL (codes in `docs/RESEARCH_SOURCES.md`).
- Public information only. No login, no bypassing auth or paywalls, no de-obfuscating Ezo's code.
- **No further automated access to Ezo sites** (their T&C forbid automated access; see DECISIONS D-011). Phase 1.1 found
  REA adds nothing more without a licensed login.
- Raw captures go in `research/**/raw/` (gitignored); summaries go in `docs/`.

## Reverse-engineering tool (REA)
REA (`rea-agents@7.2.0`, github.com/morluto/rea) is installed **outside this repo** at `D:\Tools\rea` and registered
as MCP server `rea` with **local scope for this project only** (`claude mcp get rea` from this folder). Not global, no
REA skill installed. Frida's install script was left unapproved (native/mobile only, not needed).
Usage, verification and gotchas: `docs/REA_SETUP.md`. Reproducible scenarios: `research/ezo-books/rea-scenarios/`.
Remove: `claude mcp remove rea -s local` (from this folder) and delete `D:\Tools\rea`.

## Docs map
| File | Status |
|---|---|
| `docs/PROJECT_STATUS.md` | current phase, blockers, next steps |
| `docs/REVERSE_ENGINEERING_REPORT.md` | Phase 1 research + Phase 1.1 comparison |
| `docs/REA_SETUP.md`, `docs/REA_INVESTIGATION_REPORT.md` | REA install/usage and Phase 1.1 findings |
| `docs/RESEARCH_SOURCES.md` | every source + evidence file |
| `docs/FEATURE_MATRIX.md` | Verified/Inferred/Proposed features + MVP |
| `docs/DECISIONS.md` | decision log (incl. pending decisions) |
| `docs/DEVELOPMENT_ROADMAP.md` | phases and next-phase plan |
| `docs/PROJECT_OVERVIEW.md`, `PRODUCT_REQUIREMENTS.md`, `USER_WORKFLOWS.md` | Phase 2 (draft; requirement IDs like `BIL-05`, acceptance criteria `AC-xx`) |
| `docs/TECHNICAL_ARCHITECTURE.md`, `DATABASE_SCHEMA.md`, `API_SPECIFICATION.md`, `SECURITY_REQUIREMENTS.md`, `TESTING_STRATEGY.md`, `prisma/schema.prisma` | Phase 3 draft (D-020…D-025) |
| `docs/HOSTING_AMPLIFY.md` | AWS Amplify Basic hosting/database evaluation (D-025) |
| `docs/UI_UX_GUIDELINES.md`, `design/` | Phase 4 approved (D-026): build to Direction B; brand kit in `design/brand/yaana-seal/`; prototypes are reference only |
| `docs/PRICING_ANALYTICS_PLAN.md` | approved plan (D-028): pricing, margin, barcode price, best sellers; built in Phases 6–7 |
| `docs/PRODUCTION_SETUP.md`, `docs/PERFORMANCE_REPORT.md` | starting a real shop on an empty database (D-036, D-037); speed test results |
| `docs/HOSTING_RENDER.md` | **current hosting**: Render Free + Neon Free, steps and live checks (D-052) |
| `docs/SHOP_LAPTOP.md` | not used since D-052: running a real shop on one laptop (D-049) |
| `docs/TEAM_PLAN.md` | **how Phases 6.1–7 are built**: ownership, contracts between modules, accounting model (D-033) |
| `docs/PHASE6_PLAN.md` | Phase 6.0 hardening, low-priority backlog, parallel-session ownership, migrations, test gates (D-030, D-031 accepted) |
