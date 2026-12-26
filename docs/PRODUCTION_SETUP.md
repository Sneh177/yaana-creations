# Starting a real shop (clean production database)

The development database on this computer is full of made-up test products and bills. **Never use it, or a backup of it, for the real shop.**
A real shop starts on a new, empty database. Nothing here is done until the owner has approved a hosting provider.

## 1. Prepare the database (once)
1. Create a new, empty PostgreSQL database at the chosen provider (version 17 or 18). Copy the **owner's direct** address (not a "pooled" one) for this step. The owner must be allowed to create database users.
2. In a PowerShell window in the project folder:
   ```powershell
   $env:PRODUCTION_DATABASE_URL = Read-Host "Database address"
   npm run db:production
   ```
   (Read-Host keeps the address out of the command history. Close the window afterwards.)
3. Every line must say `OK`. The command creates the tables, checks the history protection and row-level security, and proves every table is empty.
   It refuses a database that already has data, and it never deletes anything.
4. It also creates a second database user for the website. That user can read and write rows but cannot switch off the history protection, or empty
   or drop a table. Keep the owner's address in a safe place, only for updates and backups. **Never put it in the hosting settings.**

## 2. Create the shop and the first Admin
1. In the hosting settings, set the `DATABASE_URL` and the one-time `SETUP_TOKEN` the command printed. (If the provider has a separate "pooled" address, use its host name with the same user and password.) Do **not** set `SESSION_COOKIE_SECURE`, `SEED_*` or `TEST_*`.
2. Open `https://<site>/setup`, enter the code, the shop name, the state and the first Admin.
3. Remove `SETUP_TOKEN`. The page is closed as soon as a user exists.

## 3. Before the first real bill
- [ ] Settings → Shop: name, address, GST registered or not, GSTIN, logo.
- [ ] Settings → Billing: "prices include GST" (**locked once a product exists**), number prefixes (**fixed after the first bill of the year**), stock below zero, round-off.
- [ ] Settings → Printing: receipt size, UPI ID, bank details, footer. Print one test on each printer, scan the UPI QR and check name and amount without paying.
- [ ] Settings → Money accounts: opening cash and bank balances (entered once, cannot be corrected on screen).
- [ ] Customers and suppliers with their opening balances (same rule).
- [ ] Products, with purchase price and opening stock. For many products use the CSV import.
- [ ] Users: one account per cashier. Each chooses a password at the first sign-in.
- [ ] Accountant has confirmed the GST points in `docs/PROJECT_STATUS.md`.
- [ ] A backup was made **and** restored once: `npm run db:backup`, then `npm run db:restore-check -- backups\<file>.dump`.

Test bills made on the live site stay in its history for good. Practise on the development copy, or start again with a new empty database.

## 4. Updates later
Make a backup, run the update with the owner's address, then publish the new version:
```powershell
$env:PRODUCTION_DATABASE_URL = Read-Host "Database address (owner)"
npm run db:production -- --update
```
