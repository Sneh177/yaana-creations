# Project Status

_Last updated: 2026-12-25_

## Current phase
Phase 0–1.1 approved and committed (`6ab3d71`).
Phase 2 revised to the owner's simplified 20-feature scope — **approved and committed**.
Changed: `PRODUCT_REQUIREMENTS.md`, `USER_WORKFLOWS.md`, `PROJECT_OVERVIEW.md`, `FEATURE_MATRIX.md` (MVP note),
`DEVELOPMENT_ROADMAP.md` (phases + future features), `DECISIONS.md` (D-002…D-019), `CLAUDE.md`.

## Environment
| Tool | Version | OK? |
|---|---|---|
| Node.js | 24.22.3 | OK |
| npm / npx | 11.19.1 | OK |
| Git | 2.52.0 | OK |
| PostgreSQL (psql client) | 18.3 | OK (server/service not yet checked) |
| Docker | 29.7.2 | Available (optional) |
| Claude Code | desktop session in this folder | OK; REA MCP tools verified |

## Decisions recorded from owner (2026-12-25)
Single business now, expandable later · stop automated Ezo research · basic email · finalised invoices never deleted ·
Admin + Billing Staff only · general retail · no printer model yet · no CA yet · Next.js/TS/PostgreSQL/Prisma.

## Phase 2
Approved by owner 2026-12-25 (incl. D-017 moving average cost and costing rules PNL-06…PNL-12).

Committed as `9577c33`.

## Phase 3 — Technical Architecture & Database Design (approved by owner 2026-12-25, committed)
- `TECHNICAL_ARCHITECTURE.md` — structure, libraries, auth, billing flow, average cost, profit, numbering, barcodes,
  printers, WhatsApp, errors, backup.
- `DATABASE_SCHEMA.md` + `prisma/schema.prisma` — 25 tables; validated with Prisma 7.10.1 (not migrated; no DB created).
- `API_SPECIFICATION.md`, `SECURITY_REQUIREMENTS.md`, `TESTING_STRATEGY.md`.
- Decisions D-020…D-025 accepted.
- `HOSTING_AMPLIFY.md` — AWS Amplify Basic evaluation (D-025): workable for build/pilot at $0; upgrade to Pro ($20/month)
  before daily shop use. Nothing provisioned on AWS.
- Costing formulas self-checked against AC-11/AC-12a (throwaway script, not part of the app).

## Hosting
AWS Amplify Basic ($0/month), Mumbai — approved (D-025). No paid AWS services; Pro only if real usage needs it.

## Must be verified by real testing before production
1. Database transactions and rollback on Amplify.
2. Row locking (`SELECT … FOR UPDATE`) and parallel invoice numbering.
3. Backup (`db dump`) and a full restore.
4. Secure connectivity (TLS, signed tokens, Data API closed).
5. Hosting limits (backend hours, compute, cold start, 7-day pause/resume).
(See HOSTING_AMPLIFY §8 and TESTING_STRATEGY §5a.)

## Current phase
Phase 4 — UI/UX design & branding: **approved by owner 2026-12-25 — Direction B + Seal logo + IBM Plex Sans (D-026)**, committed.
- Final brand kit: `design/brand/yaana-seal/` (SVG masters, outlined wordmark, PNGs, favicon.ico, PWA icons).
- `design/prototypes/index.html` — overview: 3 logo concepts, 3 directions, palette (run `node design/serve.mjs`,
  open http://127.0.0.1:5178/).
- `option-a/b/c.html` — working prototypes of Brand, Login, Dashboard, POS, Products with labelled sample data.
- `design/brand/` — logo SVGs (light, dark, mono, wordmark) per concept; `design/previews/` — PNG previews.
- `docs/UI_UX_GUIDELINES.md` — palette, type, icons, navigation, POS flow and shortcuts, components, responsive, a11y.
- Tested in the browser: no console errors; POS scan/repeat/unknown/out-of-stock/hold-resume/credit/short cash/split/
  save failure/success/receipt; product form validation; layouts at 1440, 1024 and 390 px.
- Next: Phase 5 (foundation) — **waits for owner approval to start**.