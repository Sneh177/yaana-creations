# Database Schema — Yaana Creations

_Phase 3 · 2026-12-25 · Status: draft for owner review_
Source of truth: [`prisma/schema.prisma`](../prisma/schema.prisma) (validated with Prisma 7.10.1; not migrated yet).
Database: PostgreSQL (local 18.x available; production version chosen in Phase 10).

## 1. Conventions
| Rule | Detail |
|---|---|
| IDs | UUID (`@db.Uuid`); audit/login logs use auto-increment BigInt |
| Money | `numeric(14,2)` → up to ₹999,999,999,999.99, exact |
| Quantity | `numeric(14,3)` (supports KG/L with 3 decimals) |
| Unit cost | `numeric(14,4)` (average cost precision) |
| GST rate | `numeric(5,2)` |
| Business scope | Every business-owned table has `businessId` (one business per install today) |
| Deletion | Financial records are never deleted; no cascading deletes on them. Products/parties are deactivated |
| Snapshots | Invoices copy customer name/phone/GSTIN and line name/HSN so reprints never change |
| Idempotency | `clientRequestId` UNIQUE per business on every money/stock-changing document |

## 2. Tables (25) and relationships
```
Business ─┬─ User ── Session, PasswordResetToken          LoginAttempt (standalone)
          ├─ NumberSeries
          ├─ Category ── Product ── StockMovement, StockAdjustment
          ├─ Party (CUSTOMER | SUPPLIER)
          ├─ Invoice ── InvoiceLine ── SalesReturnLine ── SalesReturn
          ├─ Purchase ── PurchaseLine ── PurchaseReturnLine ── PurchaseReturn
          ├─ Payment ── PaymentAllocation (→ Invoice | Purchase)
          ├─ ExpenseCategory ── Expense
          ├─ Account ── LedgerEntry ── Journal
          └─ AuditLog
```

| Group | Table | Purpose |
|---|---|---|
| Settings | `Business` | Shop details, GST registration, print/label/POS settings |
| | `NumberSeries` | Next number per document type per financial year |
| Auth | `User` | Admin / Staff accounts (`role`), active flag |
| | `Session` | Hashed session tokens with expiry |
| | `PasswordResetToken` | Hashed single-use reset tokens |
| | `LoginAttempt` | Rate limiting |
| Stock | `Category`, `Product` | Product master; cached `stockQty`, `avgCost`, `lastPurchaseCost` |
| | `StockMovement` | Every stock change (append-only), `sourceKey` UNIQUE |
| | `StockAdjustment` | Manual corrections with reason |
| Parties | `Party` | Customers and suppliers in one table (`kind`) |
| Sales | `Invoice`, `InvoiceLine` | Bills (HELD / FINAL / CANCELLED); lines carry tax and captured cost |
| | `SalesReturn`, `SalesReturnLine` | Credit notes, linked to original invoice lines |
| Purchases | `Purchase`, `PurchaseLine` | Supplier bills; lines carry landed unit cost |
| | `PurchaseReturn`, `PurchaseReturnLine` | Debit notes, linked to original purchase lines |
| Money | `Payment`, `PaymentAllocation` | Money in/out, allocation to bills; refunds |
| | `ExpenseCategory`, `Expense` | Expenses |
| Ledger | `Account`, `Journal`, `LedgerEntry` | Double-entry records behind the scenes |
| Audit | `AuditLog` | Who changed what, before/after |

## 3. Integrity guarantees enforced by the database
| Guarantee | Constraint |
|---|---|
| No duplicate invoice / credit note / debit note / purchase numbers | `@@unique([businessId, fyCode, seq])` on each document + `NumberSeries @@unique([businessId, type, fyCode])` |
| No duplicate bill on retry/double click | `@@unique([businessId, clientRequestId])` on Invoice, SalesReturn, Purchase, PurchaseReturn, Payment, Expense, StockAdjustment |
| No duplicate stock movement | `StockMovement.sourceKey @unique` (`SALE:<lineId>`, `SALE_CANCEL:<lineId>`, `SRET:…`, `PUR:…`, `PUR_CANCEL:…`, `PRET:…`, `ADJ:…`, `OPEN:<productId>`) |
| A document posts to the ledger once and reverses at most once | `Journal @@unique([source, sourceId, isReversal])` |
| Unique barcode / SKU per shop | `Product @@unique([businessId, barcode])`, `@@unique([businessId, sku])` (NULLs allowed) |
| Unique customer phone per kind | `Party @@unique([businessId, kind, phone])` |
| Unique usernames / emails / category names | `@unique` / `@@unique` |

Checked in service code inside the same transaction (and covered by tests): ledger journal balances (Σ debit = Σ credit);
`returnedQty ≤ qty`; status transitions (`FINAL → CANCELLED` only, conditional update); negative-stock policy.
Optional hardening in Phase 5: PostgreSQL `CHECK` constraints (e.g. `qty > 0`, `debit >= 0 AND credit >= 0`) added via SQL migration.

## 4. Key columns explained
- `InvoiceLine.unitCost / costTotal` — moving average cost captured at finalise; basis of COGS and profit forever.
- `SalesReturnLine.unitCost` — copied from the original invoice line (reverses the original cost).
- `PurchaseLine.unitCost` — landed cost per unit (ex-GST if registered; incl. GST if not) — feeds the average.
- `StockMovement.qtyAfter / avgCostAfter` — running values after each movement → product stock history screen without
  recalculation; reconciliation test re-derives them.
- `Invoice.amountPaid / amountReturned`, `Purchase.amountPaid / amountReturned` — cached for fast "unpaid" filters;
  updated in the same transaction; reconciliation test compares with allocations and returns.
- `Invoice.shareToken` — random token for the WhatsApp PDF link; NULL until first share; Admin can revoke (set NULL).

## 5. Indexes for speed
Product search by name/SKU/barcode; invoices by status+date and by party; payments by date and party; stock movements by
product+time; ledger entries by account and by party; audit by date and entity. POS barcode lookups are served from the
in-browser product list. A trigram index (`pg_trgm`) is considered only if search is too slow and the extension is available on Amplify.

## 6. Seed data on first run (labelled system data, not demo data)
Business row, Admin user (from first-run form), current-FY number series, system ledger accounts (CASH, AR, AP, INVENTORY,
SALES, SALES_RETURN, COGS, STOCK_ADJ, GST_OUT_CGST/SGST/IGST, GST_IN_CGST/SGST/IGST, ROUND_OFF, OPENING_EQUITY),
default expense categories (Rent, Salary, Electricity, Transport, Other) with matching EXP_ accounts, default units list
(in code), "Walk-in" handled as `partyId = NULL`.
Any demo/sample data for testing is created only by a separate, clearly named script and never in production.

## 7. Migrations & environments
- **Local (unchanged):** PostgreSQL 18, `DATABASE_URL` in `.env`, `prisma migrate dev`. Prisma 7 reads the URL from
  `prisma.config.ts` / environment, never from the committed schema.
- **Production on AWS Amplify (D-025):** Amplify applies only SQL files in its `migrations/` folder on deploy, each in its own
  transaction. We copy each Prisma-generated `migration.sql` there (small script); never `prisma migrate dev`/`db push` against Amplify.
- **First migration also locks the Amplify Data API out:** `ENABLE ROW LEVEL SECURITY` on every table with no policies, and
  `REVOKE ALL … FROM anon, authenticated` (if those roles exist). Server code connects as the owner role and is unaffected.
- **Portable SQL only:** Amplify's PostgreSQL version is not documented — no extensions (e.g. `pg_trgm`) until the Phase 5
  smoke test confirms the version.
- Separate databases for development, test (integration tests, reset per run) and production.
- Storage: Basic allows 1 GB per branch; our estimate is well under 1 GB for several years of one shop (logos ≤ 1 MB).
