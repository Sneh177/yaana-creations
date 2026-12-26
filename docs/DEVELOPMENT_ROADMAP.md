# Development Roadmap

| Phase | Name | Status |
|---|---|---|
| 0 | Environment setup | Done (approved, committed) |
| 1 / 1.1 | Reverse engineering & research (incl. REA) | Done (approved, committed) |
| 2 | Product requirements (simplified 20-feature MVP) | Done (approved, committed) |
| 3 | Technical architecture & database design | Done (approved, committed) |
| 4 | UI/UX design (design direction discussed with owner first) | Done (approved: B + Seal, committed) |
| 5 | Foundation: Next.js, DB, auth, permissions, layout, tests, backup drill | Done — approved as a **local** foundation (independently verified); owner manages commits |
| 6 | Core features (starts with 6.0 Foundation hardening) | Plan approved (rev. 3); 6.0 starts after the owner's Phase 5 commit |
| 7 | Accounting, GST and reports | — |
| 8 | QA, security and performance | — |
| 9 | AWS deployment and final testing | — |

Simplified 2026-12-25 (D-029): the separate "Advanced features" phase is gone. POS, printing, PDF and WhatsApp sharing are
core MVP features and are built in Phase 6; optional extras are in the Future backlog below.

## Phase 6 — Core features (details and team split: `PHASE6_PLAN.md`) — built 2026-12-25 (D-033)
- **6.0 Foundation hardening** — fixes from the Phase 5 review and the secure first-Admin setup, before any business data exists.
- **6.1 Settings & users** — shop details, GST registration, invoice prefixes, printing, staff price-edit switch; add/reset/deactivate
  Billing Staff. Admin only, audit-logged.
- **6.2 Products, barcodes & stock** — list, search, add/edit, category, SKU/barcode (in-store EAN-13), prices, optional MRP (new
  migration), margin preview and "no cost" marker (Admin only), GST rate, opening stock, low-stock level; CSV import/export; label
  printing with "print new labels" reminder (D-028). Stock list, low stock, movement history, adjustments (Admin) — all through the
  append-only ledger, which the database itself protects from edits and deletes (6.0).
- **6.3 Customers & suppliers** — details, GSTIN check, opening balance, balances.
- **6.4 POS billing & invoices** — scan/search, GST and non-GST bills, discounts, round-off, hold/resume, cash/UPI/card/credit/split,
  58/80 mm and A4 printing, PDF, WhatsApp share, cancel (Admin), sales returns; cost stored on each line (D-017, D-028).
- **6.5 Purchases, payments & expenses** — purchase bills (stock in, average cost), purchase returns, payments in/out with
  allocation, outstanding balances, expenses.

## Phase 7 — Accounting, GST and reports — built 2026-12-25 (D-033)
GST split and discount rules checked against PRICING_ANALYTICS_PLAN §2; ledger reconciliation; profit & loss (gross and net
separately); sales, purchase, stock, outstanding, expense, GST summary and HSN reports with CSV/PDF; margin % and missing-cost
warnings; monthly Best sellers; dashboard figures; accountant review checklist (D-018).

## Phase 8 — QA, security and performance (done 2026-12-25, waiting for owner review)
Full money/stock/profit test tables (AC-01…AC-19, T1…T37), concurrency, security review, accessibility and responsive checks,
real printer and scanner tests, performance (POS ≤ 20 s for a 3-item bill), remaining low-priority backlog items.

## Phase 9 — AWS deployment and final testing
Free AWS account set up by the owner; Amplify Basic deploy; live smoke test (transactions, locking, RLS, token refresh, cold start);
`db dump` and restore drill with real values; usage alerts; go-live checklist. Paid services (Amplify Pro) only with owner approval.

## Future backlog (not in MVP — revisit after launch)
| Area | Feature |
|---|---|
| Business model | Multiple businesses per login, SaaS sign-up, subscriptions/licensing |
| Access | More roles (accountant, inventory manager), custom permissions, mobile OTP / Google login |
| Sales | Estimates/quotations, sales orders, delivery challans, party-wise price lists, loyalty points |
| Purchases | Purchase orders |
| Inventory | Multiple warehouses/branches, batch & expiry, serial numbers, variants (size/colour), forecasting, bulk price edit |
| Accounting | Journal entries, chart of accounts, balance sheet, bank reconciliation, period lock |
| GST | GSTR-1/GSTR-3B filing files, e-invoice (IRN), e-way bill, composition "Bill of Supply", cess, TCS/TDS |
| Printing | Direct ESC/POS printing (no print dialog), custom invoice fields/templates, A5 layout |
| Communication | Automated/bulk WhatsApp or SMS, payment reminders |
| Platform | Offline mode, Hindi/Gujarati translations, restaurant KOT/tables |
| Reports | Best sellers on the dashboard, month-to-month comparison, price suggestions, markup % |
| Hardening | Low-priority Phase 5 review findings not scheduled in Phase 6.0 / 8 (see PHASE6_PLAN.md §2) |
