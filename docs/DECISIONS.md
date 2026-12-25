# Decision Log

Format: ID · date · status (Accepted / Proposed / Pending owner) · decision · why.

## D-001 · 2026-12-25 · Accepted
Single full-stack Next.js app at `D:\Yaana-Creations`, local Git only (no remote yet). — Owner's instruction.

## D-002 · 2026-12-25 · Proposed — needs owner approval
**Multi-tenant from day one (shared database, `businessId` on every business table).**
- Single-business: simpler queries, no tenant checks; but adding a second business later means a painful migration.
- Multi-tenant (shared DB + tenant column): one deployment serves many businesses; small extra cost now
  (every query filtered by `businessId`, enforced in one data-access layer + tests). Ezo itself sells "extra profiles",
  so users expect several businesses per login.
- Separate DB per tenant: strongest isolation, but heavy ops; not needed now.
Recommendation: shared DB + `businessId`, enforced centrally; Postgres Row-Level Security as a later hardening step.

## D-003 · 2026-12-25 · Proposed
Money stored as Postgres `numeric(14,2)` (Prisma `Decimal`, decimal.js in code); quantities `numeric(14,3)`.
Never JS `number` for money. Tax computed per line, rounded to 2 decimals per line, invoice round-off to nearest rupee optional.

## D-004 · 2026-12-25 · Proposed
Double-entry accounting core: every sale/purchase/payment/expense posts balanced ledger lines internally, even though the
MVP UI is simple. This makes P&L, party ledgers and balance sheet correct later without re-work.

## D-005 · 2026-12-25 · Proposed
Online-only for MVP (no offline mode). Ezo appears offline-first (IndexedDB), but offline sync with stock and invoice
numbering is complex. Revisit after MVP; a PWA "read-only offline" mode is a cheaper middle step.

## D-006 · 2026-12-25 · Proposed
MVP login with email + password (Auth.js credentials, hashed with argon2/bcrypt). Mobile OTP needs a paid SMS provider
(DLT registration in India) → v1.1.

## D-007 · 2026-12-25 · Proposed
Printing: MVP uses browser print with dedicated A4 and 58/80 mm thermal CSS layouts + server-generated PDF.
Direct ESC/POS (Web Bluetooth/WebUSB) later, after testing on real printers.

## D-008 · 2026-12-25 · Accepted (owner: "Install REA project-only")
Node.js upgraded 24.12.0 → 24.22.3 (same major, winget). REA 7.2.0 installed in `D:\Tools\rea` (pinned) and registered
with `claude mcp add --scope local` from this folder — not via `rea setup`, which only writes the global
`mcpServers.rea` + global skill. Result: REA is available only in this project; the REA skill is not installed.

## D-010 · 2026-12-25 · Accepted (owner approved Phase 1.1 REA investigation)
REA used on public, logged-out pages of store.ezobooks.in and app.ezoapps.com. Raw evidence kept in gitignored
`research/**/raw/`; summaries, screenshots and reproducible scenarios in `research/`.

## D-011 · 2026-12-25 · Proposed — needs owner decision
**Stop automated access to Ezo properties.** Ezo's terms (ezoapps.com/tnc §1(c), §1(e)) prohibit automated access and
copying/imitation. REA adds nothing more without a login anyway. Any further research = manual, human-driven, and with
the owner's own licence if ever bought. Yaana stays an independent implementation (no Ezo code, text, images, layouts,
names). Owner may want a quick legal opinion before launch.

## D-012 · 2026-12-25 · Proposed
Adopt platform patterns seen in Phase 1.1 that are standard good practice: route-guard middleware, per-module code
splitting (App Router default), installable PWA manifest (no offline in MVP), error monitoring with PII scrubbing,
terms-acceptance record at sign-up. Google sign-in and mobile OTP → v1.1.

## D-009 · 2026-12-25 · Pending owner
Brand colours, typography, logo — to discuss in Phase 4. We will not reuse Ezo's purple palette or layouts.
