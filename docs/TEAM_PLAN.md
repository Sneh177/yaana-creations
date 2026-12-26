# Team Plan — Phases 6.1 to 7 (from 2026-12-25)

_All five teammates finished on 2026-12-25. The rules, contracts and accounting model below still describe the code._

The owner moved development to the former QA ("Swarm") session, now **team lead** (D-033). Teammates are background agents working in
parallel **in the main folder**, one writer per file. This replaces the worktree split in PHASE6_PLAN §3. Full QA comes after all features (Phase 8).

## Rules for every teammate
1. Edit only files you own (table below). Need a change elsewhere (schema, `src/lib`, `src/components/ui`, permissions, nav, package.json,
   docs)? Ask the lead with SendMessage to `main` and carry on with something else. Never run migrations, `git` writes, installs or a dev server.
2. Requirements: `docs/PRODUCT_REQUIREMENTS.md`, `docs/PRICING_ANALYTICS_PLAN.md` (rules + tests T1–T37), `docs/TECHNICAL_ARCHITECTURE.md` §5–9,
   `docs/UI_UX_GUIDELINES.md`; design reference `design/prototypes/option-b.html`. Build the MVP only. The shop sells clothing (men, women, kids): no variants.
3. Next 16: read `node_modules/next/dist/docs` before using an API you are unsure of. `params`, `searchParams`, `cookies()`, `headers()` are async.
4. Layers: page (server component, `requirePermission`) → service in `src/server/services/<module>.ts` (takes `db`, always filters by
   `businessId`, no Next imports, testable) ← action in `src/server/actions/<module>.ts` (`'use server'`, only async functions, each one `runAction(...)`).
5. Money is whole **paise**, quantity whole **thousandths**, cost ₹×10,000, GST/percent hundredths (`src/lib/money.ts`). Never floats. Amounts typed by
   people travel as strings and are parsed with `zMoney`/`zQty`. Recompute everything on the server; never trust client totals.
6. A document = one `inTx`: idempotency (`idempotent` + `clientRequestId`), `lockProducts` first, `nextDocNumber`, header + lines, `moveStock` per line,
   `postJournal` incl. `stockDiffPostings`, `postPayment`, `audit`. No nested transactions or savepoints (the history triggers refuse them).
7. Cost, stock value, profit and margin go to users with `cost.view` only: leave the fields out on the server, not in the screen (T27).
8. UI: `@/components/ui` (Button, Field, Input, Select, Textarea, Badge, Alert, Panel, Table/Th/Td, Pager, Stat, Tabs, EmptyState, PageHeader),
   `@/components/ui/overlays` (Dialog, ConfirmDialog, Drawer, useToast), `@/components/pickers` (ProductPicker, PartyPicker). Tokens only, Lucide
   icons, no emoji. Plain shopkeeper words. Works at 390 px and 1440 px. Filters live in the address (searchParams); lists are paged on the server.
9. Tests: integration tests for each service (rules, permissions data, business isolation, double submit, failure saves nothing, and
   `reconcile()` = [] at the end), few browser tests. Run only your own files, on your own database:
   `TEST_DATABASE_URL=<yours> npx vitest run tests/integration/<yours>`. Typecheck with `npx tsc --noEmit` when you have something complete
   (others' unfinished files may show errors: ignore those). A test run locks its database
   (`tests/global-setup.ts`): a second run on the same one waits a minute, then stops with a message. The computer is shared: no full suites, no builds, no loops.
10. A dev server runs at http://localhost:3000 (sample users `admin` / `staff`; passwords `SEED_*_PASSWORD` in `.env`; never print them).
    Playwright: copy the style of `tests/e2e/foundation.spec.ts`. The dev database is shared: create your own rows with a unique name.
11. Finish with a short report: files, tests run and results, anything not done, requests for the lead.

## Ownership
| Teammate | Owns |
|---|---|
| **products** | `src/app/(app)/products/**`, `stock/**`; `src/server/{services,actions}/products.ts`, `stock-admin.ts` · printing: `src/app/print/**`, `src/app/api/**/pdf/**`, `src/app/share/**`, `src/components/print/**`, `src/components/upi-qr.tsx`, `src/components/share-invoice.tsx`, `src/server/{services,actions}/print.ts`, `share.ts` · tests `products*`, `stock*`, `print*`, `share*` |
| **people** | `src/app/(app)/settings/**`, `users/**`, `audit/**`, `customers/**`, `suppliers/**`; `src/server/{services,actions}/settings.ts`, `users.ts`, `parties.ts`, `audit-view.ts` · tests with those names |
| **billing** | `src/app/(app)/pos/**`, `invoices/**`; `src/server/{services,actions}/billing.ts`, `returns.ts` · tests `billing*`, `returns*`, `pos*` |
| **purchasing** | `src/app/(app)/purchases/**`, `payments/**`, `expenses/**`; `src/server/{services,actions}/purchases.ts`, `payments.ts`, `expenses.ts` · tests with those names |
| **reports** | `src/app/(app)/reports/**`, `dashboard/**`; `src/server/{services,actions}/reports.ts`, `dashboard.ts`, `src/app/api/exports/**` · tests `reports*`, `dashboard*` |
| **lead** | everything else |

## Contracts between modules (fixed names, so nobody waits)
| What | Where | Shape |
|---|---|---|
| Add/edit a party | `actions/parties.ts` (people) | `saveParty({ id?, kind, name, phone, gstin, stateCode, address, openingBalance })` all strings → `Result<{ id: string }>` |
| Finish a bill | `services/billing.ts` (billing) | `finaliseInvoice(db, actor, input)` → `{ id, number, grandTotal, change, stockWarnings }`; `cancelInvoice(db, actor, input)` |
| Sales return | `services/returns.ts` (billing) | `createSalesReturn(db, actor, input)` → `{ id, number, total }` |
| Purchase, purchase return | `services/purchases.ts` (purchasing) | `createPurchase`, `cancelPurchase`, `createPurchaseReturn` `(db, actor, input)` → `{ id, number }` |
| Money in/out, expense | `services/payments.ts`, `expenses.ts` (purchasing) | `receivePayment`, `makePayment`, `createExpense` `(db, actor, input)` → `{ id }` |
| Print pages (open in a new tab; `?auto=1` prints at once) | products | `/print/invoice/[id]?format=THERMAL_58\|THERMAL_80\|A4`, `/print/credit-note/[id]`, `/print/debit-note/[id]`, `/print/receipt/[paymentId]` |
| PDF | products | `GET /api/invoices/[id]/pdf` |
| UPI QR | `components/upi-qr.tsx` (products) | `<UpiQr upiId name amount={paise} note={billNumber} />`: exact amount, the cashier confirms by hand that money arrived |
| WhatsApp | `components/share-invoice.tsx` (products) | `<ShareInvoice invoiceId phone? />`: opens wa.me with a text and a secret link |
| Labels for products | products | `/products?labels=<id>:<count>,<id>:<count>` opens the label dialog |

## Accounting model (same for everyone)
- Bill: Dr AR total · Cr SALES taxable, GST_OUT_*, ROUND_OFF (credit when positive) · Dr COGS / Cr INVENTORY cost. `source INVOICE`, dated on the bill.
- Money always goes through `postPayment` (Dr cash/bank, Cr AR), also at checkout and for walk-ins (`partyId` null).
- **Due on a bill = grandTotal − amountReturned − amountPaid.** Never negative.
- Sales return: Dr SALES_RETURN, GST_OUT_*, ROUND_OFF · Cr AR; Dr INVENTORY / Cr COGS. `amountReturned` rises by the credit; anything then overpaid is
  refunded now (`postPayment` OUT with `refundOf`, dated today). A walk-in must be refunded in full; a customer may keep it as credit — then
  move it off the bill the same way: `amountPaid` must drop so that due is 0, and the credit stays on the party's balance.
- Cancel a bill: refused when it has a return. `reverseJournal` on the **original date** with stock differences in `extra`; stock back at the
  line's own cost; money paid is refunded **today** (or kept as the customer's credit).
- Purchase: Dr INVENTORY (line cost totals), GST_IN_* (only when claimable) , ROUND_OFF · Cr AP. Registered shop: cost = taxable; not registered,
  or "cannot be claimed back" ticked: cost = taxable + GST and nothing on GST_IN.
- Expense: Dr EXPENSES (and GST_IN_* when registered and typed) · Cr cash/bank. Stock adjustment: STOCK_ADJ / INVENTORY. Opening stock and balances: OPENING_EQUITY.
- Profit: net sales = SALES + SALES_RETURN accounts; COGS; stock loss = STOCK_ADJ; expenses = EXPENSES; round-off = ROUND_OFF.

---
# Phase 8 — Final QA, security and performance (from 2026-12-25)
All rules above still hold (paise, one transaction per document, no scope growth, no git writes, no installs, no migrations, no builds, no edits to
`.env`). Differences: each tester **tests every line of the brief, fixes confirmed bugs in the files they own, and proves each fix with a test that
failed before it**. A bug in someone else's file goes to its owner by SendMessage (schema, migrations, `src/lib`, `package.json`, docs: to `main`).

| Tester | Owns (may edit) | Test database |
|---|---|---|
| **finance** | `src/server/services/{billing,returns,purchases,payments,expenses,reports,dashboard,stock,stock-admin,products,ledger,money-in-out,catalog,core}.ts`, their actions, `src/app/(app)/{reports,dashboard}/**`, tests `billing* returns* purchases* payments* expenses* reports* products* (integration) stock* core* finance*` | `yaana_billing_test` |
| **security** | `src/server/auth/**`, `src/server/{action,http,errors}.ts`, `src/proxy.ts`, `src/app/(auth)/**`, `src/app/api/**`, `src/app/share/**`, `src/server/services/{share,users,settings,parties,audit-view}.ts` and their actions, tests `auth* setup* users* settings* parties* share* security*` | `yaana_people_test` |
| **experience** | `src/app/(app)/**` except reports and dashboard, `src/components/**` except `components/print/invoice-pdf.tsx`, `src/app/globals.css`, `tests/e2e/**` | `yaana_products_test` |
| **speed** | `scripts/perf/**`, `docs/PERFORMANCE_REPORT.md`; query changes in services are agreed with the owner first | `yaana_reports_test`, big data in `yaana_perf` |
| **lead** | everything else (schema, migrations, PDF, seed, production start, docs, builds) | `yaana_test` |

The computer is shared and short of memory: one Playwright run at a time per tester with `--workers=1` and its own `--output` folder in the scratchpad;
only your own test files; close what you start. Never print or send secrets. Test only this app, on this computer.
Final report: a table with PASS / FAIL / NOT VERIFIED per item checked, bugs found (severity, cause, fix, test), and what needs hardware, an accountant
or a real payment.
