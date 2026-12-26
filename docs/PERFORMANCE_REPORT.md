# Performance report — Phase 8

Measured 2026-12-25 on the development laptop (i7-8665U, 16 GB, local PostgreSQL 18), on the production build of 22:02.
Other test runs were using the computer at the same time, so times are noisy: compare large differences only.

## Result

- On this computer every page has a median under 1 s, except the dashboard set to a whole year (1.6 s).
- Finishing a bill takes 74 ms (target 500 ms).
- Yearly reports take at most 1.3 s (target 3 s).
- **Missed:** the CSV of a year of stock movements takes 4.7 s (target 3 s).
- **With a database 50 ms away, a bill takes 1.7 s and ten tills at once take 11 s.** Host the app and the database in the same region.

## Data set

`scripts/perf/fill.mjs` fills `yaana_perf` with three years of made-up data in about 9 minutes: 5,000 products, 5,000 customers,
200 suppliers, 100,000 bills (299,988 lines), 3,000 purchases, 2,984 returns, 115,676 payments, 1,080 expenses, 947,595 ledger entries.

`reconcile()` found no problems and profit agreed with the ledger, both on the fresh data and after the page and bill measurements.
Those test bills took 16 products to at most 1 below zero. The test shop is set to warn about that, not to block it.

Not in the data: cancelled purchases, opening stock below zero, and purchase prices that change over time.

## Before and after

Over HTTP, median / slowest in ms. "Trips" are database round trips for one request.
"Before" is the build of 16:52 without the new index.

| What | Before | Trips | After | Trips | Target | Result |
|---|---|---|---|---|---|---|
| Finish a bill, 3 lines | 93 / 112 | 37 | 74 / 85 | 26 | 500 | PASS |
| 10 tills at once, all 10 bills | 592 / 1102 | 370 | 670 / 902 | 260 | – | no gain without a delay |
| Sales by payment mode, a year | 45,755 (one run) | 5 | 608 / 1130 | 5 | 3,000 | PASS, was FAIL |
| Labels for 25 products | HTTP 500 | – | 87 / 105 | 17 | 1,000 | PASS, was FAIL |
| Best sellers, a month | 2768 / 2857 | 8 | 433 / 554 | 8 | 3,000 | PASS |
| Audit | 601 / 799 | 8 | 68 / 169 | 7 | 1,000 | PASS |
| Import 2,000 products (one run) | 6,673 | 4,050 | 8,389 | 59 | – | see 50 ms below |
| Dashboard, today | 573 / 824 | 24 | 590 / 876 | 24 | 1,000 | PASS |
| Dashboard, a year | 1467 / 2002 | 24 | 1573 / 2265 | 24 | 1,000 | FAIL as a page; within 3 s for a year of figures |
| POS | 515 / 709 | 7 | 376 / 395 | 7 | 1,000 | PASS (fewer products in the second run) |
| Bills / search | 196 / 413 | 9 | 253 / 406 | 9 | 1,000 | PASS |
| Customers | 576 / 767 | 6 | 395 / 477 | 6 | 1,000 | PASS |
| Outstanding | 558 / 604 | 7 | 623 / 830 | 7 | 1,000 | PASS |
| Money to collect and pay (report) | 878 / 940 | 10 | 908 / 1181 | 10 | 3,000 | PASS |
| Gross profit by bill, a year | 861 | 9 | 1296 / 1528 | 9 | 3,000 | PASS |
| GST summary, a year | 659 | 10 | 966 / 1222 | 10 | 3,000 | PASS |
| CSV sales, a year | 1464 | 5 | 2542 / 2644 | 5 | 3,000 | PASS |
| CSV stock movements, a year | 3401 / 3502 | 5 | 4679 / 5037 | 5 | 3,000 | **FAIL** |

Nothing was changed for the rows from "Dashboard, today" down; their differences are noise from the shared computer.
All other lists, details, forms and reports measured have a median under 0.8 s.

POS product search runs in the browser: 7 to 11 ms (slowest 21 ms) with 13,000 products. Drawing the results was not timed.

## With a database 50 ms away

Measured with the delay added to every round trip. Windows timers make it 50 to 64 ms.

| What | Time |
|---|---|
| Most lists, details and forms | 0.3 to 0.9 s |
| Dashboard, today / a year | 1.3 s / 1.7 s |
| Customers | 1.0 s |
| Customer statement, 3 years | 1.5 s |
| POS load | 0.5 s |
| Yearly reports | 0.3 to 1.8 s |
| CSV sales / stock movements, a year | 3.5 s / 9.6 s |
| Finish a bill | **1.7 s** (before: 2.3 s) |
| 10 tills at once, last bill saved | **11.1 s** (before: 14.3 s) |
| Import 2,000 products | 11.7 s (before: failed at the 20 s limit) |

Bills queue because each one holds the bill number until it is saved, so numbers have no gaps. At 50 ms that is about 1.1 s per bill.

## Page weight

| Page | Sent | Unpacked |
|---|---|---|
| POS, 5,000 products | 215 KB | 1.2 MB |
| New purchase, 5,000 products | 318 KB | 1.4 MB |
| Money to collect and pay | 184 KB | 3.9 MB |
| Best sellers | 16 KB (before: 160 KB) | 165 KB (before: 5 MB) |

## Fixes

1. Index on `Payment.salesReturnId` (migration `20261225170000_payment_return_index`). Without it each return read the whole payment table.
2. All stock movements of a document are saved in two statements, however many lines it has (`stock.ts`, used by billing, returns, purchases).
3. Fewer repeated reads when saving journals, payments and bill numbers (`ledger.ts`, `money-in-out.ts`, `billing.ts`, `numbering.ts`).
4. Product import saves in batches.
5. Best sellers: the full list is paged on screen (CSV and print keep all of it), and ranking no longer slows down with the square of the list.
6. The audit filter uses a fixed list instead of reading the whole audit log.
7. The labels page no longer reads the browser window on the server.

`tests/integration/speed.test.ts` fails if a bill, cancellation or purchase needs more statements for more lines.

## Limits left as they are

- **CSV of stock movements:** 110,000 rows. The query itself takes about 0.5 s; the rest is loading the rows and building the file. Shorter periods are faster.
- **Money to collect and pay** shows every customer on one page.
- **Import** has a 20 s limit. With a slow database, import about 2,000 products at a time.

## Database size

630 MB and 2.3 million rows for three years: about **210 MB and 770,000 rows a year** at 33,000 bills a year (about 6.3 KB per bill, everything included).

| Free database | At 33,000 bills a year | At 10,000 bills a year (estimate) |
|---|---|---|
| 0.5 GB | about 2.4 years | about 8 years |
| 1 GB | about 4.9 years | about 16 years |

The ledger is the largest part (148 MB of 630 MB). Backups kept in the same database, and any space the host itself uses, come on top.

## Run it again

```
node scripts/perf/fill.mjs
node --experimental-transform-types --import ./scripts/perf/hooks.mjs scripts/perf/bench.mjs check | services | http [delay in ms] [name]
```

Both scripts refuse a database whose name does not end in `_perf`. `fill.mjs` empties that database first. `http` needs a production build and port 3100.

## Not verified

- A real hosted database and real network; only the delay was imitated.
- Real phones and shop computers, scanners and printers.
- Memory use of the app on a small free host, above all during large CSV downloads.
