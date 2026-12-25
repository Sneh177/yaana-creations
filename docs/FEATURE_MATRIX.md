# Feature Matrix — Ezo Books (public evidence) vs Yaana Creations

Labels: **V** Verified (public evidence) · **I** Inferred (code identifier / screenshot / reasonable deduction) ·
**NV** Not Verified (needs dashboard access) · **P** Proposed for Yaana (our own addition).
Priority: **MVP** · **v1.1** (soon after MVP) · **Later**.

Sources: S1 = https://store.ezobooks.in/ (home) · S2 = https://store.ezobooks.in/products.json ·
S3 = product images EZO_APP_-_3.png / Bada_Billing_Machine_-_3.png (cdn.shopify.com) ·
S4 = public web-app bundle https://app.ezoapps.com/main.ed3a8636630d6e64.js · S5 = https://app.ezoapps.com/sign-in-with-gmail ·
R = customer reviews on product pages (weak signal). S6–S10 = Phase 1.1 browser/REA sources (see `RESEARCH_SOURCES.md`).
Full detail: `REVERSE_ENGINEERING_REPORT.md`, `REA_INVESTIGATION_REPORT.md`.
Phase 1.1 (REA) added no new functional modules; it added the platform rows marked **(1.1)** below.

## Dashboard
| Feature | Ezo | Source | Yaana priority |
|---|---|---|---|
| Today's sales & money-in overview | V | S3 | MVP |
| Recent transactions with payment mode | V | S3 | MVP |
| Dashboard screen exists | I | S4 DashboardPage | MVP |
| Receivables / payables totals | NV | — | MVP (P) |
| Low-stock list | V (claim) | S1 | MVP |
| Sales/purchase charts, date filters | NV | — | v1.1 (P) |

## Billing & Sales
| Feature | Ezo | Source | Yaana priority |
|---|---|---|---|
| GST invoices | V (claim) | S1 | MVP |
| Non-GST bills | I | S1 "Professional Bills & GST Invoices" | MVP |
| Custom fields on bill (PO no., batch, e-way no.) | V (claim) | S1 | v1.1 |
| UPI / bank details / T&C on bill | V (claim) | S1 | MVP |
| Templates (A4, A5, 3-inch thermal) | V (claim) | S1 | MVP: A4 + thermal; A5 v1.1 |
| WhatsApp sharing | V (claim) | S1 | MVP (share link / wa.me) |
| Sale returns | I | S4 SaleReturnPage | MVP (as credit note) |
| Estimates / quotations | I | S4 EstimatePage | v1.1 |
| Sales orders | NV | — | Later (P) |
| Item & invoice discounts, round-off | I | S4 roundOff, R | MVP |
| Partial payments, due date | I | S4 dueDate, MoneyIn | MVP |
| Party-wise item price | I | S4 PartyItemPriceMap | v1.1 |
| Draft invoices | NV | — | MVP (P) |
| Invoice numbering per series & FY | NV | — | MVP (P) |
| Bulk delete | I | S4 sale-bulk-delete | Later (we prefer cancel, not delete) |
| Speech-to-text item entry | I | S4 speech-to-text | Later |

## POS / Restaurant
| Feature | Ezo | Source | Yaana priority |
|---|---|---|---|
| Fast item-grid billing with images | V | S3 | v1.1 (POS screen) |
| Barcode billing mode | I | R, S4 barcode | v1.1 |
| KOT / table orders | I | S4 KotPage, OrderPage | Later |
| Ingredients / recipe stock | I | S4 IngredientPage | Later |
| Thermal printer support | V | S1, S2 | MVP via browser print (58/80 mm CSS); direct ESC/POS Later |

## Items & Inventory
| Feature | Ezo | Source | Yaana priority |
|---|---|---|---|
| Item create/edit, categories, units | I | S4 ItemDao, ItemCategoryDao, ItemUnitDao | MVP |
| HSN, tax rate, MRP, cess | I | S4 keywords | MVP (cess v1.1) |
| Current / low / fast-moving stock | V (claim) | S1 | MVP (fast-moving v1.1) |
| Bulk edit prices | V (claim) | S1, S4 ItemBulkEditPage | v1.1 |
| Barcode label printing | V (claim) | S1, S4 BarcodePrintPage | v1.1 |
| Stock adjustment | I | S4 ItemStockAdjustDao | MVP |
| Item transaction history | I | S4 ItemTransactionPage | MVP (stock movement ledger) |
| Batch / expiry | I (weak) | S4 expiry | Later |
| Import/export items (Excel) | NV | — | v1.1 (P) |
| Damaged stock | NV | — | v1.1 (P, as adjustment reason) |

## Parties (Customers & Suppliers)
| Feature | Ezo | Source | Yaana priority |
|---|---|---|---|
| Customer management | V (claim) | S3 | MVP |
| Supplier management | I | R, S4 PartyDao | MVP |
| Party categories | I | S4 PartyCategoryDao | v1.1 |
| Party ledger / transactions | I | S4 PartyTransactionPage | MVP |
| Udhari (credit) tracking | V (claim) | S3 | MVP (receivables) |
| GSTIN, addresses, opening balance | NV | — | MVP (P) |
| Loyalty program | V (claim) | S3 | Later |

## Purchases
| Feature | Ezo | Source | Yaana priority |
|---|---|---|---|
| Purchase bills | I | S4 PurchasePage | MVP |
| Purchase returns | I | S4 PurchaseReturnPage | v1.1 (as debit note) |
| Purchase orders | NV | — | Later (P) |

## Accounting & Payments
| Feature | Ezo | Source | Yaana priority |
|---|---|---|---|
| Money-in / money-out (payments) | I | S4 MoneyInPage/OutPage | MVP |
| Payment modes cash / UPI-bank / cheque | V | S3 | MVP |
| Expenses | I | S4 ExpensePage | MVP |
| Cash & bank accounts | NV | — | MVP (P) |
| Double-entry journal underneath | NV | — | MVP (P, internal) |
| Manual journal entries | NV | — | v1.1 (P) |
| Profit & loss | NV | — | v1.1 (P) |
| Balance sheet, bank reconciliation | NV | — | Later (P) |
| Day close / period lock ("cut-off day") | I | S4 CutOffDayDao | v1.1 (P: lock filed periods) |

## GST
| Feature | Ezo | Source | Yaana priority |
|---|---|---|---|
| CGST/SGST/IGST split | I | S4 keywords | MVP |
| Inclusive / exclusive pricing | NV | — | MVP (P) |
| HSN summary | I | S4 HSN | MVP |
| GSTR-1 supporting report | I (weak) | S4 GSTR1 | v1.1 (CA-validated) |
| GSTR-3B summary | NV | — | v1.1 (P) |
| TCS / TDS | I (weak) | S4 | Later |
| GSTIN format validation | NV | — | MVP (P: format + checksum) |
| E-invoice (IRN) / e-way bill generation | NV (only a field) | S1 | Later (needs GSP/API) |

## Reports
| Feature | Ezo | Source | Yaana priority |
|---|---|---|---|
| Reports screen | I | S4 ReportsPage | MVP |
| Sales, purchase, stock, party outstanding, day book | NV | R mentions sales reports | MVP |
| PDF & Excel export | NV | — | MVP: CSV/Excel; PDF v1.1 |

## Settings, Users, Platform
| Feature | Ezo | Source | Yaana priority |
|---|---|---|---|
| Business profile, logo on bill | I / V (R) | S4 ProfilePage, R | MVP |
| Multiple business profiles per account | V (sold as add-on) | S2 | MVP-ready schema (multi-tenant), UI v1.1 |
| Staff accounts | V (sold as add-on) | S2, S4 StaffPage | MVP (owner + staff roles) |
| Fine-grained roles & permissions | NV | — | v1.1 (P) |
| Audit log | NV | — | MVP (P) |
| Mobile OTP login | V | S5, S10 | v1.1 (needs SMS provider); MVP email+password |
| Google sign-in **(1.1)** | V | S5, S7 | v1.1 (Auth.js Google provider) |
| Terms acceptance at sign-up **(1.1)** | V | S5 | MVP (P: record accepted version + time) |
| Route guard for logged-out users **(1.1)** | V | S6 | MVP (Next.js middleware) |
| Subscription / licence check **(1.1)** | V (log) / I | S7 | Later (only if Yaana is sold as SaaS) |
| Error monitoring (Sentry) **(1.1)** | V | S7 | MVP-ready (P: Sentry or similar, no PII) |
| Code-split feature modules **(1.1)** | V | S7 | MVP (App Router does this by default) |
| Installable PWA (manifest, icons) **(1.1)** | V | S6 | MVP (manifest only, no offline) |
| Multiple devices | V (claim) | S3 | MVP (it's a web app) |
| Offline mode (local IndexedDB `ezo_dbx_1`) | V (local DB exists) / I (sync) | S4, S6 | Later (P: decide in Phase 3) |
| Regional-language printing / UI | V (claim) | S3 | MVP: i18n scaffolding (EN); HI/GU v1.1 |
| Bulk WhatsApp marketing, festival greetings | V/I | S3, S4 | Later |
| Google My Business, AI marketing app | I/V | S4, S2 | Out of scope |

## Recommended MVP (summary)
1. Auth (email+password), business profile & settings, owner + staff roles, audit log — multi-tenant schema from day 1.
2. Items: categories, units, HSN/SAC, GST rate, purchase/sale price, MRP, opening stock, min stock.
3. Parties: customers & suppliers, GSTIN, addresses, opening balance, ledger.
4. Sales invoice (GST & non-GST): numbering per series/FY, discounts, inclusive/exclusive tax, CGST/SGST/IGST, round-off,
   drafts, cancel, credit note (sale return), payments (full/partial), A4 + thermal print, PDF, WhatsApp share.
5. Purchase bill + supplier payments; automatic stock in/out; stock adjustments; stock movement history.
6. Payments in/out, expenses, cash & bank accounts on a double-entry core.
7. Dashboard: today/period sales, purchases, receivables, payables, low stock, recent transactions.
8. Reports: sales, purchases, stock summary, party outstanding, day book, HSN summary; CSV/Excel export.
9. Platform (from Phase 1.1): route-guard middleware, terms acceptance record, installable PWA manifest,
   error monitoring hook, per-module code splitting.
