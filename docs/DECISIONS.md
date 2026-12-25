# Decision Log

Format: ID · date · status (Accepted / Proposed / Pending owner) · decision · why.

## D-001 · 2026-12-25 · Accepted
Single full-stack Next.js app at `D:\Yaana-Creations`, local Git only (no remote yet). — Owner's instruction.

## D-002 · 2026-12-25 · Accepted (revised by owner: "ready for future expansion without building SaaS now")
**One business per installation in the MVP.** No multi-business switching, sign-up for other businesses or subscriptions.
Records still carry a `businessId` and all data access goes through one service layer, so multi-business can be added
later without rewriting tables or queries. (Earlier proposal: full multi-tenant from day one — dropped as unnecessary now.)

## D-003 · 2026-12-25 · Accepted (owner: "maintain accurate monetary calculations")
Money stored as Postgres `numeric(14,2)` (Prisma `Decimal`, decimal library in code); quantities `numeric(14,3)`.
Never JS `number` for money. Tax per line rounded to paisa; bill round-off to nearest rupee as a separate line.

## D-004 · 2026-12-25 · Accepted (owner: "appropriate accounting records… complexity behind the scenes")
Every sale, purchase, return, payment and expense posts balanced ledger entries internally. No accounting screens
(journals, chart of accounts) in the MVP; ledger powers balances, outstanding and profit & loss.

## D-005 · 2026-12-25 · Accepted
Online-only MVP (no offline mode); installable PWA. Offline is a future feature.

## D-006 · 2026-12-25 · Accepted
Login with email/username + password (hashed). Mobile OTP / Google login are future features.

## D-007 · 2026-12-25 · Accepted
Printing via the browser print dialog with dedicated layouts: thermal 58/80 mm receipts, A4 invoices, A4 sticker
sheets and thermal label rolls for barcodes; server-generated PDF for download/WhatsApp. Direct ESC/POS later.

## D-008 · 2026-12-25 · Accepted (owner: "Install REA project-only")
Node.js upgraded 24.12.0 → 24.22.3 (same major, winget). REA 7.2.0 installed in `D:\Tools\rea` (pinned) and registered
with `claude mcp add --scope local` from this folder. REA is available only in this project; the REA skill is not installed.

## D-009 · 2026-12-25 · Superseded by D-026
Brand colours, typography, logo — to discuss in Phase 4. We will not reuse Ezo's palette or layouts.

## D-010 · 2026-12-25 · Accepted
REA used on public, logged-out pages of store.ezobooks.in and app.ezoapps.com (Phase 1.1). Raw evidence gitignored.

## D-011 · 2026-12-25 · Accepted (owner: "Stop automated Ezo research")
No further automated access to Ezo properties (their terms prohibit it). Yaana stays an independent implementation:
no Ezo code, text, images, layouts or names. A quick legal opinion before launch is advisable.

## D-012 · 2026-12-25 · Accepted (reduced)
Keep only the standard patterns the MVP needs: logged-out redirect (route guard), per-page code splitting (Next.js default),
installable PWA manifest, error logging without personal data.

## D-013 · 2026-12-25 · Accepted (owner: "basic email for password resets and account management")
Transactional email for password reset and account emails only. Provider chosen in Phase 3 (SMTP or a low-cost service).

## D-014 · 2026-12-25 · Accepted (owner: "finalized invoices must not be permanently deleted")
Finalised invoices, purchases, returns and payments are never permanently deleted. Mistakes are corrected by
**cancel** (Admin, reason, number kept, effects reversed) or by a **return**. Finalised invoices are not edited (simpler
and audit-proof). Held/parked bills can be discarded.

## D-015 · 2026-12-25 · Accepted (owner: "Admin and Billing Staff only")
Two roles: Admin and Billing Staff (matrix in PRODUCT_REQUIREMENTS §3). More roles are a future feature.

## D-016 · 2026-12-25 · Accepted (owner)
Target users: general retail businesses. No specific thermal printer model yet → support 58 mm and 80 mm through the
browser print dialog and test on at least one common ESC/POS printer before launch.

## D-017 · 2026-12-25 · Accepted (owner)
Profit uses **moving average purchase cost**, captured on each sale line at the time of sale (history never changes when
later purchases change the average). Simple, standard for retail, and easy to explain.

## D-018 · 2026-12-25 · Accepted (owner: CA availability not confirmed)
Use documented GST/accounting defaults (PRODUCT_REQUIREMENTS §6), keep them isolated/configurable, and label GST
reports "verify with your accountant" until a CA reviews them.

## D-019 · 2026-12-25 · Accepted (owner)
Stack confirmed: Next.js, TypeScript, PostgreSQL, Prisma. All other libraries (UI kit, auth, PDF, barcode, Excel) are
chosen in Phase 3 only if a core feature needs them, with the reason recorded.

## D-020 · 2026-12-25 · Accepted (owner)
Libraries: zod (validation), tailwindcss (styling; component kit in Phase 4), bwip-js (barcodes, labels, UPI QR),
barcode-detector (camera scanning fallback), @react-pdf/renderer (PDF), nodemailer (reset email), vitest + Playwright (tests).
No auth framework (Node `crypto` scrypt + DB sessions), no Redis/queues, no chart or Excel library (SVG chart, CSV for Excel).
Prisma **7.x** rather than the brand-new Prisma 8 (different workflow, too new for financial data).

## D-021 · 2026-12-25 · Accepted (owner)
Stock ledger + cached values: `StockMovement` is the append-only record; `Product.stockQty/avgCost` are cached and updated
only in the same locked transaction; a reconciliation check proves they match. Fast POS lookups without losing the audit trail.

## D-022 · 2026-12-25 · Accepted (owner)
Duplicate protection by the database, not only code: unique invoice numbers per FY, unique `clientRequestId` per document,
unique `sourceKey` per stock movement, one journal (and at most one reversal) per document; cancel uses a conditional update.

## D-023 · 2026-12-25 · Accepted (owner)
Average cost follows **posting order**, not document date. A back-dated purchase affects future sales only; past profit never
changes (matches PNL-08). Returns/cancellations reverse at the original line cost.

## D-024 · 2026-12-25 · Accepted (owner)
Printing via the browser print dialog with 58/80 mm, A4 and label layouts (no print drivers/apps of our own); WhatsApp via
the phone's share sheet (PDF file) or a wa.me link with a revocable token link to the PDF. Barcodes generated as in-store
EAN-13 (prefix 2). Direct ESC/POS printing is a future feature.

## D-025 · 2026-12-25 · Accepted (owner)
Host on **AWS Amplify Basic ($0/month), Mumbai**, using its included PostgreSQL through Prisma (`@prisma/adapter-pg` +
`@aws-amplifygen3/db-js`) instead of a separate RDS instance. Keep our own login (Amplify auth has no roles; its users are not
in dumps) and do not use the Amplify Data API (tables locked). Local development unchanged (local PostgreSQL).
Basic's limits (~200 awake backend hours/month, no AWS restore, 7-day idle pause) make it suitable for building and a pilot,
not all-day shop billing: **upgrade the same app to Amplify Pro ($20/month)** before daily use. Own nightly dumps on Basic.
Details: HOSTING_AMPLIFY.md.

## D-026 · 2026-12-25 · Accepted (owner: "B + Seal")
Phase 4 design system: owner's golden-brown palette refined for contrast (secondary text #6B6B73, input borders #9A9384,
brand-600 #865A2B for text), semantic colours kept separate; **Lucide** icons (ISC, free); free OFL fonts only.
Three directions prototyped (A Minimal Warm, B Premium Brown, C Modern Neutral) and three logo concepts (Path, Seal, Facet).
**Recommended: Direction B + logo Concept 2 (Seal) + IBM Plex Sans.** Details: UI_UX_GUIDELINES.md, prototypes in
`design/` (kept out of `src/`). **Owner approved Direction B + Seal + IBM Plex Sans on 2026-12-25.** Final kit:
`design/brand/yaana-seal/` (outlined wordmark, SVG masters, PNGs, favicon, PWA icons). A and C stay as reference only.

## D-027 · 2026-12-25 · Accepted (owner approved Phase 5 as a local foundation)
Foundation choices made while building Phase 5:
- **UI components:** our own small set (`src/components/ui`) on the Tailwind tokens from D-026, instead of shadcn/ui.
  The approved design needs only buttons, fields, badges, panels, toasts and dialogs; the native `<dialog>` gives focus
  trapping and Esc for free, so no Radix/shadcn packages are needed. Can be revisited if a complex widget needs it.
- **Login:** our own (D-020) — scrypt password hashes, database sessions (only a SHA-256 of the cookie token is stored),
  idle + 7-day expiry, rate limiting in the database. No auth framework.
- **Local database:** a private PostgreSQL 18 cluster in `.devdb/` on port 5433 (`npm run db:local`), so the system
  PostgreSQL service and Docker are not needed. App role `yaana` is not a superuser. Tests use a separate `yaana_test` database.
- **Versions pinned exactly:** Next 16.5, React 19.3, Prisma 7.10, Tailwind 4.3, TypeScript 6.0, Vitest 5, Playwright 1.66
  (browser tests use the installed Microsoft Edge — no browser download).
- **Known `npm audit` warnings (accepted for now):** `better-auth` inside `@aws-amplifygen3/db-js` (we never use Amplify auth;
  no fix released) and `effect` inside the Prisma CLI (development tool only; the fix needs Prisma 8). Recheck before go-live.

## D-028 · 2026-12-25 · Accepted (owner)
Pricing, margin and best-seller rules. Full rules and tests: PRICING_ANALYTICS_PLAN.md.
- **Purchase cost** excludes GST that can be claimed back and includes GST that cannot (refines PNL-11).
- **Cost of a sale:** moving average; if there is none, the product's purchase price; if that is also missing, the sale is
  saved but flagged "Cost missing" and never shown as real profit.
- **Margin %** (profit ÷ net sales) is shown, not markup %. Cost and profit are Admin only, enforced on the server.
- **Held bills** keep their original selling price; stock and tax are checked again at checkout.
- **"Prices include GST"** is locked once products exist.
- **Best sellers** (monthly, Admin only) rank by sales value, quantity or gross profit.
- **MRP** is an optional product field, added later through a new migration.
- **Safeguards:** a bill with a return cannot be cancelled; a cancellation reverses sales and cost on the original bill date;
  a full return equals the original bill exactly (round-off is stored on the return); past profit never changes.
- **History protection:** the database refuses edits and deletes on stock movements, ledger entries and the audit log;
  corrections use reversal or adjustment entries.
- **Purchase-bill tick** "GST on this bill cannot be claimed back": approved, subject to accountant confirmation.

## D-029 · 2026-12-25 · Accepted (owner)
Roadmap simplified: the separate "Advanced features" phase is removed. Remaining phases: 6 Core features (starting with
6.0 Foundation hardening), 7 Accounting, GST and reports, 8 QA, security and performance, 9 AWS deployment and final testing.
Optional extras move to the Future backlog. Phase 5 is approved as a **local** foundation only; production readiness and
real AWS Amplify compatibility are not approved until Phase 9 tests them on AWS.

## D-030 · 2026-12-25 · Accepted (owner approved Phase 6 plan rev. 3)
Phase 6 runs as **separate Claude Code sessions, each in its own git worktree** (Agent Teams is CLI-only; a second `next dev` in one
folder refuses to start), coordinated by one **integration lead** (main session) that alone owns `prisma/schema.prisma`, every new
migration, shared code and config, and shared docs; module agents own only their module folders, use their own `_test` database
and port, and never commit. Requires a local Phase 5 commit by the owner first. Details: PHASE6_PLAN.md §0, §3.

## D-031 · 2026-12-25 · Accepted (owner approved the proposed numbers)
Login limits (SEC-04 said 5 per identifier and per IP; code used 20 per IP): 5 wrong passwords per username + IP, 20 per username
from any IP, 30 per IP across usernames, each in 15 minutes. A successful sign-in resets the username-based counts only, never the
per-IP count. With no trusted client IP (local now; Amplify until confirmed in Phase 9) only the per-username limit applies. Refused
attempts are stored as refused and never counted. Trade-off: lower numbers stop guessing sooner but make deliberate lockout easier.
Details: PHASE6_PLAN.md §1 (H1, H2) and §1d.

## D-032 · 2026-12-25 · Accepted (owner)
Public GitHub repository https://github.com/Sneh177/yaana-creations (public by the owner's choice), branch `main`. Before the first
push the local history was rewritten (nothing had been published): the 9 Ezo screenshots and `rea-scenario-summary.json` (captured
Ezo page text) were removed from every commit, and author/committer email changed to the owner's GitHub no-reply address. All five
commits, messages, dates and application code kept. Originals and a full pre-rewrite Git bundle are kept privately in
`D:\Yaana-Creations-private` (never uploaded). `.gitignore` blocks research images and summaries. No force pushes.
