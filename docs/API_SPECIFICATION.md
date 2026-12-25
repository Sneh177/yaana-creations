# API Specification — Yaana Creations

_Phase 3 · 2026-12-25 · Status: draft for owner review_
The app uses **Server Actions** for all screen interactions and a few **Route Handlers** for files and public links.
There is no public REST API in the MVP.

## 1. Common contract
- Every action: `requireUser()` → permission check → Zod validation → service call → result.
- Result: `{ ok: true, data }` | `{ ok: false, code, message, fieldErrors? }`.
- Error codes: `VALIDATION`, `NOT_AUTHENTICATED`, `NOT_ALLOWED`, `NOT_FOUND`, `CONFLICT`, `STOCK_INSUFFICIENT`,
  `ALREADY_CANCELLED`, `RETURN_QTY_EXCEEDED`, `DUPLICATE_BILL_WARNING`, `RATE_LIMITED`, `INTERNAL`.
- Money/qty travel as **strings** (e.g. `"99.99"`) and are parsed to Decimal on the server — never JS numbers.
- Writes that change money or stock require `clientRequestId` (UUID). Replays return the original result.
- Lists: server-side pagination (`page`, `pageSize ≤ 100`), sort and filters.

## 2. Server Actions (by module)
Roles: A = Admin, S = Billing Staff.

| Action | Roles | Requirement |
|---|---|---|
| **Auth** `login`, `logout`, `requestPasswordReset`, `resetPassword`, `changePassword` | public / A,S | USR-03, USR-05 |
| **Setup** `firstRunSetup` (only when no business exists) | public (once) | USR-01, SET-01 |
| **Settings** `getSettings` (A,S read subset), `updateSettings` | A | SET-01…06 |
| **Users** `listUsers`, `createStaff`, `setUserActive`, `resetUserPassword` | A | USR-02 |
| **Products** `searchProducts`, `getProduct`, `findByCode(barcode|sku)` | A,S | PRD-03, BAR-01/02 |
| `createProduct`, `updateProduct`, `setProductActive`, `generateBarcode` | A | PRD-01/02, BAR-03 |
| `importProductsCsv` (validate → preview → commit), `exportProductsCsv` | A | PRD-06 |
| **Categories** `listCategories`, `upsertCategory` | A (list: A,S) | PRD-04 |
| **Labels** `buildLabelSheet(productIds, qty, layout)` → print view | A,S | BAR-04/05 |
| **Stock** `getStockHistory`, `listLowStock` | A,S | STK-04/05 |
| `createStockAdjustment` | A | STK-03 |
| **POS / invoices** `holdInvoice`, `listHeldInvoices`, `discardHeldInvoice` | A,S | BIL-08 |
| `finaliseInvoice` | A,S (price edit per setting) | BIL-01…09 |
| `cancelInvoice(id, reason)` | A | BIL-10 |
| `listInvoices`, `getInvoice` | A (all), S (own + search by number for returns/reprint) | BIL-11 |
| `createShareLink(id)`, `revokeShareLink(id)` | A,S / A | PRT-05 |
| **Returns** `createSalesReturn` | A,S (reason required) | RET-01/02/04 |
| `createPurchaseReturn` | A | RET-03 |
| **Purchases** `createPurchase`, `cancelPurchase`, `listPurchases`, `getPurchase`, `checkSupplierBillNo` | A | PUR-01…06 |
| **Parties** `searchParties(kind)`, `getParty`, `getPartyStatement` | A,S (customers) / A (suppliers) | PTY-01…04 |
| `createParty`, `updateParty` | A,S customers (S: create + contact edit) / A suppliers | PTY-01/02 |
| **Payments** `receivePayment` | A,S | PAY-01 |
| `makePayment`, `cancelPayment` | A | PAY-02 |
| `listOutstanding(kind)` | A (S: customers view only) | PAY-03 |
| **Expenses** `createExpense`, `cancelExpense`, `listExpenses`, `upsertExpenseCategory` | A | EXP-01…03 |
| **Dashboard** `getDashboard(range)` | A (full), S (own sales today + low stock) | DSH-01…06 |
| **Reports** `getReport(type, range, filters)` | A (S: own sales report) | RPT-01…08, PNL-01…12 |
| **Audit** `listAuditLog(filters)` | A | USR-04 |

### Example: `finaliseInvoice`
Input
```json
{
  "clientRequestId": "5f6c…",
  "heldInvoiceId": null,
  "date": "2026-12-25",
  "partyId": null,
  "customer": { "name": null, "phone": null },
  "isGst": true,
  "lines": [ { "productId": "…", "qty": "3", "unitPrice": "99.99", "discount": { "type": "AMOUNT", "value": "0" } } ],
  "billDiscount": { "type": "PERCENT", "value": "0" },
  "payments": [ { "mode": "CASH", "amount": "354.00" } ],
  "notes": null
}
```
Output `{ ok: true, data: { invoiceId, number: "INV/26-27/0001", grandTotal: "354.00", change: "0.00", stockWarnings: [] } }`.
Server rules: recompute all amounts; `Σ payments ≤ grandTotal` (cash change computed for cash only); credit remainder
requires a party; price edits checked against role/settings.

## 3. Route Handlers
| Route | Method | Auth | Purpose |
|---|---|---|---|
| `/api/invoices/[id]/pdf?format=a4|receipt` | GET | session (A,S per invoice access) | Invoice PDF |
| `/api/credit-notes/[id]/pdf`, `/api/debit-notes/[id]/pdf`, `/api/receipts/[paymentId]/pdf` | GET | session | Other PDFs |
| `/api/exports/[report].csv` | GET | session + report permission | CSV export (UTF-8 BOM) |
| `/share/[token]` | GET | share token | Public invoice PDF for WhatsApp; `noindex`, rate-limited; 404 if revoked; cancelled invoices show "CANCELLED" |
| `/api/health` | GET | none | Liveness + DB check (for hosting) |

## 4. Not provided
No public/third-party API, no webhooks, no WhatsApp/SMS sending API, no subscription endpoints (out of scope).
