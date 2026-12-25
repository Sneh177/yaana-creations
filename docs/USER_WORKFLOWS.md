# User Workflows — Yaana Creations (MVP, simplified)

_Phase 2 (revised) · 2026-12-25 · Status: draft for owner review_
Our own flows for a general retail shop. Requirement IDs refer to `PRODUCT_REQUIREMENTS.md`. Screen designs come in Phase 4.

## W1. First run (Admin) — target ≤ 10 minutes
1. Create the Admin account (name, email, password). `USR-01`
2. Shop details: name, state, phone; "GST registered?" → GSTIN (checked, state filled in). `SET-01`, `PTY-03`
3. Optional: logo, address, UPI ID, bank details, printer type (58 mm / 80 mm / A4). `SET-03`
4. Defaults created: current financial year, invoice series, Cash account, payment modes, "Walk-in" customer.
5. Dashboard checklist: add products → print labels → make first bill → add a billing staff user.

## W2. Add products (Admin)
- One by one: name, category, selling price, GST rate; optional SKU, barcode (scan it or leave blank to auto-generate), purchase price, opening stock, low-stock level. `PRD-01`, `BAR-03`
- In bulk: download the Excel template → fill → upload → fix rows listed in the error report. `PRD-06`

## W3. Print barcode labels
1. Products → select products (or open a purchase → "Print labels"). `BAR-04`, `PUR-05`
2. Quantity per product (defaults to stock received).
3. Choose A4 sticker sheet or thermal label roll → Print. `BAR-05`

## W4. POS sale (Admin or Billing Staff) — target ≤ 20 s for 3 scanned items
1. Open POS (home screen for Billing Staff).
2. Scan items (scanner or camera) or search by name; same item scanned again → qty + 1. `BIL-01`, `BAR-01`, `BAR-02`
3. Adjust qty / discount if permitted; customer optional (type phone to find or add). `BIL-02`, `BIL-05`
4. "Pay": Cash (shows change to return) / UPI (shows QR) / Card / split / Credit. `BIL-06`, `PRT-06`
5. Finish → invoice number assigned, stock reduced, payment recorded, together. `BIL-07`, `BIL-09`
6. Receipt prints automatically (if set); buttons for A4 print, PDF, WhatsApp. `PRT-01…05`
- Busy counter: "Hold" the current bill, serve the next customer, resume later. `BIL-08`
- Warnings: item low/out of stock; credit sale without a customer is blocked.

## W5. GST invoice for a business customer
Same as W4, but choose a customer with GSTIN → tax splits automatically into CGST+SGST (same state) or IGST (other state);
print A4 GST invoice or send PDF on WhatsApp. `BIL-03`, `PRT-02`

## W6. Non-GST bill
If the shop is not GST registered, every bill is a plain "Bill" with no tax columns. `BIL-04`

## W7. Sales return
1. Returns → scan the receipt barcode or type the invoice number. `RET-01`
2. Tick items and quantities being returned; reason.
3. Refund now (mode) or reduce the customer's balance → credit note prints. `RET-02`
4. Items go back into stock (Admin can move damaged items out with a stock adjustment). `RET-04`

## W8. Cancel a wrong bill (Admin)
Invoices → open bill → "Cancel" → reason → bill marked CANCELLED, number kept, stock and payment reversed,
audit recorded. Re-bill correctly if needed. `BIL-10`, `BIL-12`

## W9. Purchase entry (Admin)
1. Purchases → New: supplier, supplier bill no. & date. `PUR-01`
2. Scan/search products, enter qty and purchase price (new product can be added inline).
3. Payment now or later → Save → stock in, average cost updated, supplier balance updated. `PUR-02`, `PUR-03`
4. Optional: print labels for the received items. `PUR-05`

## W10. Purchase return (Admin)
Open purchase → "Return to supplier" → items/qty → refund received or reduce what we owe → debit note. `RET-03`

## W11. Receive money from a customer
Customers → customer → "Receive payment" → amount, mode → applied to oldest unpaid bills → receipt print/WhatsApp. `PAY-01`, `PAY-05`

## W12. Pay a supplier (Admin)
Suppliers → supplier → "Pay" → amount, mode → applied to oldest unpaid purchases. `PAY-02`

## W13. Stock adjustment (Admin)
Products → product → "Adjust stock" → + or − qty → reason (damaged, lost, found, count correction). `STK-03`

## W14. Record an expense (Admin)
Expenses → New → date, category, amount, mode, note (optional GST). `EXP-01`, `EXP-02`

## W15. End of day (Admin)
Reports → Day summary: sales, returns, money received by mode, expenses, expected cash in drawer. Compare with actual cash. `RPT-07`

## W16. Check profit and reports (Admin)
Dashboard shows profit for today/month. Reports → Profit & loss for any period; sales, purchases, stock, outstanding,
expenses, GST summary → view, Excel or PDF. `DSH-01`, `RPT-01…08`

## W17. Add a billing staff user (Admin)
Settings → Users → Add: name, email/username, temporary password → staff logs in and changes password.
Deactivate when they leave (their history stays). `USR-02`, `USR-03`

## Common behaviour
- Double click / network retry never creates a duplicate bill or payment.
- Session timeout → login again; the current POS cart is kept in the browser.
- Clear error messages next to the field; the server re-checks everything.
