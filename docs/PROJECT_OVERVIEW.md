# Project Overview — Yaana Creations

_Phase 2 (revised) · 2026-12-25 · Status: draft for owner review_

## Vision
Simple, fast, reliable billing and stock software for general retail shops. A cashier scans items and prints a correct
GST (or non-GST) bill in seconds; the owner always knows stock, dues and true profit. **Not an ERP.**

## Who it is for
General retail shops (kirana, clothing, footwear, stationery, gift, electronics accessories, etc.) with one counter or a few,
an owner/manager (**Admin**) and cashiers (**Billing Staff**).

## Principles
1. **Simple screens** — few fields, sensible defaults, POS-first.
2. **Correct numbers** — exact money maths, stock from movements, profit from real costs, audit history; all behind the scenes.
3. **Fast** — barcode scanning, keyboard shortcuts, one-tap payment, auto-print.
4. **Works anywhere** — any modern browser on phone, tablet or PC; installable as an app (PWA).
5. **Ready to grow** — clean architecture so later features don't need a rewrite, but nothing built "just in case".

## MVP scope (20 core features)
Dashboard · Products · Barcode scanning & generation · Barcode label printing · POS billing · GST & non-GST invoices ·
Thermal & A4 printing · PDF download · Basic stock · Purchases · Sales & purchase returns · Customers · Suppliers ·
Payments & outstanding · Expenses · Profit & loss · Basic reports · WhatsApp sharing · Business settings ·
Admin & Billing Staff access. Details: `PRODUCT_REQUIREMENTS.md`.

## Out of scope for now
Everything in `PRODUCT_REQUIREMENTS.md` §7 (SaaS/multi-business, advanced accounting, warehouses, batches, variants,
automated WhatsApp, offline mode, etc.) — listed in `DEVELOPMENT_ROADMAP.md` → Future features.

## Technology (confirmed)
Next.js + TypeScript, PostgreSQL + Prisma. Other libraries chosen in Phase 3 only where needed.

## MVP success measures
- First bill printed within 10 minutes of first run.
- 3-item scanned cash bill in ≤ 20 seconds.
- Tax, stock, balance and profit checks in the test suite match to the paisa.
