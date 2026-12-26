# Testing Strategy — Yaana Creations

_Phase 3 · 2026-12-25 · Status: draft for owner review_
A feature is "done" only when its tests pass (CLAUDE.md rule). Acceptance criteria IDs (AC-xx) come from PRODUCT_REQUIREMENTS §4.

## 1. Test layers
| Layer | Tool | What | Database |
|---|---|---|---|
| Unit | Vitest | `lib/` pure functions: money rounding, GST split, inclusive/exclusive, bill-discount allocation, round-off, amount in words, GSTIN checksum, EAN-13 check digit, moving average rules, profit formulas, FY codes | none |
| Integration | Vitest + real PostgreSQL (separate test DB, reset per run) | Services end-to-end: finalise/cancel/return/purchase/payment flows, numbering, idempotency, concurrency, permissions, ledger balance, reconciliation | test DB (local PostgreSQL 18 or Docker) |
| End-to-end | Playwright | Key user flows in a real browser (desktop + 360 px mobile viewport) | seeded test DB |
| Manual | Checklist | Real thermal printer (58/80 mm), label printer/sticker sheets, USB scanner, phone camera, WhatsApp share on Android/iOS | staging |

## 2. Must-have automated tests (MVP gate)
**Money & GST (unit)** — table-driven cases incl. AC-01…AC-04: exclusive/inclusive, intra/inter-state, 0/5/12/18/28%,
item + bill discounts with rounding residual, round-off ±, quantities with 3 decimals, non-GST bills.

**Costing & profit (unit + integration)**
- AC-11: buy 10@50, 10@70 → avg 60; sell 5@100 → GP 200; later buy @80 doesn't change it.
- AC-12a: return 2 → revenue −200, COGS −120, stock +2 @60.
- AC-12b: cancel sale → stock back at 60, P&L excludes it; second cancel → `ALREADY_CANCELLED`.
- Purchase return at original cost restores the previous average (10@80 returned → avg back to 60).
- Non-registered shop: purchase GST added to cost.
- Negative stock then purchase → average resets to purchase cost.
- P&L from documents == P&L from ledger accounts (two independent calculations agree).

**Integrity (integration)**
- AC-05: 20 parallel finalise calls on one series → 20 distinct consecutive numbers, no gaps.
- AC-06 / AC-12c: same `clientRequestId` replayed 5× → one invoice, one set of movements, one journal.
- AC-07: forced failure mid-transaction (e.g. ledger imbalance injected) → nothing persisted, number not consumed.
- AC-08: cancelled invoice keeps number, movements reversed, journal reversed once.
- Return quantity > remaining → `RETURN_QTY_EXCEEDED`.
- Duplicate `sourceKey` insert → rejected by DB.

**Reconciliation (integration, also a runnable admin check)**
- AC-09: every product `stockQty` = Σ movements; `avgCostAfter` chain re-derived matches.
- AC-10: every party balance from ledger = opening + bills − returns − payments; cached `amountPaid` matches allocations.
- Every journal balances; trial balance totals zero.

**Access (integration)**
- AC-16: each Admin-only action called as Staff → `NOT_ALLOWED`; price edit by Staff refused unless setting on.
- Sessions: expired/revoked tokens rejected; login rate limit triggers.
- AC-17: audit rows exist for cancel, return, price change, adjustment.

**E2E (Playwright)**
First-run setup → add product (auto barcode) → POS scan (simulated keyboard-wedge input) → cash payment → print view
renders → PDF downloads; sales return; purchase entry updates stock; Staff cannot see Settings; 360 px POS without horizontal scroll (AC-19).

## 3. Test data
Fixtures built by code per test (no shared mutable demo data). A separate, clearly named `seed:demo` script may create
sample products for manual testing only; never run in production.

## 4. Performance checks (Phase 9)
20,000 products, 100,000 invoices synthetic data: product search < 500 ms, barcode lookup < 300 ms (AC-13), finalise < 1 s.

## 5. Manual hardware checklist (before launch)
- 58 mm and 80 mm receipts: no cut-off, correct totals, logo prints (AC-15).
- Labels: A4 65-up and 50×25 mm roll; scan back every generated EAN-13 (AC-14).
- USB scanner on Windows; camera scanning on Android Chrome and iPhone Safari.
- WhatsApp: file share on Android/iOS; link share on desktop.
- 3-item scanned bill ≤ 20 s by a trained cashier (AC-18).

## 5a. Amplify Basic smoke test (Phase 5, before features)
Per HOSTING_AMPLIFY §8: database version; transaction with `FOR UPDATE` and a forced unique violation (rollback);
20 parallel numbering transactions → 20 distinct numbers; Data API cannot read our tables; `db dump` restores into local
PostgreSQL; cold-start time after 5 idle minutes recorded. Integration tests themselves run on local PostgreSQL.

**Status (Phase 5):** the same checks are code in `src/server/services/system.ts` (`runSmokeTest`). They pass on local
PostgreSQL 18 (`tests/integration/db.test.ts`) and on a database built from the SQL files only, as Amplify does (`tests/integration/amplify-style-db.test.ts`). On Amplify they run through the Admin-only
`POST /api/admin/smoke-test` once the app is deployed — **not yet run: needs the owner's AWS account** (see HOSTING_AMPLIFY §8).

## 5b. How to run the tests
| Command | What |
|---|---|
| `npm test` | Unit + integration (Vitest). Integration tests migrate and wipe the separate `TEST_DATABASE_URL` database |
| `npm run test:e2e` | Browser tests (Playwright, installed Microsoft Edge) on port 3100 with their own database `yaana_e2e` (D-043) |
| `npm run db:backup` then `npm run db:restore-check -- backups/<file>.dump` | Backup + restore drill: restores into a throw-away database, compares every row's content, drops it |
| `npm run typecheck`, `npm run build` | Type check and production build |

## 5c. Phase 5 verification record (2026-12-25)
| Check | Phase 5 session | Independent retest (Swarm session, own clean copies + own PostgreSQL) |
|---|---|---|
| Unit + integration | 37/37 | 37/37 |
| Browser (Edge) | 9/9 on dev server | 9/9 against the production build |
| Typecheck, build | pass; clean copy without `.env` passes | pass; also with install scripts disabled |
| DB built from SQL files only (Amplify-style) | dashboard + smoke test pass | dashboard 200 "Managed by host", smoke 4/4; old code 500 |
| Open redirect | 12 unit cases + 3 browser cases | 8 hostile `next` values → /dashboard; `/products?page=2` kept |
| Restore drill | pass (row counts) | — (value comparison is Phase 6.0 H5) |
| Migrations | unchanged; `migrate status` up to date | unchanged since first snapshot |
Known gaps (planned in `PHASE6_PLAN.md`): parallel-login and origin-check tests, value-level restore check, e2e against the
production server for CSP/HSTS/Secure cookies, real AWS tests (Phase 9).

## 5c-2. Phase 6.0 verification record (2026-12-25, before Swarm QA)
91 unit/integration (14 files) + 13 browser tests pass; typecheck; production build; clean copy (fresh `npm ci`, no `.env`)
typechecks, builds and passes 91/91; real backup + restore drill passes on content checksums; no schema drift. Per-item tests:
`docs/PHASE6_PLAN.md` §1f. Tests refuse any database whose name does not end in `_test` (L2).

## 5d. Parallel agents (Phase 6)
Each module agent uses its own test database (`yaana_a_test`, `yaana_b_test`, `yaana_c_test`; names must end in `_test`) and its own
dev-server port, so test runs cannot wipe each other. The integration lead runs the full suite before each step is called ready;
the QA reviewer retests independently (each test must fail on the old code and pass on the new).

## 5e. Phase 8 verification record (2026-12-25)
| Area | Result |
|---|---|
| Money and stock | `finance-oracle`: an independent calculator replays 4 × 130 random operations and agrees with bills, stock, balances, profit and GST; `finance-missing-cost`, `finance-integrity` |
| Permissions | `security-matrix`: every action, page and route on disk is listed with its permission and called as nobody, staff and Admin; a new unlisted one fails |
| Whole day | `business-day.spec.ts` compares reports with sums worked out by hand; `edge-cases.spec.ts`: lost connection, double click, two tabs, scanner in any field |
| Barcodes, labels, UPI QR | `labels.spec.ts` reads the drawn codes back and measures them |
| Clean start | `production-start.test.ts` and a full rehearsal in the browser |
| Speed | `PERFORMANCE_REPORT.md` (100,000 bills) |
Run the unit and database tests in parts at the same time, each with its own `*_test` database: `npx vitest run --shard=1/3`.

## 6. When tests run
Unit + integration on every change (local, later CI); E2E before each milestone commit; manual checklist before go-live.
