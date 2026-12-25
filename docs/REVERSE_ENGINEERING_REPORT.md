# Reverse Engineering Report — Ezo Books (public sources)

Phase 1 · Research date: 2026-12-25 · Author: Claude Code (for Yaana Creations)

## 1. Scope and method
- **Target:** https://store.ezobooks.in/ (the only approved reference).
- **No account, no login, no paid access.** Nothing behind authentication was accessed.
- **Tools used:** Claude's built-in browser (page text, accessibility tree, screenshots of public product images),
  in-page `fetch` of public Shopify endpoints (`/products.json`, `/sitemap*.xml`), and a read-only string scan of the
  publicly served web-app bundle at the login page.
- **REA was not used in Phase 1** (Node too old at the time); it was installed and used in Phase 1.1 — see §7.
- We did **not** de-obfuscate, copy or store Ezo's code. Only plain identifier names visible in the delivered file
  were listed as feature evidence.

## 2. What store.ezobooks.in actually is
| Finding | Label | Evidence |
|---|---|---|
| A **Shopify storefront** that sells hardware + software subscriptions — not the software itself | Verified | Footer "Powered by Shopify"; `/products.json` works; https://store.ezobooks.in/ |
| Products: Bada & Chota billing machines (thermal printer + software), Billing & Accounting App subscription, AI marketing app ("Dhanda"), staff-access add-on, extra-profile add-on, 2-inch (58 mm) thermal paper rolls | Verified | https://store.ezobooks.in/products.json |
| The software itself is an **Android app** (`in.co.ezo` on Play Store) and a **web app** at `app.ezobooks.in` → redirects to `app.ezoapps.com` ("Ezo Admin") | Verified | Header links "Download App", "Ezo App Login" |
| Web app login = mobile number + OTP (and Google sign-in script loaded) | Verified | https://app.ezoapps.com/sign-in-with-gmail (page text "Mobile Number … GET OTP") |
| Web app is an Angular 14 PWA (web manifest), heavily obfuscated bundle (~18 MB) | Verified | `ng-version="14.2.8"`, `manifest.webmanifest`, obfuscated `main.*.js` |
| Web app stores data locally in the browser (IndexedDB) with an initial data fetch → **offline-first, syncs with server** | Inferred | Bundle identifiers `IndexedDB`, `FetchInitialDataPage`, `IdbxErrorPage`, `*Dao` classes, `PurgeLogDao` |

### Pricing (public, 2026-12-25; for context only)
| Product | Price (INR, sale) |
|---|---|
| Billing & Accounting App | 1 yr 4,999 · 3 yr 10,999 · Lifetime 19,999 |
| Extra Profile (another business) | 1 yr 3,999 · 2 yr 6,999 · 3 yr 9,999 |
| 1 Staff Access | 1 yr 1,499 |
| Bada / Chota machine + software | from 7,999 (1 yr) to 23,999 (lifetime) |
| Machine only | 2,999 |

→ Business model insight (Inferred): licence per business **profile**, staff seats sold separately, hardware bundled.
This maps cleanly to a multi-tenant design (business = tenant, staff = users with roles).

## 3. Marketing-claimed features (Verified as *claims* on the public site)
Source: home page text https://store.ezobooks.in/ and https://store.ezobooks.in/pages/ezo-billing-machine
- Professional bills & **GST invoices**; customisable bills.
- **Custom fields** on bills (examples given: Batch Number, PO Number, E-way Bill, Ticket Number).
- UPI, bank details, terms & conditions printed on bills.
- Share via **WhatsApp** or print **A4, A5, 3-inch (thermal)** formats.
- Bill templates incl. "Modern GST" and "Tally"-style templates.
- Inventory: current stock, low stock, **fast-moving stock**, from anywhere.
- **Bulk edit** of item prices/info.
- **Barcode** generation/printing, discount shown on barcode label.
- Upsell / cross-sell suggestions.
- "Book Demo" via WhatsApp.

From product images (EZO_APP_-_3.png, Bada_Billing_Machine_-_3.png on cdn.shopify.com):
- Superfast billing, Easy inventory, Loyalty program, Customer management,
  **Udhari (credit) management**, Multiple device, Festival greetings, **Regional-language printing**.
- App home shows "Today's overview" (Sale / Money-in totals), recent transactions with payment-mode chips
  (Cash / UPI/Bank / Cheque), a primary "+ Sale / Invoice" button, and a restaurant-style item grid with images.
- Target segments: food business, fashion, retail, services, wholesale.

Customer reviews (product pages) mention customer & supplier management, sales reports, logo on bill, custom
tax & discount, barcode billing mode. Reviews are **unverified user claims** — used only as weak signals.

## 4. Module inventory from the public web-app bundle (Inferred)
Plain class/page names visible in https://app.ezoapps.com/main.ed3a8636630d6e64.js (served to anyone opening the login page).
Names prove a screen/data store *exists in code*; they do not prove its behaviour.

| Area | Screens (`*Page`) | Local data stores (`*Dao`) |
|---|---|---|
| Dashboard | DashboardPage | — |
| Sales | SalePage, SaleFormPage, BillViewPage, SaleReturnPage/FormPage, BillViewSaleReturnPage | SaleDao, SaleReturnDao |
| Estimates | EstimatePage, EstimateFormPage, BillViewEstimatePage | EstimateDao |
| Purchases | PurchasePage, PurchaseFormPage, PurchaseReturnPage/FormPage, bill views, RawMaterialPurchaseBulkEditPage | PurchaseDao, PurchaseReturnDao |
| Payments | MoneyInPage, MoneyOutPage + bill views | MoneyInDao, MoneyOutDao |
| Expenses | ExpensePage, ExpenseFormPage, BillViewExpensePage | ExpenseDao |
| Parties | PartyPage, PartyFormPage, PartyTransactionPage | PartyDao, PartyCategoryDao, PartyItemPriceMapDao, MonthWisePartyCreditDao |
| Items | ItemPage, ItemFormPage, ItemBulkEditPage, ItemTransactionPage, CategoriesPage, BarcodePrintPage | ItemDao, ItemCategoryDao, ItemUnitDao, ItemStockAdjustDao, MonthWiseItemStockDao |
| Restaurant | KotPage, OrderPage; ingredients (IngredientPage/Form/BulkAdd/Transaction) | KotDao |
| Reports | ReportsPage, LedgerLoadingPage | — |
| Admin | ProfilePage/FormPage (business profile), StaffPage/FormPage, settings, SupportPage, NoAccessPage | ProfileDao, LicenceDao, CutOffDayDao, ImageDao |
| Marketing | WhatappBulkMsgPage (bulk WhatsApp), GoogleMybusinessPage | — |
| Other UI | speech-to-text input, date-range picker, bulk delete for sales/returns/money-out, "non-premium" upsell modal | — |

Keyword signals in the same file (counts are noisy; presence only): CGST, SGST, IGST, Cess, HSN, GSTR1, TCS, TDS,
MRP, expiry, wholesale, UPI, cheque, roundOff, dueDate, barcode, thermal, KOT, jsPDF/html2canvas (client-side PDF),
Hindi/Marathi/Tamil.

Key takeaways:
- **Party-wise item price** (`PartyItemPriceMap`) — special prices per customer.
- **Month-wise stock and party-credit snapshots** — pre-aggregated balances for fast reports.
- **Cut-off day** — likely day-closing / period lock (Not Verified).
- **No evidence** in public sources of: journal entries, chart of accounts, balance sheet, bank reconciliation,
  sales/purchase orders, credit/debit-note naming, e-invoice (IRN) or e-way bill generation (only an e-way *field*).

## 5. UI / UX observations (public)
- Mobile-first, large item tiles with photos for food businesses; bottom tab navigation; one prominent primary action.
- Purple/violet brand palette, rounded cards. **We will not reuse their colours or layout as-is.**
- Storefront uses Hinglish copy ("Dukaandars", "Udhari") — the target user is a small Indian shopkeeper.
- Hardware: "mobile-operated" thermal printers sold with 58 mm (2-inch) paper rolls (Verified); connection type
  (Bluetooth/USB) is Not Verified. The site also markets a "3-inch" print format.

## 6. Limitations (no dashboard access)
| Cannot confirm | Why it matters | Mitigation |
|---|---|---|
| Exact invoice layout, fields, tax maths, round-off rules | Core of billing | Build from Indian GST rules (Rule 46, CGST Rules 2017 — tax invoice contents) + accountant review |
| Report list and formats (GSTR-1/3B structure) | Compliance | Follow GSTN offline-tool JSON/Excel formats, verify with a CA |
| Roles/permissions model for staff | Security | Design our own RBAC |
| Sync/offline conflict handling | Architecture | Decide our own (see DECISIONS D-005) |
| Printer protocol (ESC/POS over Bluetooth/USB) | POS printing | Use browser print + optional Web Bluetooth/WebUSB ESC/POS later |
| Accounting depth (journals, P&L, balance sheet) | Accounting module | Implement double-entry ourselves |

Options to close gaps (owner decision): buy one 1-year app subscription for hands-on review; or ask an existing Ezo
user for a screen-share demo; or book the free WhatsApp demo. All are optional — the MVP can be built without them.

## 7. Phase 1.1 update — REA investigation and comparison
Full details: `REA_INVESTIGATION_REPORT.md`; sources: `RESEARCH_SOURCES.md`.

| Category | Findings |
|---|---|
| Previously discovered (Phase 1) | Shopify store; product catalogue & pricing; marketing feature claims; app is Angular 14 PWA with OTP login; ~55 screens and ~23 local data stores by name (§4) |
| Newly discovered (Phase 1.1) | No backend API calls before login; ~16 lazy-loaded feature chunks; Sentry error monitoring; startup licence check; IndexedDB `ezo_dbx_1` created pre-login; backend host `db.ezoapps.com` (`/kappa/…`); route guard redirects deep links; Google sign-in alongside mobile OTP; login controls disabled until enabled by app logic; PWA manifest details; login responsive at 390 px; store's third-party stack (GoKwik, Shiprocket, Vitals …); Ezo T&C restrict automated access |
| Additional technical evidence | Request lists, accessibility trees and screenshots per step (REA evidence bundles) |
| Confirmed (now stronger) | Offline-first local DB (was Inferred → Verified that a local DB exists); subscription/licence gating (log line); OTP login (T&C + UI) |
| Still inferred | Module boundaries per lazy chunk; sync model; meaning of `CutOffDay`; Ionicons/Ionic usage |
| Unverified (needs login) | Invoice fields & tax maths, print/share output, report list & formats, staff permissions, sync API, accounting depth |
| REA limits | Obfuscated bundle → 0 routes/endpoints recoverable statically; REA does not execute code; nothing behind login |
| Recommended for Yaana (new) | Code-split modules; error monitoring (e.g. Sentry); subscription/licence check hook (for later SaaS); route guard middleware; Google sign-in as an optional v1.1 login; PWA installability (manifest) in MVP; offline remains post-MVP (D-005) |

## 8. REA status and how it would have helped
- Package reviewed: `rea-agents@7.2.0`, MIT, maintainer `morluto`, repo link matches github.com/morluto/rea, no
  `postinstall` script in its own package (native deps such as Frida pull prebuilt binaries).
- First dry run refused (Node 24.12.0 too old). After the owner approved, Node was upgraded to 24.22.3 and REA was
  installed project-only (see DECISIONS D-008). It was not used for this Phase 1 report.
- For a website, REA attaches to a Chrome started with `--remote-debugging-port=9222` and records network traffic,
  scripts and page structure during a time window. For a logged-out Shopify storefront that adds little beyond what
  was gathered above; it would be most useful later on a *licensed, logged-in* session (if the owner buys one).
