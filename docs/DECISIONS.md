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

## D-033 · 2026-12-25 · Accepted (owner)
Development ownership moved from the first main session to the former QA ("Swarm") session, which is now main developer and team lead. Phases 6.1 to 7
are built without waiting for approval after each step, with teammates in parallel (`TEAM_PLAN.md`); comprehensive QA comes after all features are
done. Commits and pushes still need the owner's approval. AWS setup is on hold (it asks for billing details): target is free hosting and database
without payment details, so the app stays portable (plain Next.js + PostgreSQL). Shop: clothing retail (men, women, kids), no size or colour variants.

## D-034 · 2026-12-25 · Accepted (lead, within approved rules)
- Sign-in attempts are counted per account (username and email share the 20); a proven Admin recovery lifts that account's limit, never the per-IP limit.
- Payments, payment allocations and expenses are protected by the database like bills: no edit or delete, only FINAL → CANCELLED.
- `StockMovement.costDiff`: whatever a movement changes in stock value beyond its own value (selling below zero, rounding of the average) is posted to
  "Stock loss and cost differences", so the stock account always equals the value of the stock (PRICING_ANALYTICS_PLAN §9 note 9).
- A held bill is a saved cart (`Invoice.heldCart`), without lines; finishing it creates the final bill and removes the held row in one transaction.

## D-035 · 2026-12-25 · Accepted (lead, within approved rules)
- Bills, credit notes and debit notes store the shop's and the party's name, address, phone, GSTIN and state as printed on the day (`printInfo`), so a
  reprint never changes (DATABASE_SCHEMA "Snapshots"). Logo, bank details, UPI ID and footer are always today's.
- A shop's own number prefix goes on into the next financial year; a year written inside it moves on.
- Goods sold before any stock was entered carry the sale's cost as average, so the profit stays in the month of the sale. A cost-missing sale that is
  returned or cancelled does not lower a known average.

## D-036 · 2026-12-25 · Accepted (owner asked for both in Phase 8; details by the lead)
- PDF bills use Noto Sans Gujarati and Noto Sans Devanagari (`@fontsource`, OFL-1.1, self-hosted) after IBM Plex Sans, so names in Gujarati and Hindi
  print with correct joined letters. The brand font is unchanged for English and numbers.
- A real shop starts with `npm run db:production` on a new, empty database, then `/setup` (`PRODUCTION_SETUP.md`). The command reads only
  `PRODUCTION_DATABASE_URL`, never deletes anything and refuses a database that has any data. The demo seed stays local-only.

## D-037 · 2026-12-25 · Accepted (lead, within the approved history protection and D-028)
- The live website uses its own database user, created by `npm run db:production`: rows only, no table ownership, no TRUNCATE, no new tables (except
  the smoke test's scratch schema). A leaked website address can then not switch off the history protection. The owner's address is for updates and backups.
- Opening stock and stock-in need a cost. A purchase price entered for uncosted stock values it against opening equity, not profit, and is audited
  (`stock.value`). Profit is labelled incomplete while the period has sales with no cost.
- Debit notes store the item names, HSN and units of the day (`printInfo.items`), so a reprint never changes.
- Receipts and vouchers keep the shop and party details of the day too (`Payment.printInfo`, or the copy on their bill or return).

## D-038 · 2026-12-26 · Accepted (owner's demo requests)
- One picture per product in its own table (`ProductImage`, JPEG/PNG/WebP, 1 MB at most), so product lists stay fast.

## D-039 · 2026-12-26 · Accepted (owner's demo requests)
- The till offers Cash and UPI only. Credit: choose or type a customer and enter a smaller cash amount. Other modes stay for old bills, purchases and payments.
- The dashboard shows eight figures, the 30-day sales chart and the best sellers. Reports open with four graphs; the detailed reports are folded below.
- Clicking a product card lets a person with the price permission set quantity and price for that bill only.

## D-040 · 2026-12-26 · Accepted (lead)
- Dropdowns stay native `<select>` styled with `appearance: base-select`; browsers without it show their own list. No package added.

## D-041 · 2026-12-26 · Accepted (owner's demo requests)
- English and Gujarati, chosen per browser (cookie `yc_lang`). The English text is the key in `src/i18n/gu.ts`; a test fails when a text has no entry.
  Bills and PDFs stay in English. A native reader should check the wording.

## D-042 · 2026-12-26 · Accepted (owner's demo requests)
- Mobile number and name are typed on the bill. On saving they become a customer (matched by number first). WhatsApp then opens with the bill for that
  number; the cashier presses Send. Sending without a press needs the paid WhatsApp Business API: not built.
- UPI stays confirmed by the cashier. A plain UPI QR gives the app no payment message; automatic confirmation needs a payment gateway or a bank's
  merchant service: not built.

## D-043 · 2026-12-26 · Accepted (lead)
- Browser tests use their own database (`yaana_e2e`) and server (port 3100, build folder `.next-e2e`), so the demo shop in `yaana_dev` stays clean.
  `npm run db:demo` fills an empty local shop with 5 products and a few bills; it refuses a shop that has products.

## D-044 · 2026-12-26 · Accepted (owner's request)
- New bill design: rounded logo, item/quantity/amount columns, customer name, mobile and address, pale PAID stamp behind the figures, large thank-you,
  torn-paper edge on screen only. A bill with money due shows a UPI code for that amount; a bill paid by UPI shows the shop's code without an amount,
  so nobody pays twice by mistake; a cash bill shows none. The address can be typed on the bill with the name and number.

## D-045 · 2026-12-26 · Accepted (owner's request)
- Dates are chosen in our own calendar (`src/components/date-input.tsx`), shown as 26 Dec 2026, in English or Gujarati, with arrow keys. No package added.

## D-046 · 2026-12-26 · Accepted (owner's request)
- Every export (reports, customer/supplier statements, products) is an Excel file (.xlsx) in the shop's colours, in the chosen language: heading, notes, striped rows, totals, rupee format, filters, ready to print. A CSV cannot hold any of that.
- Written by `src/lib/xlsx.ts` without a package. The product **import** and its template stay CSV; an exported file is for reading, not for importing.

## D-047 · 2026-12-26 · Pending (owner to choose hosting)
- Amplify is dropped by the owner; they asked about Vercel and a free database.
- Vercel Hobby (free) is for non-commercial use only, so a shop needs Pro, listed at $20 a month (vercel.com/legal/terms, vercel.com/pricing).
- Proposed free pair: app on Netlify Free (commercial use allowed, 300 credits a month, paused when used up, runs in Ohio) + database on Neon Free (1 GB, 100 compute hours a month), created in the same region.
- Supabase Free: 500 MB, no backups, paused after a week without use.
- Not tried yet: Next.js 16 on Netlify, speed from India, whether sign-up asks for a card.

## D-048 · 2026-12-26 · Accepted by the owner (built in a separate Antigravity session)
- Bills with a mobile number are sent on WhatsApp by themselves, with the A4 PDF, through a linked device (`@whiskeysockets/baileys`, `src/server/services/whatsapp.ts`). Not linked or failed: the old one-press way.
- **Unofficial:** it breaks WhatsApp's terms and the number can be banned; use a spare number. `.wa-auth/` holds the login of that WhatsApp: never commit or share it.
- **Needs a server that is always on and keeps its files.** It does not work on Vercel or Netlify functions; see D-047.
- Not checked with a real linked phone. `sendMessage` also succeeds for a number that has no WhatsApp, so "sent" is not proof of delivery.

## D-049 · 2026-12-26 · Built, waiting for the owner's setup on the shop laptop
- The shop has a laptop and a mobile. Recommended setup: app, database and WhatsApp auto-send on the laptop, an hourly backup copied to a Google Drive folder; phone access through a Cloudflare tunnel later. Guide: `docs/SHOP_LAPTOP.md`.
- Why not the database on Neon: every bill would travel to Singapore and back several times (1.7 s at 50 ms), no billing without internet, and the free plan restores only 6 hours back.
- Render + Neon stays the choice if the shop ever works without a laptop.

## D-050 · 2026-12-26 · Accepted by the owner: database on Neon, app on the shop laptop
- Replaces the database part of D-049. The owner accepts about 2 seconds per bill and has internet all the time.
- The rest of D-049 stays: icon, automatic start, WhatsApp auto-send, and our own backup to Google Drive (free Neon restores only 6 hours back).
- Tried 2026-12-26 on a throw-away database `yaana_try` in the owner's Neon project (Singapore, PostgreSQL 18, Free), since deleted; the shop database there is still empty.
  - `db:production` works (50 s). Setup, sign-in, products and 13 bills worked.
  - **Speed: 4.0 to 8.5 s per bill** from the owner's computer (0.4 s on a local database, same script). Cause: a bill makes 27 database requests in a row and one request took 0.1 to 0.3 s. The owner accepted about 2 s, so this is open again.
  - **Backup:** `pg_dump` works (18 s), but the file does not restore as it is on an ordinary PostgreSQL: Neon writes `SET (pg_attver=...)` for every column, and the site user's `yc_app` policies need that user to exist. Without those lines all 29 tables matched. Restoring onto Neon itself works (52 s, site user present).
    `db:restore-check` was not run against Neon; it and `SHOP_LAPTOP.md` need this fix if Neon stays.

## D-051 · 2026-12-26 · Accepted by the owner: database on the shop laptop, Neon unused (replaces D-050)
- Reason: 4.0 to 8.5 s per bill on Neon. In the rehearsal on a local shop database most bills took 0.1 to 0.4 s (one 2.3 s).
- Back to D-049, with the hourly backup to Google Drive. A lost laptop costs the bills since the last uploaded backup.
- `npm run db:local -- shop [backup file]` makes the shop database, empty or from a backup. Before, `db:production` stopped on a laptop database (its user may not create users).
- `db:restore-check` and `db:backup` now use `BACKUP_DATABASE_URL` when it is set: the restricted site user may not make a database or read all of it.
- The owner's Neon project stays, empty. Changing the code from afar does not need Neon; automatic updates are proposed, not built.

## D-052 · 2026-12-26 · Decided by the owner: 100% cloud, Render Free + Neon Free in Singapore (replaces D-051)
- No laptop hosting, local shop database or tunnel. No card, no cost. The laptop scripts stay in the project, unused.
- WhatsApp auto-send is off there (`WA_AUTO_SEND=off`); the library is loaded only when it is used. Bills go out through `wa.me` with the bill link.
- Measured here with the production build on Windows: 326 MB after seven pages, 365 MB with 30 PDFs (limit 512 MB). Render's 0.1 CPU was not imitated. Live result: about half a second per bill (first one 1.7 s), so the 4 to 8.5 s of D-050 came from the distance between the owner's computer and Neon.
- Backup (2026-12-26): a nightly GitHub job in a private repository, with a read-only database user, that restores and compares every file. Not in the public repository, whose job files anyone can download.
- Tests use the database `yaana_trial`; `neondb` stays empty for the real shop. Guide: `docs/HOSTING_RENDER.md`.

## D-053 · 2026-12-26 · The printed UPI code always holds the amount; "Print bill first"
- The owner's customers pay from the paper bill. A bill settled by UPI used to print a code without an amount; now it holds the UPI payment. Risk accepted: a PAID bill can be scanned and paid again.
- "Print bill first" in the UPI window saves the bill as paid by UPI and prints it as still to pay (`/print/invoice/<id>?pay=1`), without the PAID stamp. WhatsApp is not opened then, because the shared bill says PAID.
- Limit: the app cannot see whether the money came. If it did not, the Admin cancels the bill.

## D-054 · 2026-12-26 · Asked by the owner: optional size and colour, to see which sell most (replaces "no size or colour variants")
- Both are optional. Size types: Clothes, Jeans, Kids (by age), Free size; other sizes and colours can be typed.
- **Each size and colour is a product of its own**, with its own stock, cost and barcode, named "Cotton Shirt, Black, M". So a scan already says the size, and billing, stock, purchases, returns, labels and the ledger work unchanged. The form adds up to 60 at once, all or none.
- Sizes added together share one stored picture (`pictureFromId`); a product can still get its own.
- Reports "Sales by size" and "Sales by colour" and two graphs on Reports, by pieces, less returns. They use the size and colour the product has today, so marking an old product also counts its earlier sales.
- Limits: a new size of an existing product is added as a new product (the details are typed again); a price change is made on each size.
- Migration `20261226180000_product_size_colour`: adds three empty columns, changes no data. It goes to the live database before the push.
- Colour names are shown with a dot of the colour; the codes are fixed in the app (`COLOUR_CODES`), typed names use the last word they share ("Dark green" = green). Reports opens with four plain figures (You sold, These items cost you, Your expenses, You earned) in place of the Profit graph.

## D-055 · 2026-12-26 · Asked by the owner: their own round logo in the app (replaces the Seal logo of D-026)
- Sign-in page: `public/brand/logo-round.webp`. Menu, browser tab and phone icon: only its YC sign (`sign-round.png`, `icon-*.png`), because the full picture cannot be read at that size. The name beside it is the drawn "YANA CREATIONS".
- The owner confirmed the spelling "YANA" (2026-12-26), so the app shows "Yana Creations". The repository, web address and database keep "yaana". The logo and shop name on bills are shop settings.
