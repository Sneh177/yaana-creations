# Development Roadmap

| Phase | Name | Status |
|---|---|---|
| 0 | Environment setup | Done (approved, committed) |
| 1 / 1.1 | Reverse engineering & research (incl. REA) | Done (approved, committed) |
| 2 | Product requirements (simplified 20-feature MVP) | Done (approved, committed) |
| 3 | Technical architecture & database design | Done (approved, committed) |
| 4 | UI/UX design (design direction discussed with owner first) | Done (approved: B + Seal, committed) |
| 5 | Foundation: Next.js, DB, auth, layout, settings, users | — |
| 6 | Products, barcodes & labels, stock, customers, suppliers | — |
| 7 | POS billing, GST/non-GST invoices, printing, PDF, WhatsApp, returns | — |
| 8 | Purchases, payments & outstanding, expenses, profit & loss, reports, dashboard | — |
| 9 | QA: money/stock/profit tests, security, responsive, real printer & scanner tests | — |
| 10 | Deployment, backups, go-live | — |

## Next: Phase 3 — Technical Architecture (plan)
1. `TECHNICAL_ARCHITECTURE.md` — folder structure and layers (UI / server actions / services / database), auth,
   email for password reset (D-013), hosting options and monthly cost, backups.
2. `DATABASE_SCHEMA.md` + draft `prisma/schema.prisma` — shop settings, users, products, categories, stock movements,
   customers, suppliers, invoices/purchases/returns + lines, payments + allocations, accounts, ledger entries,
   number series, audit log. Money as `Decimal`; `businessId` kept on records for future growth (D-002 revised).
3. `API_SPECIFICATION.md` — server actions per requirement ID, idempotency, error format.
4. `SECURITY_REQUIREMENTS.md`, `TESTING_STRATEGY.md` — tax, stock, balance and profit test tables (AC-01…AC-19).
5. Library choices with reasons (only what the 20 features need): e.g. barcode generation/scanning, PDF, Excel import/export.

## Future features (not in MVP — revisit after launch)
| Area | Feature |
|---|---|
| Business model | Multiple businesses per login, SaaS sign-up, subscriptions/licensing |
| Access | More roles (accountant, inventory manager), custom permissions, mobile OTP / Google login |
| Sales | Estimates/quotations, sales orders, delivery challans, party-wise price lists, loyalty points |
| Purchases | Purchase orders |
| Inventory | Multiple warehouses/branches, batch & expiry, serial numbers, variants (size/colour), forecasting, bulk price edit |
| Accounting | Journal entries, chart of accounts, balance sheet, bank reconciliation, period lock |
| GST | GSTR-1/GSTR-3B filing files, e-invoice (IRN), e-way bill, composition "Bill of Supply", cess, TCS/TDS |
| Printing | Direct ESC/POS printing (no print dialog), custom invoice fields/templates |
| Communication | Automated/bulk WhatsApp or SMS, payment reminders |
| Platform | Offline mode, Hindi/Gujarati translations, restaurant KOT/tables |
