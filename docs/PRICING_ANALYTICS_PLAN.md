# Pricing, Margin, Barcode Price & Best Sellers — Plan

_2026-12-25 · Status: **Final plan. Features, rules and safeguards approved by the owner on 2026-12-25** · Planning only; nothing here is built.
Each part is built in its roadmap phase, and each phase still needs its own approval to start._

GST points use our documented defaults and still need an accountant's review (D-018).

**Labels used below**
- **[MVP]** already in the approved MVP (requirement ID given)
- **[CLARIFY]** fills in a detail of an approved item; adds no feature
- **[NEW]** was not in the MVP; approved by the owner on 2026-12-25

## 1. Summary for the owner

- Most of this was already in the MVP: prices, average-cost profit, barcode labels and an item-wise sales report.
- Five small additions are approved: an optional MRP field, a margin % column, a margin preview on the product page, a monthly
  "Best sellers" view, and a "print new labels" reminder. See §7.
- The owner's answers to the seven questions are in §8. The purchase-bill tick, round-off tracking, report indexes and history protection were
  approved the same day. Points for the accountant are in §10; none affects Phase 5.
- Database changes come later, as new migrations only (§6). The existing migrations stay as they are.

## 2. Product pricing

| # | Rule | Label |
|---|---|---|
| P1 | Each product has a purchase price, a selling price and a GST rate. | [MVP] PRD-01 |
| P2 | One shop-wide setting says whether selling prices include GST (default: yes). | [MVP] PRD-05, SET-04 |
| P3 | The purchase price is typed **without GST that can be claimed back, and with GST that cannot**. So a GST-registered shop types it without GST; a non-registered shop types the full amount paid. The field label says which. | [CLARIFY] PRD-01, PNL-04, PNL-11 · Q1 |
| P3a | If a registered shop cannot claim the GST on a purchase, a tick on the purchase bill ("GST on this bill cannot be claimed back") adds that GST to the cost. | Approved, subject to accountant confirmation · PUR-01, PNL-11 · Q1 |
| P4 | The purchase price is a typed starting value, used as the cost of opening stock. Purchases update the *average cost* and *last purchase cost*, not this field. | [MVP] PNL-04, PUR-02 |
| P5 | A selling price can be zero (free item) but never negative. The product form asks "Save with price ₹0?". Purchase price and MRP can never be negative; import reports such rows as errors. | [CLARIFY] PRD-01 |
| P6 | A new selling price affects future bills only. Finished bills keep their stored price. Each price change is in the audit history. | [MVP] BIL-12, USR-04 |
| P7 | The "prices include GST" setting is locked once products exist. Otherwise a ₹118 price would silently become ₹118 + GST. | [CLARIFY] SET-04 · Q2 |
| P8 | A product's unit cannot change once it has stock history (5 PCS must not become 5 KG). | [CLARIFY] PRD-01 |
| P9 | **Optional** MRP field, always GST-inclusive. Products save, sell and print normally without it. Warns (does not block) if the price the customer pays is above the MRP. | [NEW] · Q3 |

### Calculation and rounding

All money uses exact decimals. "Round" means half-up to the paisa. Amounts are rounded only at the points shown here.

1. Line gross = qty × unit price → **round**.
2. Take off the item discount, then this line's share of the bill discount (each → **round**). Both are in the same basis as the price
   (with GST if prices include GST). Bill-discount shares are proportional; leftover paise go to the largest line (first one if equal).
3. The result is the line's **net amount**. Split it at GST rate *r*:

| Prices | Same state | Other state |
|---|---|---|
| Exclude GST | taxable = net; CGST = SGST = **round**(net × r ÷ 200) | IGST = **round**(net × r ÷ 100) |
| Include GST | CGST = SGST = **round**(net × r ÷ (2 × (100 + r))); taxable = net − CGST − SGST | IGST = **round**(net × r ÷ (100 + r)); taxable = net − IGST |

4. The bill total is rounded to the nearest rupee as a separate "Round off" line (BIL-05). Round-off is never part of a product's margin.

**Why the inclusive rule matters [CLARIFY, AC-03, §6 #1].** For ₹99.99 including 18%, rounding the taxable value first gives
84.74 + 7.63 + 7.63 = ₹100.00, one paisa more than the price. The rule above gives 84.73 + 7.63 + 7.63 = **₹99.99**.
The ₹118 example still gives 100.00 + 18.00.

The saved "pre-tax discount" columns are worked out as pre-tax gross minus taxable value, so subtotal − discounts = taxable always holds.
A non-GST bill has no tax split, so taxable value = net amount.

## 3. Gross profit margin

| # | Rule | Label |
|---|---|---|
| M1 | Gross profit on a sale line = taxable value − stored cost, less returns. No GST in either figure for a registered shop. | [MVP] PNL-03, PNL-07, PNL-11 |
| M2 | Cost is the moving average saved on the sale line. Reports never use today's average for past sales. | [MVP] PNL-02, PNL-08, D-017 |
| M3 | Line cost = qty × unit cost (4 decimals) → **round** to the paisa. | [MVP] Architecture §6 |
| M4 | **Margin % = gross profit ÷ net sales.** This is the figure we show. | [NEW] · Q4 |
| M5 | Markup % = gross profit ÷ cost. Explained here only; not shown, because two similar percentages confuse people. | Not proposed |
| M6 | Percentages are calculated from totals, never by averaging other percentages, and rounded to 1 decimal for display only. | Goes with M4 |
| M7 | Margin % shows "—" when net sales are zero or negative. The rupee profit is still shown. | Goes with M4 |
| M8 | Product page (Admin): "At today's price and cost, you make ₹20.00 (20.0%)". Uses the cost found by M9; with no cost it says "Add a purchase price to see profit". | [NEW] |
| M9 | **Cost used for a sale:** the average cost; if there is none (0), the product's purchase price; if that is also 0, the cost is **missing**. | [CLARIFY] PNL-04 · Q5 |
| M9a | **Missing cost is flagged, never treated as a real zero.** The sale still goes through, so the till never stops. The line is stored with cost 0, which reports read as "Cost missing": no profit or margin is shown for it. | [CLARIFY] PNL-03, PNL-07 |
| M9b | Reports that include such lines show a warning: "3 sales worth ₹1,200 have no cost. Real profit is probably lower than shown." The product list (Admin) marks products with no cost so they can be fixed **before** they are sold. | [CLARIFY] PNL-03 |
| M9c | Adding a cost later affects future sales only. Past sales keep their stored cost and their flag. | [MVP] PNL-07, PNL-08 |
| M10 | Damaged or lost stock reduces shop gross profit (PNL-10) but belongs to no sale. The product report therefore shows "Gross profit on sales", then "Less: stock loss", to match the P&L. | [CLARIFY] PNL-03, PNL-10 |

**Margin vs markup:** buy at ₹80, sell at ₹100 (both without GST). Profit is ₹20: **margin 20.0%** (of the sale), markup 25.0% (of the cost).

### Worked examples (18% GST)

| Case | Net sales | Cost | Gross profit | Margin |
|---|---|---|---|---|
| Registered shop, sells at ₹118 incl., bought at ₹80 + GST | 100.00 | 80.00 | 20.00 | 20.0% |
| Non-registered shop, same prices (cost includes GST) | 118.00 | 94.40 | 23.60 | 20.0% |
| Registered shop that wrongly typed ₹94.40 as purchase price (why P3 matters) | 100.00 | 94.40 | 5.60 | 5.6% |
| 2 × ₹118 incl. with 10% discount (customer pays ₹212.40) | 180.00 | 160.00 | 20.00 | 11.1% |

### Returns

- A return uses the original line's price, discount, GST and cost (PNL-09). **[MVP]**
- For part returns, work out the value of everything returned so far, **round**, then subtract what was already credited. A full return in
  several steps then equals the original exactly. **[CLARIFY]** RET-01
- Example: 3 units, taxable ₹100.00, returned one at a time → 33.33, 33.34, 33.33 = 100.00.

### Who sees cost and margin

- Admin only. Billing Staff never receive purchase price, average cost, last purchase cost, line cost, stock value, profit or margin.
  **[CLARIFY]** PRD §3, UI guidelines §6
- The server must leave these fields out of the reply; hiding them on screen is not enough. Places to check: product search and scan,
  product details, POS product list, stock history, invoice details, returns, own-sales report, and CSV/PDF downloads.

## 4. Barcode pricing

| # | Rule | Label |
|---|---|---|
| B1 | The barcode identifies the product. **No price is stored inside it**, so a price change never needs a new barcode. | [MVP] BAR-03 |
| B2 | A scan brings up the product's **current selling price**. The same item scanned again adds 1 to the quantity. | [MVP] BIL-01, BAR-01 |
| B3 | If the price changed while a bill was open (not held), Finish saves nothing, shows "Price of X changed from ₹100 to ₹110", updates the line and asks to confirm. A price typed by an authorised user is kept. | [CLARIFY] BIL-01 |
| B4 | A held bill keeps the selling prices it was held with. The server reads them from the saved held bill, not from the browser. Items added after resuming use the current price. | [CLARIFY] BIL-08 · Q6 |
| B4a | At Finish, a held bill is **checked again**: stock (warn or block, as per the shop setting), product still active, customer state, and the current GST rate. If anything changed, nothing is saved until the user has seen the change and confirmed. | [CLARIFY] BIL-08, BIL-09, STK-06 · Q6 |
| B4b | If only the GST rate changed and prices include GST, the customer pays the same; only the split between value and GST changes. | [CLARIFY] BIL-03 |
| B5 | The label shows shop name, product name, price and barcode. | [MVP] BAR-04 |
| B6 | The label price is **what the customer pays, GST included**. If shop prices exclude GST, the label adds it: ₹99.99 + 18% prints ₹117.99. | [CLARIFY] BAR-04 |
| B7 | Labels print the price at the time of printing. Old stickers still scan correctly, but the bill uses the **new** price. | [CLARIFY] BAR-02, BAR-04 |
| B8 | After saving a price change, show "Labels on the shelf show the old price. Print new labels?" linking to the label screen. | [NEW] |

**MRP on labels (approved, Q3).** If a product has an MRP, its label prints both "MRP" and "Price". If not, it prints "Price" only.
The selling price is never called MRP. Until the later migration adds the field, labels print "Price" only.

Not proposed: price-in-barcode labels from weighing scales, or tracking which old labels remain on shelves.
For KG or L items, a scan adds 1 unit and the cashier types the weight.

## 5. Monthly best-selling products

| # | Rule | Label |
|---|---|---|
| S1 | Item-wise sales for any dates, with CSV and PDF. | [MVP] RPT-01 |
| S2 | "Best sellers": the same report with a month picker, a rank column and the top 10 (full list available). Admin only. Three rankings: **sales value, quantity, gross profit**. | [NEW] · Q7 |
| S3 | Default ranking is by **net sales value without GST**, which works across pieces, kilos and litres. | Goes with S2 · Q7 |
| S4 | Ranking by **quantity** is done separately per unit (PCS, KG, L). Kilos are never compared with pieces. | Goes with S2 |
| S4a | Ranking by **gross profit** uses stored costs. A product with any missing-cost sale that month is not ranked; it is listed below as "Cost missing". A product sold at a loss is ranked, at the bottom. | Goes with S2 · Q7, M9a |
| S5 | Net = sold − returned. A return counts in the month of the **return**, as in the P&L. | [MVP] PNL-01, Architecture §7 |
| S6 | Cancelled bills are left out of the month of the **original bill**, even if cancelled later. Held bills never count. | [MVP] AC-12b, BIL-08 |
| S7 | A month runs from 00:00 on the 1st to just before 00:00 on the next 1st, **India time**, by bill date. A back-dated bill counts in its bill date's month. | [CLARIFY] RPT-01 |
| S8 | Equal values share a rank (1, 2, 2, 4) and are listed A–Z. | Goes with S2 |
| S9 | Products with zero or negative net sales are not ranked, but stay in the full list so totals match. | Goes with S2 |
| S10 | The whole view is for Admin only, checked on the server. Staff do not get it; they keep their own sales report. | [MVP] PRD §3 |

Because of S6, last month's figures can change if an old bill is cancelled. For older bills, use a return instead.

### Worked example: December 2026 (values without GST)

| Product | Sold | Returned in Dec | Net qty | Net sales | Cost | Gross profit | Margin | Rank by value |
|---|---|---|---|---|---|---|---|---|
| Rice (₹60, cost ₹50) | 62.5 KG | 0 | 62.5 KG | 3,750 | 3,125 | 625 | 16.7% | 1 |
| Oil (₹180, cost ₹150) | 20 L | 0 | 20 L | 3,600 | 3,000 | 600 | 16.7% | 2 |
| Soap (₹40, cost ₹30) | 100 PCS | 10 | 90 PCS | 3,600 | 2,700 | 900 | 25.0% | 2 |
| Pen (₹10, cost ₹6) | 150 PCS | 0 | 150 PCS | 1,500 | 900 | 600 | 40.0% | 4 |
| Cup (₹80, cost ₹50; sold in Nov) | 0 | 2 PCS | −2 PCS | −160 | −100 | −60 | — | not ranked |
| **Total** | | | | **12,290** | **9,625** | **2,665** | **21.7%** | |

A cancelled bill for 10 bulbs (₹1,000) is not counted. By quantity in PCS: Pen (150), then Soap (90). KG and L have their own lists.
By gross profit: Soap (900), Rice (625), then Oil and Pen together (600 each): ranks 1, 2, 3, 3.
If ₹90 of stock was damaged in December, the P&L gross profit is 2,665 − 90 = ₹2,575 (M10).

## 6. Implementation plan and test cases

No new phase is needed. Each step fits a phase already on the roadmap and starts only after that phase is approved.

| Phase | Work |
|---|---|
| 6.2 | Product form and import rules (P3, P5, P7, P8); MRP (P9); margin preview (M8); "no cost" marker (M9b); label price and MRP (B6); label reminder (B8); role-specific product and stock data |
| 6.4 | GST split and discount sharing in `lib/gst.ts`; cost chosen and stored on the sale line (M9, M9a); changed-price and held-bill checks (B3, B4, B4a); part and full returns; safeguards in §9 |
| 6.5 | "Cannot be claimed back" tick on purchases (P3a) |
| 7 | Gross profit report with stock-loss line (M10), margin % and missing-cost warning; item-wise report; Best sellers with three rankings |

**Later database changes** (approved; new migrations only, after Phase 5 is approved and committed; the two existing migrations are never edited):

| When | Change | Why |
|---|---|---|
| Before 6.2 | `Product.mrp`: optional amount, may not be negative | P9 |
| Before 6.4 | `SalesReturn.roundOff`, default 0 | A full return must credit exactly what was charged (T32) |
| 6.0 | Indexes: `SalesReturn(businessId, date)`, `SalesReturnLine(salesReturnId)`, `SalesReturnLine(invoiceLineId)`, `InvoiceLine(productId)` | Return checks and monthly reports |
| 6.0 | Database refuses edits and deletes on stock movements, ledger entries (with their journal headers) and the audit log | Protects finalised history; corrections are made only by reversal or adjustment entries |

P3a and M9a need no new column: a purchase line whose cost is above its taxable value had GST that could not be claimed, and a sale
line with cost 0 has a missing cost.

**Report query:** add up stored `InvoiceLine` values (FINAL invoices, by `Invoice.date`) and subtract stored `SalesReturnLine` values
(by `SalesReturn.date`). Take `businessId` from the parent invoice or return. Dates are stored in UTC, so convert the India-time month
start and end to UTC first (1 December starts at 18:30 UTC on 30 November), the same rule as `fyCode()`. Do not group by raw UTC month.

### Test cases

Prices exclude GST unless stated.

| # | Input | Expected |
|---|---|---|
| T1 | ₹118 incl. 18%, same state | Taxable 100.00, CGST 9.00, SGST 9.00 |
| T2 | ₹99.99 incl. 18%, same state | Taxable 84.73, CGST 7.63, SGST 7.63, total 99.99 |
| T3 | ₹99.99 incl. 18%, other state | Taxable 84.74, IGST 15.25, total 99.99 |
| T4 | 3 × ₹99.99 + 18%, same state (AC-01) | Taxable 299.97, CGST 27.00, SGST 27.00, total 353.97, round-off +0.03 |
| T5 | ₹10 bill discount on three ₹100 lines | Shares 3.34, 3.33, 3.33 |
| T6 | 2 × ₹118 incl., 10% item discount, cost ₹80 | Taxable 180.00, GST 32.40, profit 20.00, margin 11.1% |
| T7 | Zero price: 1 × ₹0, cost ₹50 | Net sales 0.00, profit −50.00, margin "—" |
| T8 | Missing cost: 1 × ₹100, no average cost or purchase price | Sale is saved; line shows "Cost missing" with no profit or margin; report warns "1 sale worth ₹100.00 has no cost" |
| T9 | Average cost 0, purchase price ₹80, sell 1 × ₹100 | Line cost 80.00, profit 20.00, not flagged |
| T10 | Loss: sell ₹90, cost ₹100 | Profit −10.00, margin −11.1% |
| T11 | Buy 10 @ ₹50 and 10 @ ₹70; sell 5 @ ₹100 (AC-11) | Average 60, profit 200.00, margin 40.0% |
| T12 | T11, then buy 10 @ ₹80, then return 2 | Sale profit 120.00, margin 40.0%; average 68, then 67.4074 |
| T13 | 3 units, taxable 100.00, CGST 9.00, cost 60.00; return 1 + 1 + 1 | Taxable 33.33, 33.34, 33.33; CGST 3.00 each; cost 20.00 each |
| T14 | Cancel the T11 sale (no returns), then cancel again | Sale, cost and profit all 0; second attempt `ALREADY_CANCELLED` |
| T15 | Cancel a bill that already has a return | Refused; nothing changes |
| T16 | Cost ₹33.3333 × 3 | Line cost 100.00 |
| T17 | Non-registered shop buys at ₹80 + 18%, sells at ₹118 | Unit cost 94.40, profit 23.60, margin 20.0% |
| T18 | Bill at 30 Nov 23:59:59 IST (18:29:59 UTC) / 1 Dec 00:00:00 IST (30 Nov 18:30:00 UTC) | November / December |
| T19 | Bill at 31 Dec 23:59:59 IST / 1 Jan 00:00:00 IST | December / January |
| T20 | 5 Cups @ ₹80 sold in Nov, 2 returned in Dec | Nov +400.00; Dec −160.00 |
| T21 | Sold in Nov, cancelled in Dec | Nov 0.00; Dec no effect; same result from the ledger |
| T22 | The §5 data set, all three rankings | Ranks, totals and margins exactly as shown in §5 |
| T23 | Price changes ₹100 → ₹110 while a staff bill is open | Finish saves nothing and reports the change; after confirming, saved at ₹110 |
| T24 | Bill held at ₹100, price becomes ₹110, staff resumes; the browser sends ₹90 | Saved at ₹100; the ₹90 is refused unless staff may edit prices |
| T25 | Label for ₹99.99 + 18%; label for ₹118 incl. | Prints 117.99; prints 118.00 |
| T26 | Label printed at ₹118, price changed to ₹125, old label scanned | Same product found, price ₹125 |
| T27 | Staff calls product, scan, stock-history and invoice actions directly | No cost, stock value or profit field in any reply |
| T28 | Staff requests the gross profit or best-seller report | `NOT_ALLOWED` |
| T29 | Two businesses in the test database | Each report contains only its own data |
| T30 | Held at ₹118 incl. 18%; GST rate becomes 12% before Finish (same state) | Change shown, confirm needed; then taxable 105.36, CGST 6.32, SGST 6.32, total 118.00 |
| T31 | Held bill for 5; stock falls to 2; shop setting is "block" / "warn" | Refused, nothing saved / warning, then saved after confirming |
| T32 | Full return of the T4 bill (charged ₹354.00) | Credit 354.00, including +0.03 round-off |
| T33 | Registered shop buys 10 @ ₹80 + 18%: normal / ticked "cannot be claimed back" | Unit cost 80.00 / 94.40; GST claimable 144.00 / 0.00 |
| T34 | Product saved without MRP; with MRP ₹120 and price ₹118; with MRP ₹110 and price ₹118 | Saved, label "Price" only; saved, label shows both; warning, can still save |
| T35 | Purchase price, selling price or MRP of −1, typed or imported | Refused with a clear message; the import reports the row |
| T36 | Cost added to a product after a missing-cost sale | Old sale still flagged and unchanged; next sale uses the new cost |
| T37 | Gross profit ranking with one missing-cost product | It is not ranked; it appears under "Cost missing" |

## 7. Approved additions

Approved by the owner on 2026-12-25. Nothing beyond this list is added to the MVP.

| Item | Size | Phase |
|---|---|---|
| Optional MRP field (P9) | Small; later migration | 6.2 |
| Margin preview on the product page (M8) | Small | 6.2 |
| "Print new labels" reminder (B8) | Very small | 6.2 |
| Margin % on gross profit reports (M4) | Very small | 7 |
| Best sellers monthly view, three rankings (S2) | Small; reuses the item-wise report | 7 |

Left out on purpose: best sellers on the dashboard, month-to-month comparison, automatic price suggestions, customer-specific prices,
bulk price edit, markup %.

Exact wording for the shared documents is in `PRICING_ANALYTICS_DOC_UPDATES.md`. It is not applied yet; the Phase 5 session owns those files.

## 8. Owner's decisions (2026-12-25)

| # | Question | Decision |
|---|---|---|
| Q1 | How is purchase cost counted? | Without recoverable GST, with non-recoverable GST |
| Q2 | May "prices include GST" change after products exist? | No, locked |
| Q3 | MRP? | Add it, always optional; through a later migration |
| Q4 | Margin % or markup %? | Margin % |
| Q5 | No average cost yet? | Use the purchase price; flag missing or invalid costs, never treat them silently as zero |
| Q6 | Held bill after a price change? | Keeps its original selling price; stock and tax are checked again at checkout |
| Q7 | Best sellers ranked by? | Sales revenue, quantity sold and gross profit |
| – | Who sees cost and profit? | Admin only, enforced on the server |
| – | Safeguards for returns, cancellations, stock movements and historical profit | Approved (§9) |

## 9. Safeguards and technical notes (for the development team)

**Approved safeguards**
1. **A bill with a return cannot be cancelled.** Otherwise the returned stock would be put back twice. Return the remaining items instead.
2. **Cancelling reverses sales and cost on the original bill date**, so the P&L and the ledger agree. Money refunded is recorded on the day it
   is actually paid back, so today's cash summary stays right.
3. **Returns use the original line's price, GST and cost**, can never exceed what was sold, and a full return equals the original exactly.
4. **Each stock movement is posted once** per document line (PNL-12); stock and ledger history is only ever added to. Corrections use
   reversal or adjustment entries, and the database itself refuses edits and deletes.
5. **Profit of past sales never changes** because of later purchases, price changes or cost corrections (PNL-07, PNL-08).
6. **Cost and profit fields are removed on the server** for Billing Staff, using one shared "view cost" permission.

**Notes for building**

Fields that exist today: `Product.salePrice`, `purchasePrice`, `avgCost`, `stockQty`; `unitCost` and `costTotal` on both `InvoiceLine` and
`SalesReturnLine`; `costTotal` on `Invoice` and `SalesReturn`. `Product.mrp` does not exist yet.

7. In a non-registered shop `Product.purchasePrice` includes GST, so it must not pre-fill the purchase screen, which expects a price
   without GST. Use the last purchase line's price instead.
8. **Purchase stock value:** use the line's cost total, not qty × rounded unit cost. For 3,000 pieces costing ₹1,000, the latter gives ₹999.90.
9. **Stock value and ledger can drift apart** in two cases; the shared stock and ledger design (before 6.4) must post the difference: (a) selling below zero stock, then
   buying at another cost (sell 2 @ ₹50 from zero, buy 10 @ ₹70: ledger ₹600, stock ₹560); (b) the purchase-price fallback (M9) used
   while stock is on hand with a zero average cost.
10. **Label "fields shown"** (SET-05) has no column. Print the fixed set of fields unless the owner needs a choice.
11. **UI guidelines §8** leave stock loss out of gross profit; PNL-10 includes it. Follow PNL-10.

## 10. Still open

1. **Accountant:** a registered shop may choose a non-GST bill (BIL-04). The full amount then counts as sales, which could overstate profit
   if GST is still due on it.
2. **Accountant, before step 6.5 builds the tick (P3a):** which purchases have GST that cannot be claimed back, and the rules for MRP on shop-printed labels.
3. **Limit of P3a:** the tick covers a whole purchase bill. If one bill mixes both kinds of GST, a per-item choice would be needed; add it
   only if that really happens.
