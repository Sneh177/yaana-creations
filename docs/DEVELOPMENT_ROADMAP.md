# Development Roadmap

| Phase | Name | Status |
|---|---|---|
| 0 | Environment setup | Done (approved, committed) |
| 1 / 1.1 | Reverse engineering & research (incl. REA) | Done (approved, committed) |
| 2 | Product requirements | In progress |
| 3 | Technical architecture | — |
| 4 | UI/UX design | — |
| 5 | Application foundation | — |
| 6 | Core modules | — |
| 7 | Accounting & GST | — |
| 8 | Advanced features | — |
| 9 | QA & optimization | — |
| 10 | Deployment | — |

## Next: Phase 2 — Product Requirements (plan)
Deliverables:
1. `docs/PROJECT_OVERVIEW.md` — vision, target users (kirana, clothing, restaurant, wholesale, services), scope.
2. `docs/PRODUCT_REQUIREMENTS.md` — final module list from `FEATURE_MATRIX.md`, MVP vs v1.1 vs Later, acceptance
   criteria per MVP feature (e.g. "invoice total equals sum of line totals + taxes ± round-off, to the paisa").
3. `docs/USER_WORKFLOWS.md` — step-by-step flows: first-time setup, add item, create GST invoice, record partial
   payment, sale return/credit note, purchase bill, stock adjustment, day-end report.
4. Roles & permissions table (Owner, Admin, Accountant, Billing staff, Inventory manager).
5. List of GST/accounting rules to be confirmed by a Chartered Accountant.

Then Phase 3 (architecture, DB schema, API) → Phase 4 (design direction discussion with owner).
