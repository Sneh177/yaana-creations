# Technical Architecture — Yaana Creations

_Phase 3 · 2026-12-25 · Status: draft for owner review. No application code yet._
GST and accounting rules here are our documented defaults and **must be validated by a professional before production** (D-018).

---

## 1. Big picture
One Next.js application (UI + server) talking to one PostgreSQL database. Nothing else is required to run it.

```
Browser (phone / tablet / PC)
   │  HTTPS
   ▼
Next.js app (App Router, TypeScript)
   ├─ Pages & components (React)            ← what users see
   ├─ Server Actions / Route Handlers        ← the only entry points for data
   │     └─ auth + permission check + Zod validation
   ├─ Services (business rules)              ← billing, stock, costing, payments, reports
   │     └─ pure calculators (money, GST, average cost, profit) — no DB, fully unit-tested
   └─ Prisma client                          ← database access, transactions
          ▼
PostgreSQL (single database)  ── nightly encrypted backups → off-server storage
SMTP email (password reset only)
```

## 2. Libraries (only what the 20 features need)
| Need | Library | Why this one / why not more |
|---|---|---|
| App framework | **next** 16.x, **react** 19.x | Confirmed stack (D-019) |
| Language | **typescript** | Confirmed stack |
| Database access | **prisma** 7.x + **@prisma/client** 7.x | Confirmed stack. Prisma 8 is a brand-new major with a different workflow; we start on mature 7.x (schema validated with 7.10.1) |
| Database driver | **pg** + **@prisma/adapter-pg** | Prisma 7's standard PostgreSQL driver; same driver locally and on Amplify |
| Amplify connection | **@aws-amplifygen3/db-js** (deployed only) | Gives signed, TLS connection settings for the Amplify database (HOSTING_AMPLIFY.md §4) |
| Money maths | `Prisma.Decimal` (decimal.js, bundled with Prisma) | Exact decimals; **no extra package** |
| Input validation | **zod** | Validates every request at the server boundary; same schemas reused by forms |
| Styling | **tailwindcss** | Small CSS output, fast to build simple screens. Component kit decided in Phase 4 |
| Barcodes + UPI QR | **bwip-js** | One library generates EAN-13, Code 128 and QR as SVG; works in browser and server |
| Camera scanning | **barcode-detector** (polyfill) | Uses the browser's built-in BarcodeDetector where available (Android Chrome); loads a WebAssembly fallback only when missing (iOS Safari, Firefox) |
| PDF invoices | **@react-pdf/renderer** | Server-side PDF from React components; no headless browser to install |
| Email | **nodemailer** | Standard SMTP for password reset; works with any provider |
| Testing | **vitest**, **@playwright/test** (dev only) | Unit/integration tests and browser tests |

Not used (and why): no auth framework (our needs are small; built-in Node `crypto` covers hashing and tokens), no Redis/queues,
no state-management library, no chart library (one simple SVG chart), no Excel library (CSV with UTF-8 BOM opens correctly in Excel;
`.xlsx` can come later), no ORM add-ons, no Sentry in MVP (structured server logs; can be added later).

## 3. Folder structure (planned)
```
src/
  app/                      Next.js routes (UI)
    (auth)/login, reset-password
    (app)/dashboard, pos, invoices, returns, products, labels, stock, purchases,
          customers, suppliers, payments, expenses, reports, settings, users, audit
    api/                    Route handlers: invoices/[id]/pdf, share/[token], exports/*.csv, health
    share/[token]/          Public invoice PDF link for WhatsApp (token-protected)
  server/
    actions/                Server Actions — thin: auth → validate → call service → map result
    services/               billing.ts, purchases.ts, returns.ts, stock.ts, payments.ts, expenses.ts,
                            reports.ts, products.ts, parties.ts, settings.ts, users.ts, audit.ts
    ledger/                 posting rules (document → balanced journal lines)
    auth/                   sessions, password hashing, permissions, rate limiting
    db.ts                   Prisma client (single instance)
  lib/                      Pure, framework-free code (unit-tested)
    money.ts                Decimal helpers, rounding, Indian number formatting, amount in words
    gst.ts                  line tax, inclusive/exclusive, CGST/SGST/IGST split, GSTIN checksum
    costing.ts              moving average cost rules
    profit.ts               gross/net profit formulas
    numbering.ts            financial year code, number formatting
    barcode.ts              EAN-13 check digit, in-store code generator
  components/               UI components (POS cart, scanner input, print layouts, label sheets)
  generated/prisma/         Generated Prisma client (gitignored)
prisma/schema.prisma        Database schema (draft in Phase 3)
tests/unit, tests/integration, tests/e2e
```
Rule: pages never import Prisma. Only `server/services` touch the database, always with `businessId` (keeps future
multi-business possible, D-002).

## 4. Authentication & permissions
- **Login:** username or email + password. Passwords hashed with Node's built-in `crypto.scrypt` (random salt, strong cost
  parameters stored with the hash). Constant-time comparison.
- **Sessions:** random 32-byte token in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie; only its SHA-256 hash is stored in
  the `Session` table. Idle timeout (default 12 h, setting) and absolute expiry (7 days). Logout deletes the session.
  Deactivating a user deletes all their sessions immediately.
- **Rate limiting:** `LoginAttempt` table — after 5 failures in 15 min per username or IP, wait 15 min. No extra services.
- **Password reset:** single-use token (hash stored, 30 min expiry) emailed via SMTP; resetting signs out all sessions.
- **Route guard:** Next.js middleware redirects to `/login` when no session cookie (fast check). The **real check** happens
  in every Server Action / Route Handler: `requireUser()` loads the session and user, then `can(user, action)`.
- **Permissions:** one table in code (`server/auth/permissions.ts`) mapping actions → roles, exactly as
  PRODUCT_REQUIREMENTS §3. Example: `invoice.cancel: [ADMIN]`, `invoice.create: [ADMIN, STAFF]`,
  `invoice.editPrice: ADMIN or (STAFF and business.staffCanEditPrice)`. UI hides what a role can't do; server refuses anyway.
- **CSRF:** Server Actions verify Origin/Host (built into Next.js); our POST route handlers check Origin too.

## 5. Billing transaction flow (finalise a POS bill)
The POS sends **what was scanned and chosen** (product IDs, qty, entered price/discount, payment split, customer, and a
`clientRequestId` UUID created when the cart starts). The server **recalculates every amount**; client totals are never trusted.

```
finaliseInvoice(input)
 1. requireUser(); can('invoice.create'); Zod-validate input
 2. If price/discount differs from product price and user lacks 'invoice.editPrice' → reject
 3. Compute lines with lib/gst (taxable, CGST/SGST or IGST, round-off) — pure function
 4. BEGIN TRANSACTION
    a. Idempotency: if an invoice with this clientRequestId exists → return it (no new effects)
    b. Lock product rows:  SELECT … FOR UPDATE  (sorted by id → no deadlocks)
    c. Negative-stock policy check (WARN → allowed with flag, BLOCK → reject)
    d. Allocate number: UPDATE NumberSeries SET nextSeq = nextSeq + 1 … RETURNING  (row lock; gap-free)
    e. Insert Invoice (FINAL, number) + InvoiceLines with unitCost = product.avgCost (captured now)
    f. Insert StockMovements (sourceKey "SALE:<lineId>", UNIQUE) and update product.stockQty
    g. Insert Payment(s) + allocations; set invoice.amountPaid
    h. Post ledger journal (source INVOICE, UNIQUE per document) — must balance or throw
    i. Insert AuditLog
    COMMIT   (any failure → ROLLBACK → nothing saved, number not consumed)
 5. Return invoice → client prints (auto-print setting), PDF/WhatsApp buttons
```
- **Held bills:** stored as `Invoice(status=HELD)` without number, stock or ledger effects; finalising runs the same flow.
- **Credit sale:** customer required; unpaid remainder becomes receivable (ledger AR with partyId).
- **Cancel (Admin):** `UPDATE Invoice SET status='CANCELLED' WHERE id=? AND status='FINAL'` (conditional — a second
  cancel updates 0 rows and is rejected), then reversal stock movements (`SALE_CANCEL:<lineId>`, UNIQUE) at the original
  line cost, reversal journal (`isReversal=true`, UNIQUE), cancel linked checkout payments, audit. Number is kept.
- **Isolation:** PostgreSQL READ COMMITTED + explicit row locks on products and number series is sufficient and simple.

## 6. Inventory movements & moving average cost (D-017)
Stock is a ledger of movements; `Product.stockQty` and `Product.avgCost` are cached results updated in the same
transaction (row locked) and verified by reconciliation tests. All costs are **excluding GST** for GST-registered shops;
for non-registered shops GST paid on purchases is included in cost (PNL-11; accountant to confirm).

Let `Q` = current stock qty, `A` = current average cost (4 decimals).

| Event | Stock | Unit cost used | New average cost |
|---|---|---|---|
| Opening stock (qty q) | +q | product.purchasePrice (c) | A = c (first value) |
| Purchase finalised (q at unit cost c*) | +q | c = landed unit cost of the line | if Q ≤ 0: A' = c; else A' = (Q·A + q·c) / (Q + q) |
| Sale finalised | −q | A (captured on the sale line) | unchanged |
| Sales return | +q | original sale line unitCost (s) | if Q ≤ 0: A' = s; else A' = (Q·A + q·s) / (Q + q) |
| Sale cancelled | +q per line | original sale line unitCost | same formula as sales return |
| Purchase return | −q | original purchase line unitCost (c) | if Q − q > 0: A' = (Q·A − q·c) / (Q − q), but if A' < 0 keep A; else A unchanged |
| Purchase cancelled | −q per line | original purchase line unitCost | same as purchase return |
| Adjustment out (damaged/lost) | −q | A | unchanged |
| Adjustment in (found/correction) | +q | A (or purchasePrice if A = 0) | unchanged when cost = A |

\* Landed unit cost = (line taxable value after line discount and share of bill discount) ÷ qty, + GST ÷ qty only if the shop is not GST registered.

Guarantees:
- **Historical profit is frozen:** each sale line stores `unitCost` and `costTotal` at finalise; reports read stored values,
  never the current average. Later purchases cannot change past profit (PNL-08).
- **Posting order, not document date, drives the average:** a back-dated purchase affects future sales only (documented
  limitation; avoids rewriting history).
- **No duplicate movements:** `StockMovement.sourceKey` is UNIQUE (`SALE:<lineId>`, `SALE_CANCEL:<lineId>`,
  `SRET:<returnLineId>`, `PUR:<lineId>`, `PUR_CANCEL:<lineId>`, `PRET:<returnLineId>`, `ADJ:<id>`, `OPEN:<productId>`).
  Combined with idempotency keys and conditional status updates, replays and double clicks cannot post twice (PNL-12).
- **Return limits:** `returnedQty` on sale/purchase lines is checked and increased in the same transaction
  (`returnedQty + q ≤ qty`).
- **Rounding:** average cost kept to 4 decimals; money values (cost totals, ledger) rounded to 2 decimals with
  half-up rounding at the line level.

## 7. Profit calculation (PNL-01…12)
All figures exclude GST; cancelled documents are excluded (their reversal entries net to zero).
```
Net sales        = Σ invoice line taxableValue (FINAL)            − Σ sales return line taxableValue
COGS             = Σ invoice line costTotal (FINAL)               − Σ sales return line costTotal
Stock adj. loss  = Σ adjustment value out                         − Σ adjustment value in
Gross profit     = Net sales − COGS − Stock adj. loss
Expenses         = Σ expense amount (excl. GST if registered & GST captured)   (FINAL only)
Round-off        = Σ invoice roundOff − Σ purchase roundOff (small income/expense line)
Net profit       = Gross profit − Expenses + Round-off
```
- Same numbers come from the ledger accounts (SALES, SALES_RETURN, COGS, STOCK_ADJ, EXP_*, ROUND_OFF), and a test
  asserts both methods agree.
- Per-bill and per-product gross profit = line taxable value − line costTotal (net of returns).
- Purchase returns do not touch revenue or COGS directly; they reduce inventory at original cost (and the payable).

## 8. Accounting records behind the scenes (D-004)
Every finalised document posts one balanced journal (`Journal` UNIQUE per source document; reversal at most once).
Examples (GST-registered shop):
| Document | Debit | Credit |
|---|---|---|
| Sale | AR (party) or Cash/Bank; COGS | SALES (taxable), GST_OUT_*, ROUND_OFF (±); INVENTORY (cost) |
| Sales return | SALES_RETURN, GST_OUT_*; INVENTORY | AR (party) or Cash/Bank (refund); COGS |
| Purchase | INVENTORY, GST_IN_* | AP (supplier) or Cash/Bank |
| Purchase return | AP or Cash/Bank | INVENTORY, GST_IN_* |
| Payment in / out | Cash/Bank / AP | AR / Cash/Bank |
| Expense | EXP_<category>, GST_IN_* | Cash/Bank |
| Stock adjustment out / in | STOCK_ADJ / INVENTORY | INVENTORY / STOCK_ADJ |
| Opening stock / balances | INVENTORY / AR | OPENING_EQUITY / AP |
Party balance = Σ AR/AP entries for that party. Cash & bank balance = Σ entries on those accounts. No accounting screens.

## 9. Invoice numbering
- Series per document type and financial year: `NumberSeries(businessId, type, fyCode)` UNIQUE, e.g.
  `INV/26-27/0001`, `CN/26-27/0001` (credit note), `DN/26-27/0001` (debit note), `PUR/26-27/0001`.
- FY from the **document date** (April–March). New FY → new series row created automatically with `nextSeq = 1`.
- Allocation inside the finalise transaction (`UPDATE … RETURNING`), so rollback returns the number — no gaps from
  failed saves, no duplicates under concurrency; `Invoice @@unique([businessId, fyCode, seq])` is the final safety net.
- Format ≤ 16 characters (GST rule as we understand it — accountant to confirm). Prefix editable in settings (not mid-year
  if invoices exist).
- Held bills and drafts get no number. Cancelled invoices keep theirs.

## 10. Barcode scanning & generation
- **Hardware scanners (USB/Bluetooth, keyboard mode):** POS keeps a focused search box; a scanner "types" the code and
  presses Enter. We also detect very fast keystroke bursts so a scan works even if focus is elsewhere on the POS page.
  Exact match on `barcode`, then `sku`. No drivers or libraries needed.
- **Instant lookup:** when the POS opens it loads active products (id, name, codes, price, GST rate, stock) into the browser
  and looks scans up locally; the server still re-checks every price and stock level at Finalise.
- **Camera:** `BarcodeDetector` (native on Android Chrome) with the `barcode-detector` polyfill loaded on demand for other
  browsers. Needs HTTPS and camera permission. Formats: EAN-13, EAN-8, UPC-A/E, Code 128.
- **Generation:** products without a barcode get an **in-store EAN-13** (prefix `2`, a 11-digit running number, check digit),
  unique per business (DB constraint). Existing manufacturer EAN/UPC codes are kept as-is.
- **Labels:** rendered as SVG with bwip-js into print layouts: A4 sticker sheets (65-up, 24-up) and thermal label rolls
  (50×25 mm, 38×25 mm) using CSS `@page` sizes; printed via the browser print dialog.

## 11. Printer compatibility
| Printer | How | Notes |
|---|---|---|
| Thermal receipt 58 mm / 80 mm (USB or network) on Windows/macOS | Browser print with receipt layout (`@page { size: 58mm auto }` / `80mm`), printable widths ~48 mm / ~72 mm | Install the printer's driver and set its paper size once; set margins "None". Test on at least one common ESC/POS model before launch |
| Thermal printers on Android | Browser print via the printer maker's or a generic print-service app | Varies by printer; documented setup guide. Bluetooth printers are the least reliable path |
| A4 / laser / inkjet | Browser print or PDF | Standard |
| Label printers (TSC, Zebra, Xprinter label models) | Browser print with label size matching the roll | Driver must have the label size defined |
| Direct ESC/POS (no dialog, cash-drawer kick) | Future (WebUSB / Web Serial / Web Bluetooth) | Not in MVP |
Auto-print opens the print dialog immediately after finishing a bill; silent printing (no dialog) needs browser kiosk settings
and is documented as an optional shop setup.

## 12. WhatsApp invoice sharing
- **On phones/tablets:** Web Share API shares the **PDF file** directly to WhatsApp (user picks the chat). No link, no data leaves our server.
- **On desktop or fallback:** opens `https://wa.me/<91XXXXXXXXXX>?text=<message>` where the message contains the bill
  summary and a link `https://<shop-domain>/share/<token>` to the PDF.
- Token: random 128-bit (`Invoice.shareToken`), created on first share, revocable by Admin; the page serves only that PDF,
  sets `noindex`, and is rate-limited. No WhatsApp API, no automated or bulk messages (out of scope).

## 13. PDF
`/api/invoices/[id]/pdf` renders A4 (and receipt-size) PDFs with @react-pdf/renderer from the stored invoice (never
recalculated), with permission checks; the share route uses the token instead of a session.

## 14. Error handling
- Every Server Action returns `{ ok: true, data }` or `{ ok: false, code, message, fieldErrors? }` — users see plain-language
  messages; codes are stable for tests (`VALIDATION`, `NOT_ALLOWED`, `NOT_FOUND`, `STOCK_INSUFFICIENT`, `CONFLICT`,
  `ALREADY_CANCELLED`, `RETURN_QTY_EXCEEDED`, `SESSION_EXPIRED`, `INTERNAL`).
- Domain errors are thrown as typed `AppError` inside services and mapped once; unexpected errors are logged (JSON with
  request id, user id, action — no passwords, tokens or customer data) and shown as "Something went wrong (ref XYZ)".
- All multi-step writes are inside one transaction; on failure nothing is saved. Retries with the same `clientRequestId`
  are safe.
- Concurrency conflicts on settings/products use `updatedAt` checks → "changed by someone else, reload".
- POS cart is kept in browser storage so a refresh, crash or session expiry doesn't lose the current bill.

## 15. Security (summary — details in SECURITY_REQUIREMENTS.md)
HTTPS only · secure cookies · scrypt hashing · login rate limit · server-side permission checks on every action ·
Zod validation at every entry point · Prisma parameterised queries (raw SQL only for `FOR UPDATE`, parameterised) ·
security headers (CSP, frame-ancestors none, HSTS) · secrets only in environment variables · audit log for financial changes ·
share tokens unguessable and revocable · least-privilege database user for the app.

## 16. Hosting, data backup & recovery
**Hosting (proposed, D-025): AWS Amplify Basic ($0/month) in Asia Pacific (Mumbai)** — Next.js hosting + the included
serverless PostgreSQL, used through Prisma. Full evaluation, limits and risks: [HOSTING_AMPLIFY.md](HOSTING_AMPLIFY.md).
- We use Amplify for **hosting and the database only**. We keep **our own login** (Amplify auth has no roles and its users are
  not in database dumps) and **do not use the Amplify Data API** (all tables locked to server code).
- **Local development unchanged:** local PostgreSQL + `DATABASE_URL` + `prisma migrate dev`. `src/server/db.ts` picks the
  Amplify connector only when `AMPLIFY_DATABASE_HOST` is present.
- **Migrations:** Prisma-generated SQL copied into Amplify's `migrations/` folder and applied on deploy.
- **Basic limits:** ~200 awake backend hours/month and no AWS restore — fine for build and pilot; **upgrade the same app to
  Amplify Pro ($20/month) before daily shop use** (rule in HOSTING_AMPLIFY §7).
- **Backups:** nightly `aws amplifygen3 db dump` from the owner's PC (Task Scheduler) → encrypted, synced to the owner's
  cloud drive; keep 30 daily + 12 monthly; Pro adds 7-day point-in-time restore.
- **Monthly restore drill** into local PostgreSQL + automated reconciliation checks (stock, balances, ledger).
- **Logos** stored in the database (≤ 1 MB, `bytea`) so they are included in dumps — no S3 needed.
- **Cold start:** the database sleeps after 5 idle minutes; the POS keeps an in-browser product list for instant scanning,
  and makes no background polling requests.

## 17. Expandability (without building it now)
`businessId` on all business data + service-layer access → multi-business later · roles in one permission map → more roles later ·
ledger core → balance sheet/journals later · document/series design → estimates/orders later · print layouts isolated →
direct ESC/POS later.
