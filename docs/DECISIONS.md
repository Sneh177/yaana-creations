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
