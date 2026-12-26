# Project Status

_Last updated: 2026-12-26_

## Pushed 2026-12-26: sizes and colours (D-054), own logo and the name Yana Creations (D-055)
Optional size and colour per product, and best-selling sizes and colours in Reports. The migration is on the live trial database (`yaana_trial`); `neondb` gets it with its first setup. Owner to do: shop name and logo in the live Settings.

## Now: demo version ready for the owner (2026-12-26)
Committed locally on 2026-12-26 with the owner's approval, **not pushed**. Built on top of Phase 8, decisions D-038 to D-049:
- Product pictures (products, billing cards, bill list) · till with Cash and UPI only · price per bill from the product card · simple dashboard with two
  charts · four report graphs, details folded · own dropdown style and scrollbars · English and Gujarati · owner's logo on bills (80 mm, 58 mm, A4, PDF).
- Mobile number and name typed on the bill become a customer; WhatsApp opens with the bill after Finish, the cashier presses Send.
- Demo shop in `yaana_dev`: 5 products, 4 customers, 2 suppliers, 14 example bills (plus one made by hand). Old test data is kept in `yaana_e2e`.
- **Not possible for free:** automatic UPI confirmation (gateway or bank merchant service) and sending WhatsApp without a press (paid Business API).
- **Open:** the bill's web link works for customers only after hosting · owner's UPI ID, address and phone not entered · shop name on the logo
  ("Customs Clothes") differs from the shop name in Settings · Gujarati wording needs a native reader.

- **Later on 2026-12-26:** own calendar in every date box (D-045) · all exports are themed Excel files (D-046) · dashboard and products layout fixed · WhatsApp auto-send by a linked phone (D-048, not tried with a real phone) · shop laptop setup with desktop icon, automatic start and hourly backup built (D-049, `SHOP_LAPTOP.md`), not yet installed on the shop laptop. The laptop setup is not used: the owner chose Render Free + Neon Free in Singapore (D-052, `HOSTING_RENDER.md`). **Live for testing** at https://yaana-creations.onrender.com on the trial database: about half a second per bill. The nightly backup (`ops/backup`) is in the private repository `yaana-backups`; its first run passed (reported by the owner), the first run by schedule is not seen yet. Trial shop has 5 demo products with pictures. The product window has a "Print labels" button under the barcode (saves first when something changed). UPI: the printed code holds the exact amount and "Print bill first" prints before payment (D-053). Profit and loss opens as five plain lines ("You sold" to "You earned"); the accountant's table is under "See all details", on paper and in Excel. Open: memory check, phone tests, then the real shop database.

## Phase 8 (final QA) finished; waiting for the owner's review (2026-12-25)
Team lead: the former QA ("Swarm") session (D-033). Phases 6.0 to 8 are built and tested on this computer. Committed locally on 2026-12-26 with the owner's approval, **not pushed**.
- **Test results:** 422 unit and database tests; 62 browser tests on the production build (in the full run 61, one was cut off because Windows suspended the
  network; its file was rerun and passes); type check; production build; fresh copy installs and builds without `.env`; backup and restore match (28 tables);
  no schema drift. Rehearsal on an empty database: `db:production` → `/setup` → product → bill → PDF, all correct as the restricted database user.
- **Fixed in Phase 8:** false profit when a purchase cost was missing · Gujarati and Hindi in the PDF · scans lost or taken as an answer · staff saw other
  people's payments · history protection could be switched off with the website's database password · labels for a purchase gave an error · a yearly
  report took 60 s · reprints of debit notes and receipts changed. Details: D-036, D-037, `PERFORMANCE_REPORT.md`, `TESTING_STRATEGY.md` §5e.
- **New migrations:** `20261225160000_payment_print_info`, `20261225170000_payment_return_index`.
- **Needs hardware:** 58 mm, 80 mm, A4 and label printers (start with the 38 × 25 mm label: its bars are 0.25 mm, just under the 0.264 mm GS1 minimum),
  scanner, phone camera, real phones. **Needs a real UPI app:** scan the bill's QR, check name and amount. **Needs WhatsApp:** send one real bill.
- **Needs the accountant:** GST invoice wording, other-state tax and the GST summary · CGST/SGST rounded per line · GST that cannot be claimed added to the
  stock cost · a cancelled bill leaves its original month even if that GST return is filed · uncosted stock valued against opening equity.
- **Needs real hosting:** HTTPS cookies, visitor address for sign-in limits, speed and memory, backups. Host app and database in the same region: at 50 ms per
  request a bill takes 1.7 s.
- **Known limits:** one Admin only · receipts have no number · opening balances cannot be corrected on screen · non-cash money at the till goes to the first bank
  account · a payment on a later returned or cancelled bill may be refused cancellation · dashboard for a whole year 1.6 s and CSV of a year of stock
  movements 4.7 s with 100,000 bills · Safari and Firefox not tested · `npm audit`: 7 high in packages' unused parts, check again before go-live.
- **Dev database** is full of test rows and test shops. A real shop starts with `PRODUCTION_SETUP.md`.
- **Next:** owner review and commit approval → choose free hosting (Phase 9).
- **On hold:** AWS (asks for billing details). Target: free hosting and database without payment details; the app stays plain Next.js + PostgreSQL.
- **Free hosting, first look (web search 2026-12-25; not tried, nothing signed up):** database: Neon Free says permanent, no card, 1 GB per project,
  sleeps after 5 minutes idle (https://neon.com/pricing). App: Vercel Hobby is ruled out (non-commercial use only); candidates are Netlify (sources disagree
  on whether a card is needed) and Cloudflare Workers (check its free CPU limit against password hashing and PDF). Verify on the providers' own terms
  and with a trial deploy before choosing.

## Phase 5 approved (local foundation)
**Phase 5 — approved by the owner 2026-12-25 as a local application foundation.** Not production-ready; real AWS Amplify
compatibility is not approved until Phase 9 tests it on AWS (D-029). The owner manages Git commits.
- Built: Next.js 16 app (login, Direction B shell, permissions, empty dashboard, protected module routes), Seal branding, design
  tokens and components, own auth (scrypt + DB sessions + rate limit), Prisma 7 migrations (25 tables + RLS lock-down) on a private
  local PostgreSQL 18, backup + restore drill, Amplify connector path and smoke-test route.
- Tests: 37 unit/integration + 9 browser — all pass; typecheck, production build and clean-copy build pass.
- Independent review (Swarm session): 3 issues fixed and **independently retested — all pass**:
  1. Dashboard/smoke test needed `_prisma_migrations` (absent on Amplify) → checked first; Amplify-style DB test added.
  2. Clean checkout could not build → `postinstall`/`build` run `prisma generate`; config tolerates a missing URL.
  3. Open redirect after sign-in → `src/lib/safe-next.ts`; unit + browser tests.
  Swarm retest: SQL-only DB dashboard 200 + smoke 4/4 (old code 500); clean copy with no `.env` builds even with install scripts
  off; 8 hostile `next` values end on /dashboard; vitest 37/37; browser 9/9 against the production build; migrations unchanged.
- **Remaining issues** (none block local use; all scheduled in `PHASE6_PLAN.md`): 8 medium hardening items + first-Admin setup
  (Phase 6.0), 15 low findings prioritised (§2: 10 in 6.0, rest Phase 8/9).
- **AWS limitations:** nothing deployed; no AWS account/CLI yet. Untested on AWS: PostgreSQL version, token refresh after 1 h,
  cold start, 7-day pause/resume, `db dump` restore, `X-Forwarded-For` and origin handling on the public domain. Basic is for
  building and a pilot; Pro ($20/month) before daily shop use (D-025) — only with owner approval.

## Repository
Public on GitHub: https://github.com/Sneh177/yaana-creations (branch `main`, D-032). History cleaned before the first push:
Ezo screenshots and captured page text removed from all commits; commits use the GitHub no-reply email. New Phase 5 baseline
commit: see `git log` (message "Phase 5: application foundation; Phase 6 plan rev. 3"). Private backup and research originals:
`D:\Yaana-Creations-private` (not uploaded).

## Pricing & analytics
Pricing, margin and best-seller plan approved by the owner 2026-12-25 (D-028): `docs/PRICING_ANALYTICS_PLAN.md`. Not built; parts
land in Phase 6 (MRP, margin preview, label reminder) and Phase 7 (margin %, best sellers), each after its own approval.
Shared-doc edits from `PRICING_ANALYTICS_DOC_UPDATES.md` are applied (requirements, UI guidelines, decisions, roadmap, feature
matrix, CLAUDE.md); the Swarm session deletes that file once the owner agrees.

## Roadmap (simplified, D-029)
Phase 6 Core features (6.0 hardening first) → 7 Accounting, GST & reports → 8 QA, security & performance → 9 AWS deployment &
final testing. Optional extras in the Future backlog. **Next:** Phase 6 plan rev. 3 approved with D-030 and D-031 (2026-12-25). The owner makes the local Phase 5 commit;
then Phase 6.0 Foundation Hardening only (H1–H9 + approved low fixes), verified independently by the Swarm QA session.
Phase 6.1+ waits for 6.0 to pass QA and owner approval.

## Environment
| Tool | Version | OK? |
|---|---|---|
| Node.js | 24.22.3 | OK |
| npm / npx | 11.19.1 | OK |
| Git | 2.52.0 | OK |
| PostgreSQL | 18.3 | OK — private dev cluster `.devdb/` on port 5433 (system service on 5432 untouched) |
| Docker | 29.7.2 | Not needed (daemon not running) |
| AWS CLI | — | Not installed (needed only for the Amplify deploy/smoke test) |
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
- Phase 5 started on owner approval (see top).