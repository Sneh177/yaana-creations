# CLAUDE.md — Yaana Creations

Permanent context for every Claude Code session on this project. Read this first, then `docs/PROJECT_STATUS.md`.

## What we are building
**Yaana Creations** — our own billing, inventory and accounting web app for Indian small businesses (GST and non-GST),
inspired by the publicly visible functionality of Ezo Books (https://store.ezobooks.in/). Independent implementation:
never copy Ezo's source code, branding, names, images or text.

- Platform: responsive **web app only** (desktop, tablet, mobile browsers). No Android/iOS/React Native/Flutter/Electron/native apps.
- Owner OS: Windows. Project root: `D:\Yaana-Creations`.

## Planned stack (approved direction, not yet installed)
Next.js (App Router) + TypeScript, Tailwind CSS + shadcn/ui, PostgreSQL + Prisma, Auth.js, Zod, React Hook Form,
TanStack Table, Recharts, React PDF, next-intl, Vitest, Playwright. One full-stack Next.js app; no separate backend
service without approval.

## Non-negotiable engineering rules
- Money: never floating point. Store amounts as integer paise or Postgres `numeric` via Prisma `Decimal`; round once, at defined points.
- Billing, payments and stock changes run inside a single DB transaction.
- Invoice numbers are unique per business + series + financial year (DB unique constraint, not just app logic).
- Idempotency keys on create-invoice / record-payment endpoints to stop double submits.
- Stock is derived from an append-only stock-movement ledger; never edit stock counts directly.
- Every query is scoped to the current business (tenant) on the server; authorization is checked server-side.
- Audit log for financial create/update/delete/cancel.
- Secrets only in `.env` (gitignored); commit `.env.example`.
- GST/accounting rules must be validated against current Indian requirements before production.

## Working rules (from the owner)
1. Step by step; one phase at a time. **Do not start the next major phase without the owner's approval.**
2. Explain major architecture decisions in simple language; record them in `docs/DECISIONS.md`.
3. No unnecessary packages. No mock data in place of real backend; label any demo/seed data clearly.
4. Do not claim a feature done until it is tested. Fix errors before moving on.
5. Keep docs current (`docs/PROJECT_STATUS.md` after every working session).
6. Local Git commits after approved milestones. No remote repo/push without approval.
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
| `docs/PROJECT_OVERVIEW.md`, `PRODUCT_REQUIREMENTS.md`, `USER_WORKFLOWS.md` | to write in Phase 2 |
| `docs/TECHNICAL_ARCHITECTURE.md`, `DATABASE_SCHEMA.md`, `API_SPECIFICATION.md`, `SECURITY_REQUIREMENTS.md`, `TESTING_STRATEGY.md` | to write in Phase 3 |
| `docs/UI_UX_GUIDELINES.md` | to write in Phase 4 |
