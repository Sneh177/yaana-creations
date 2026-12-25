# Product Requirements — Yaana Creations

_Phase 2 (revised, simplified) · 2026-12-25 · Status: draft for owner review_

**Goal:** simple, fast, reliable billing and stock software for **general retail shops**. Not an ERP.
Complexity (decimal-safe money, ledger postings, audit) stays behind the scenes; the screens stay simple.
IDs (e.g. `BIL-05`) are used by tests and later phases. Anything not listed here is **not in the MVP** — see
`DEVELOPMENT_ROADMAP.md` → "Future features".

---

## 1. Ground rules
- One business per installation in the MVP (no multi-business switching, no subscriptions). The database keeps a
  business reference on records so expansion later needs no rewrite (D-002 revised).
- Online web app; works on phone, tablet and desktop browsers; installable as a PWA (no offline mode).
- Two roles: **Admin** and **Billing Staff** (D-015 revised).
- INR only; Indian financial year (1 April – 31 March); dates shown DD-MM-YYYY; numbers in Indian format (₹1,23,456.00).
- English UI first; text kept in message files so Hindi/Gujarati can be added later.
- GST rules follow Indian requirements as we understand them; a Chartered Accountant has **not** reviewed them yet
  (see §6). Until then, GST reports are labelled "for reference — verify with your accountant".

---

## 2. MVP features (the 20 core items)

### 2.1 Dashboard (DSH) — core #1
| ID | Requirement |
|---|---|
| DSH-01 | Today / this month / custom range: sales, purchases, expenses, **profit** |
| DSH-02 | Total receivable (customers owe) and payable (we owe suppliers) |
| DSH-03 | Cash and bank balance |
| DSH-04 | Low-stock products (top 10, link to full list) |
| DSH-05 | Recent invoices (last 10) |
| DSH-06 | Simple sales chart (last 30 days) |
Billing Staff see only today's sales they made and low stock.

### 2.2 Products (PRD) — core #2
| ID | Requirement |
|---|---|
| PRD-01 | Fields: name, category, SKU, barcode, purchase price, selling price, MRP (optional; D-028), GST rate, unit (PCS/KG/L/etc.), HSN (optional), opening stock, low-stock level, active yes/no |
| PRD-02 | Create, edit, deactivate (no delete once used in a bill) |
| PRD-03 | Search by name/SKU/barcode; filter by category, low stock |
| PRD-04 | Categories: simple list (add/rename) |
| PRD-05 | Prices entered including or excluding GST (shop-wide setting, default: including). Locked once products exist (D-028) |
| PRD-06 | Import/export products from Excel/CSV with an error report | 

### 2.3 Barcodes (BAR) — core #3, #4
| ID | Requirement |
|---|---|
| BAR-01 | Scan with USB/Bluetooth barcode scanners (keyboard mode) in product search, POS and purchase screens |
| BAR-02 | Scan with phone/tablet camera in the same screens |
| BAR-03 | Generate a barcode for products without one (in-store EAN-13 starting with "2", unique in the shop — compact and readable by every scanner); keep existing EAN/UPC codes as-is |
| BAR-04 | Print labels: choose products + quantity (default = stock received), label shows shop name, product name, price, and MRP if the product has one, barcode |
| BAR-05 | Label layouts: A4 sticker sheet (e.g. 65 or 24 per sheet) and thermal label roll (e.g. 50×25 mm, 38×25 mm) via the browser print dialog |

### 2.4 POS billing & invoices (BIL) — core #5, #6
| ID | Requirement |
|---|---|
| BIL-01 | **POS screen** (default billing screen): scan/search adds item, qty +/−, price & discount editable (Admin can restrict staff from changing price), running total, keyboard shortcuts on desktop, large touch targets on mobile |
| BIL-02 | Customer optional ("Walk-in"); pick or quick-add a customer by phone |
| BIL-03 | **GST invoice**: CGST+SGST for same-state customers, IGST for other-state customers (by customer GSTIN/state); item-level GST rate |
| BIL-04 | **Non-GST bill**: shop setting "GST registered: no" or per-bill choice; no tax columns; titled "Bill" |
| BIL-05 | Item discount (₹ or %) and bill discount; round-off to nearest rupee shown separately |
| BIL-06 | Payment at checkout: Cash / UPI / Card / Bank, split payment allowed, or "Credit" (customer pays later — customer required) |
| BIL-07 | Invoice number auto-generated per financial year (e.g. `INV/26-27/0001`), never duplicated (enforced by the database) |
| BIL-08 | Hold a bill (park it) and resume later; held bills have no number and no stock effect. A resumed bill keeps its original selling prices; stock and tax are checked again at checkout (D-028) |
| BIL-09 | Finalised invoice: number assigned, stock reduced, payment recorded — all together or not at all |
| BIL-10 | **Cancel** a finalised invoice (Admin only, reason required): keeps number, marked CANCELLED, stock and money reversed. Never permanently deleted (D-014). Not possible once the bill has a return (D-028) |
| BIL-11 | Invoice list: search by number/customer/phone, filter by date and status (Paid / Partly paid / Unpaid / Cancelled); reprint |
| BIL-12 | Editing a finalised invoice is not allowed; correct by cancel + re-bill or by a return (keeps records clean) |

### 2.5 Printing, PDF, WhatsApp (PRT) — core #7, #8, #18
| ID | Requirement |
|---|---|
| PRT-01 | Thermal receipt 58 mm and 80 mm (choose in settings), via browser print; tested on at least one common ESC/POS printer before launch |
| PRT-02 | A4 invoice with shop logo, GSTIN, customer details, item table with HSN and tax breakup, totals in words, bank/UPI details, terms, signature |
| PRT-03 | Auto-print after checkout (setting) |
| PRT-04 | Download invoice as PDF (A4) |
| PRT-05 | WhatsApp share: opens WhatsApp (web or app) with the customer's number and a message containing a secure link to the PDF. No automated or bulk messages |
| PRT-06 | Optional UPI QR code on invoices (from shop UPI ID and bill amount) |

### 2.6 Stock (STK) — core #9
| ID | Requirement |
|---|---|
| STK-01 | Available stock = opening stock + stock in − stock out (calculated from movements; never typed over) |
| STK-02 | Automatic movements: finalised sale (out), sale return (in), purchase (in), purchase return (out), cancellation (reverse) |
| STK-03 | Stock adjustment with reason: damaged, lost, found, count correction (Admin only) |
| STK-04 | Stock history per product (date, type, document, qty, balance) |
| STK-05 | Low-stock alert: badge in menu + dashboard list when stock ≤ low-stock level |
| STK-06 | Selling more than available stock: allowed with a warning (setting can block it) |
| STK-07 | Stock value = available qty × average purchase cost |

### 2.7 Purchases (PUR) — core #10
| ID | Requirement |
|---|---|
| PUR-01 | Purchase entry: supplier, supplier bill no. & date, products (scan/search), qty, purchase price, GST rate; optional tick "GST on this bill cannot be claimed back" (D-028, accountant to confirm) |
| PUR-02 | Stock increases; product's average cost and last purchase price update |
| PUR-03 | Payment now (full/partial) or later; supplier balance updates |
| PUR-04 | Warning on duplicate supplier bill number for the same supplier |
| PUR-05 | "Print labels for this purchase" shortcut (BAR-04) |
| PUR-06 | Cancel a purchase (Admin only, reason) — reverses stock and balance |

### 2.8 Returns (RET) — core #11
| ID | Requirement |
|---|---|
| RET-01 | Sales return against an invoice (search by number or scan the receipt barcode): choose items/qty ≤ sold − already returned |
| RET-02 | Refund (cash/UPI/etc.) or reduce customer's balance; prints a credit note with its own number series |
| RET-03 | Purchase return against a purchase: stock out, supplier balance reduced or refund received; prints a debit note |
| RET-04 | Returned stock goes back to available stock (or "damaged" via an adjustment if not resaleable) |

### 2.9 Customers & suppliers (PTY) — core #12, #13
| ID | Requirement |
|---|---|
| PTY-01 | Customer: name, phone (unique), optional GSTIN, state, address, opening balance |
| PTY-02 | Supplier: name, phone, optional GSTIN, state, address, opening balance |
| PTY-03 | GSTIN format + checksum check; state filled from GSTIN |
| PTY-04 | Customer/supplier page: bills, returns, payments, current balance; share statement on WhatsApp / download PDF |

### 2.10 Payments & outstanding (PAY) — core #14
| ID | Requirement |
|---|---|
| PAY-01 | Receive payment from customer; applied to oldest unpaid invoices first (can change) |
| PAY-02 | Pay supplier; applied to oldest unpaid purchases first |
| PAY-03 | Outstanding lists: who owes us / whom we owe, with days overdue (0-30, 31-60, 61-90, 90+) |
| PAY-04 | Payment modes: Cash, UPI, Card, Bank; one Cash account and one or more Bank accounts with balances |
| PAY-05 | Payment receipt print/share |

### 2.11 Expenses (EXP) — core #15
| ID | Requirement |
|---|---|
| EXP-01 | Expense: date, category (rent, salary, electricity, transport, other + custom), amount, payment mode, note |
| EXP-02 | Optional GST on expense (amount + supplier GSTIN) for the accountant |
| EXP-03 | List with date/category filter; Admin only |

### 2.12 Profit & loss (PNL) — core #16
| ID | Requirement |
|---|---|
| PNL-01 | For any date range: Net sales (excluding GST, after returns and discounts) − Cost of goods sold − Expenses = **Net profit** |
| PNL-02 | Cost of goods sold uses the **moving average purchase cost** at the time of each sale (stored on the sale line, so later price changes don't rewrite history) |
| PNL-03 | Gross profit per bill and per product (report), with margin % (profit ÷ net sales); sales without a cost are flagged (D-028) |
| PNL-04 | Opening stock without a purchase price uses the product's purchase price field as its cost. Also used as the cost of a sale when there is no average cost yet (D-028) |
| PNL-05 | GST collected/paid is never counted as income or expense (see PNL-11 for unregistered shops) |
| PNL-06 | Average purchase cost updates only when a purchase is **finalised** (also on opening stock, sales returns, cancellations, purchase returns as below) |
| PNL-07 | Each finalised sale line stores its unit cost and total cost at the moment of sale; reports always use these stored values |
| PNL-08 | Later purchases never change the cost or profit of earlier sales |
| PNL-09 | Sales return / sale cancellation puts stock back at the **original sale line's cost**; purchase return / purchase cancellation removes stock at the **original purchase line's cost** |
| PNL-10 | **Gross profit** = net sales − cost of goods sold − net stock-adjustment loss; **Net profit** = gross profit − expenses ± round-off. Shown as separate figures |
| PNL-11 | Revenue excludes GST, and inventory cost excludes GST that can be claimed back, for GST-registered shops; for non-registered shops GST paid on purchases is part of cost (cannot be claimed back) — accountant to confirm |
| PNL-12 | Each stock movement can be posted only once per document line (database-enforced); cancelling twice is impossible |
Behind the scenes every document posts balanced ledger entries so P&L and balances always agree (D-004). No journal screens.

### 2.13 Reports (RPT) — core #17 (all: date range, view on screen, Excel/CSV and PDF download)
| ID | Report |
|---|---|
| RPT-01 | Sales report (bill-wise, item-wise, by payment mode, by staff); item-wise report has a monthly Best sellers view (Admin only) ranked by sales value, quantity or gross profit (D-028) |
| RPT-02 | Purchase report (bill-wise, supplier-wise) |
| RPT-03 | Stock report (current stock, value, low stock) and stock movement |
| RPT-04 | Outstanding report (customers / suppliers) |
| RPT-05 | Expense report by category |
| RPT-06 | Profit & loss (PNL-01, PNL-03) |
| RPT-07 | Day summary: sales, returns, payments in/out, expenses, cash in hand |
| RPT-08 | GST summary: sales and purchases by GST rate (taxable, CGST, SGST, IGST) and HSN summary — labelled "verify with accountant" |

### 2.14 Business settings (SET) — core #19
| ID | Requirement |
|---|---|
| SET-01 | Shop name, logo, address, state, phone, email, GSTIN, GST registered yes/no |
| SET-02 | Invoice prefix and next number; credit note / debit note prefixes; financial year |
| SET-03 | Printing: thermal 58/80 mm or A4 default, auto-print, show logo, footer/terms text, bank details, UPI ID |
| SET-04 | Prices include GST (default yes); allow negative stock (default warn); staff may change price/discount (default no) |
| SET-05 | Label settings: sheet/roll size, fields shown |
| SET-06 | Bank accounts and payment modes |

### 2.15 Users, access & audit (USR) — core #20
| ID | Requirement |
|---|---|
| USR-01 | First user = Admin (set up during install/first run) |
| USR-02 | Admin creates Billing Staff accounts (name, email or username, password) and can deactivate them |
| USR-03 | Email for password reset and account emails (D-013) |
| USR-04 | Audit history (who, when, what changed) for invoices, cancellations, returns, purchases, payments, expenses, stock adjustments, price changes, settings. Admin can view it |
| USR-05 | Login rate limiting; automatic logout after inactivity (setting) |

---

## 3. Roles & permissions
| Action | Admin | Billing Staff |
|---|---|---|
| POS billing, hold/resume, print, PDF, WhatsApp share | ✅ | ✅ |
| Change price / discount on a bill | ✅ | Only if allowed in settings |
| Sale on credit (customer pays later) | ✅ | ✅ |
| Cancel invoice | ✅ | ❌ |
| Sales return / credit note | ✅ | ✅ (reason required) |
| Add customer; view customer balance | ✅ | ✅ |
| Receive customer payment | ✅ | ✅ |
| Products: view / search / print labels | ✅ | ✅ |
| Products: create / edit / import, stock adjustment | ✅ | ❌ |
| Purchases, purchase returns, suppliers, supplier payments | ✅ | ❌ |
| Expenses | ✅ | ❌ |
| Dashboard | Full | Own sales today + low stock |
| Reports, profit & loss | ✅ | Own sales report only |
| See purchase cost, stock value, profit and margin | ✅ | ❌ |
| Settings, users, audit history | ✅ | ❌ |
All checks run on the server, not only in the screen.

---

## 4. Acceptance criteria (must pass before MVP is called done)
**Money**
- AC-01 3 × ₹99.99 at 18% exclusive, same state → taxable ₹299.97, CGST ₹27.00, SGST ₹27.00, total ₹353.97; with round-off → ₹354.00 (+₹0.03).
- AC-02 Same line, other state → IGST ₹53.99. (Rounding of CGST/SGST halves vs IGST is a known accountant question — §6.)
- AC-03 ₹118 including 18% → taxable ₹100.00, GST ₹18.00.
- AC-04 No money value is stored or calculated as a floating-point number.
**Integrity**
- AC-05 Two counters billing at the same moment never get the same invoice number.
- AC-06 Pressing "Pay/Finish" twice (or a network retry) creates only one invoice.
- AC-07 If any part of finalising fails (stock, payment, number), nothing is saved.
- AC-08 Cancelled invoices keep their number, print "CANCELLED", and their stock and money effects are reversed.
- AC-09 Every product's available stock equals the sum of its movements (automated check).
- AC-10 Every customer/supplier balance equals opening balance + bills − returns − payments (automated check).
**Profit**
- AC-11 Buy 10 @ ₹50, buy 10 @ ₹70 → average cost ₹60; sell 5 @ ₹100 (excl. GST) → gross profit ₹200; a later purchase at ₹80 does not change that sale's profit.
- AC-12 P&L for a period = net sales − COGS − expenses, and GST amounts are excluded (test data set).
- AC-12a Return 2 of the 5 units from AC-11 → revenue −₹200, COGS −₹120 (original ₹60), gross profit of the sale becomes ₹120; stock +2 at ₹60.
- AC-12b Cancelling the AC-11 sale restores stock at ₹60 and removes its revenue and cost from P&L; a second cancel attempt is rejected.
- AC-12c Replaying the same finalise/return/cancel request creates no extra stock movement.
**Barcode & printing**
- AC-13 Scanning a product barcode in POS adds it in < 300 ms; unknown barcode shows "not found — add product?" (Admin).
- AC-14 Generated barcodes print and scan back correctly from A4 sticker sheet and a 50×25 mm thermal label.
- AC-15 58 mm and 80 mm receipts print without cut-off text (tested on at least one real printer).
**Access**
- AC-16 Billing Staff calling "cancel invoice" or "stock adjustment" directly on the server gets "not allowed".
- AC-17 Every cancellation, return, price change and stock adjustment appears in audit history with user and time.
**Usability**
- AC-18 A trained cashier completes a 3-item scanned bill with cash payment in ≤ 20 seconds.
- AC-19 POS and invoice screens work on a 360 px phone without sideways scrolling.

---

## 5. Non-functional requirements
| Area | Requirement |
|---|---|
| Speed | POS item add < 300 ms; finalise bill < 1 s; product search < 500 ms with 20,000 products |
| Reliability | Daily database backup with tested restore (Phase 10) |
| Security | HTTPS; hashed passwords; secure sessions; server-side permission checks; secrets in environment variables |
| Privacy | Store only needed customer data (name, phone, optional GSTIN/address) |
| Records | Finalised invoices, returns, payments never permanently deleted; keep at least 8 years (to be confirmed by an accountant) |
| Browsers | Latest 2 versions of Chrome, Edge, Firefox, Safari; Android Chrome for camera scanning |
| Accessibility | Keyboard usable, readable contrast, clear labels |

---

## 6. Accounting/GST points to confirm when an accountant is available
Until confirmed, we use the defaults shown; all are settings or isolated code so they can change without rework.
| # | Topic | Default we will use |
|---|---|---|
| 1 | Tax rounding | Per line to the paisa; CGST = SGST = half of line tax rounded to paisa |
| 2 | Bill round-off | Nearest rupee, separate "Round off" line |
| 3 | Invoice fields (Rule 46, CGST Rules 2017) | Template includes all fields we know of; review needed |
| 4 | HSN on invoices | Optional field; required on A4 GST invoice when entered |
| 5 | Invoice number format | ≤ 16 characters, letters/digits/"-"/"/", new series each FY |
| 6 | Place of supply (retail walk-in) | Shop's state (intra-state) |
| 7 | Credit note rules | Linked to original invoice, own series |
| 8 | Cost method for profit | Moving average cost (owner-approved, D-017) |
| 8a | GST paid on purchases by a non-registered shop | Added to inventory cost |
| 9 | Record retention | 8 years minimum |
| 10 | GST summary report format | Simple rate-wise + HSN summary (not a filing file) |

---

## 7. Explicitly not in the MVP (moved to the roadmap)
Multi-business / SaaS / subscriptions · more roles or custom permissions · estimates/quotations · sales/purchase orders ·
delivery challans · journals, chart of accounts, balance sheet, bank reconciliation · GSTR-1/3B filing files · e-invoice /
e-way bill · multiple warehouses · batch/expiry/serial numbers · product variants · forecasting · party-wise price lists ·
loyalty program · automated/bulk WhatsApp or SMS · mobile OTP / Google login · offline mode · restaurant KOT/tables ·
multi-language UI (prepared, not translated) · direct ESC/POS printing without the print dialog.
