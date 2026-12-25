# Proposed updates to shared documents (pricing, margin, best sellers, Phase 6 hardening)

_2026-12-25 · **Not applied.** The Phase 5 session owns these files. Phase 5 was approved by the owner on 2026-12-25 as a local foundation (not production-ready),
so these can now be applied. Delete this file afterwards._

Source: `PRICING_ANALYTICS_PLAN.md`, decisions approved by the owner on 2026-12-25.

## 1. `DECISIONS.md`: add at the end

```markdown
## D-028 · 2026-12-25 · Accepted (owner)
Pricing, margin and best-seller rules. Full rules and tests: PRICING_ANALYTICS_PLAN.md.
- **Purchase cost** excludes GST that can be claimed back and includes GST that cannot (refines PNL-11).
- **Cost of a sale:** moving average; if there is none, the product's purchase price; if that is also missing, the sale is
  saved but flagged "Cost missing" and never shown as real profit.
- **Margin %** (profit ÷ net sales) is shown, not markup %. Cost and profit are Admin only, enforced on the server.
- **Held bills** keep their original selling price; stock and tax are checked again at checkout.
- **"Prices include GST"** is locked once products exist.
- **Best sellers** (monthly, Admin only) rank by sales value, quantity or gross profit.
- **MRP** is an optional product field, added later through a new migration.
- **Safeguards:** a bill with a return cannot be cancelled; a cancellation reverses sales and cost on the original bill date;
  a full return equals the original bill exactly (round-off is stored on the return); past profit never changes.
- **History protection:** the database refuses edits and deletes on stock movements, ledger entries and the audit log;
  corrections use reversal or adjustment entries.
- **Purchase-bill tick** "GST on this bill cannot be claimed back": approved, subject to accountant confirmation.
```

## 2. `DEVELOPMENT_ROADMAP.md`

**Phase 5 status:** "Approved by owner 2026-12-25 as a local foundation; not production-ready (real AWS deployment not verified)".

**"Next: Phase 6" list:** add as the first item, before Settings and Users

```markdown
0. Hardening from the independent Phase 5 review (owner: early in Phase 6). Each needs a test that fails on today's code.
   - H1 Login limit: parallel guesses must not pass the limit; `admin` must not be easy to lock out on purpose; client IP not
     taken from a header the visitor can forge.
   - H2 Same-origin check: the real Admin is accepted on the address the browser uses; other sites and `Origin: null` get 403, not 500.
   - H3 Public health check does not touch the database; the database check is Admin only.
   - H4 Page loads read only the user and shop fields they need (no logo, no password hash).
   - H5 The database refuses edits and deletes on stock movements, ledger entries and the audit log; missing foreign keys, value
     checks and indexes added (new migration, before real data).
   - H6 Phone and keyboard: 16 px fields, 40 px touch buttons, visible focus on the sidebar, menu works with Esc and keeps focus.
   - H7 `db:restore-check` compares the actual values of every table and the structure, not only row counts.
```

**"Next: Phase 6" list, item 2:** replace with

```markdown
2. Products: list, search, add/edit, category, SKU/barcode (in-store EAN-13), prices, optional MRP (new migration), margin preview
   and "no cost" marker (Admin only), GST rate, opening stock, low-stock level; CSV import/export; barcode label printing with a
   "print new labels" reminder after a price change (D-028).
```

Phases 7 and 8 have no detailed list yet. When they get one, include the Phase 7 and 8 rows from PRICING_ANALYTICS_PLAN §6.

## 3. `PRODUCT_REQUIREMENTS.md`

| ID | Change |
|---|---|
| PRD-01 | Add "MRP (optional)" to the fields |
| PRD-05 | Add: "Locked once products exist" |
| BAR-04 | Replace "price/MRP" with "price, and MRP if the product has one" |
| BIL-08 | Add: "A resumed bill keeps its original selling prices; stock and tax are checked again at checkout" |
| BIL-10 | Add: "Not possible once the bill has a return" |
| PUR-01 | Add: "optional tick: GST on this bill cannot be claimed back" |
| PNL-03 | Add: "with margin % (profit ÷ net sales); sales without a cost are flagged" |
| PNL-04 | Add: "Also used as the cost of a sale when there is no average cost yet" |
| PNL-11 | Replace "Revenue and inventory cost exclude GST for GST-registered shops" with "Revenue excludes GST, and inventory cost excludes GST that can be claimed back, for GST-registered shops" |
| RPT-01 | Add: "item-wise report has a monthly Best sellers view (Admin only) ranked by sales value, quantity or gross profit" |
| §3 Roles | Add row: "See purchase cost, stock value, profit and margin": Admin ✅, Billing Staff ❌ |

## 4. `UI_UX_GUIDELINES.md` §8

Replace "Gross profit = sales without GST − cost of goods sold (moving average, D-017)" with
"Gross profit = sales without GST − cost of goods sold (moving average, D-017) − net stock loss (PNL-10)".

## 5. `PROJECT_STATUS.md`

Replace the line that calls `PRICING_ANALYTICS_PLAN.md` a separate draft with

```markdown
- Pricing, margin and best-seller plan approved by the owner 2026-12-25 (D-028): `docs/PRICING_ANALYTICS_PLAN.md`. Not built; parts land
  in Phases 6, 7 and 8, each after its own approval.
```

## 6. `CLAUDE.md`

Docs map, new row:

```markdown
| `docs/PRICING_ANALYTICS_PLAN.md` | approved plan (D-028): pricing, margin, barcode price, best sellers; built in Phases 6–8 |
```

Engineering rules, replace the "Profit uses moving average cost" line with:

```markdown
- Profit uses moving average cost captured on each sale line; a missing cost is flagged, never treated as zero (D-028).
```
