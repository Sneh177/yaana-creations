# Phase 6 Plan — Foundation hardening (6.0) and core features with parallel agents

_2026-12-25 · Status: **Approved by the owner (revision 3, after Swarm QA review R1–R13, S1–S4 and recheck C1–C5).** 6.0 done (§1f; H7 gaps found by QA fixed in migration `20261225130000_history_protection_fix`). The owner then moved ownership and approved building 6.1–7 in one go (D-033): §3 below is replaced by `TEAM_PLAN.md`._
Findings come from the independent Phase 5 QA review by the Swarm session. Labels: **MEASURED** = seen happening, **CODE** = confirmed
by reading code, **PLAUSIBLE** = depends on something not yet tested.
Rules: the two applied migrations are never edited (database changes are new migrations); agents never commit or push (the owner
manages Git); no AWS resources; MVP scope unchanged (D-029).

## 0. Before 6.0 — owner decision needed (R3, S4)
All of Phase 5 is still uncommitted. **Recommended: the owner makes a local Phase 5 commit before 6.0 starts.** Reasons: parallel
agents need git worktrees, and worktrees start from a commit (§3); QA needs the Phase 5 state to prove each fix fails before and passes
after; and it is the clean way back if 6.0 goes wrong. The owner decides and makes the commit; no agent commits.

---

## 1. Phase 6.0 — Foundation hardening (before any business module)
Done by the **integration lead alone** (nearly every item touches shared files). Each item has a test that **fails on the Phase 5
code and passes after the fix**; the Swarm session retests each independently.

| # | Problem (status) | Fix | Proof (test) |
|---|---|---|---|
| H1 | **Parallel logins beat the limit** (MEASURED): failures are counted before the slow password check and written after it; 30 parallel wrong guesses → 27 checked. | Write the attempt row first (state *pending*) and commit it; count including it; refuse over the limit **before** scrypt and mark that row *refused* (refused rows never count, R6); afterwards mark *failed* or *success*. No lock or transaction held during scrypt (pool of 3). `LoginAttempt` gets a `result` column (new migration). | 30 parallel wrong tries for one username **from one IP** → at most **5** reach scrypt. **From 30 IPs** → at most **20** (per-username limit). Both counted by an instrumented verify call (R4). **Sequential tries** → exactly 5 reach scrypt and the 6th is refused; a **correct password under the limit still signs in** (so "refuse everything" cannot pass, C5). |
| H2 | **Anyone can lock out "admin"** (CODE): 5 wrong tries from anywhere lock it 15 min, repeatable; a success does not reset the count; SEC-04 said 5/IP, code used 20. | Limits per D-031 (below). **A successful sign-in resets only the username-based counts, never the per-IP count** (R5). **No trusted IP known** (local today; Amplify until confirmed in Phase 9): use only the per-username limit — no shared "unknown IP" bucket that one stranger could fill (R6). Client IP only from a header the platform is confirmed to set; never the first `X-Forwarded-For` value by default. | Attacker IP locked while owner from another IP signs in; success clears username counts but not the IP count (valid user cannot launder guesses); refused tries do not extend the lock; forged `X-Forwarded-For` ignored; no-trusted-IP mode uses the 20/username rule. **Local: PASS possible. AWS: NOT VERIFIED until Phase 9.** |
| H3 | **Self-test refuses the real Admin** (MEASURED): compares `Origin` with Next's own hostname; `127.0.0.1` gets 403; `Origin: null` → 500. | Shared `sameOrigin(request)` helper: `Origin` host must equal the request `Host` header (`x-forwarded-host` only if the platform is confirmed to set it); parse errors → 403; **missing `Origin` on a POST → 403** (S2). Used on every POST route (SEC-09). | Same host accepted; other site 403; `null` 403 (not 500); missing Origin 403; the Staff e2e call sends a **valid** Origin so its 403 proves the permission check, not the origin check (S2); a test fails if the origin check is removed. |
| H4 | **Public health check wakes the database** (CODE; hours estimated): a monitor every < 5 min would use the ~200 free hours in ~8 days. | `/api/health` answers "app up" with **no database call**; database status only on the Admin dashboard/route. Update the e2e test and `playwright.config.ts` (it waits on this URL). | Database stopped → `/api/health` still 200; Admin DB status reports down. |
| H5 | **Backup check compares counts only** (MEASURED): an invoice total changed by ₹1 still passed. | Per table: row count **plus** `md5(string_agg(t::text,'|' ORDER BY t::text))`; plus a schema-only dump comparison with PostgreSQL 18's random `\restrict`/`\unrestrict` lines removed (S1); strip `\r` (Windows); fail on any query error or missing table. Tables that change while the app runs (`Session`, `LoginAttempt`) are compared by count only and named in the output; the message says live writes during a check cause differences (S1). Drill data: paise, 3-decimal quantities, Gujarati and ₹ text, a logo, a return, a cancelled bill, nulls, JSON. | Self-test: identical → pass; one value changed → **fail**; one row added → fail; schema changed → fail; two dumps of the same DB → pass (proves `\restrict` handling). |
| H6 | **Every page reads the shop logo and password hash** (CODE): `include: { business: true }`. Not sent to the browser. | `select` only the needed user fields plus business `name`, `staffCanEditPrice`, `sessionIdleMinutes`. | Session result has no `logo` or `passwordHash` key. |
| H7 | **History can be edited** (CODE) — see the **migration spec in §1a** (triggers, CHECK rules, foreign keys, indexes). | New migration `…_history_protection`. | Per rule in §1a: each forbidden change refused; each allowed negative accepted; all existing tests pass (after updating `tests/integration/db.test.ts:48-50`, which creates numbered invoices in HELD status — R9). |
| H8 | **Phone and keyboard gaps** (CODE): 14 px inputs (16 px on phones); sidebar focus ring 2.54:1 (needs 3:1); phone menu no Esc / no focus handling / page behind reachable; buttons 36 px, show-password 32 px (40 px on touch). | `text-md md:text-base` on fields; `brand-300` focus ring on the sidebar; phone menu as a native `<dialog>` (as `overlays.tsx`); 40 px touch targets. B + Seal look unchanged. | Phone-size e2e: Esc closes the menu and focus returns to the button; Tab stays inside; input font ≥ 16 px; buttons ≥ 40 px. |
| H9 | **No supported first-Admin setup or recovery on a live site** (CODE). | See **§1b**. | See §1b. |

### 1a. H7 migration spec (R7, R8, R9, S3)
**Append-only tables** — `BEFORE UPDATE OR DELETE` row trigger raises an error on: `StockMovement`, `LedgerEntry`, **`Journal`** (its
date and `isReversal` move profit between months, R7), `AuditLog`. `TRUNCATE` (test wipe) is not blocked; the app role owns the
tables, so this stops mistakes, not a hostile owner.

**Final documents** (S3, C1) — triggers on `InvoiceLine`, `SalesReturnLine`, `PurchaseLine`, `PurchaseReturnLine` once the parent
is final (invoices: not HELD; returns and purchases are final from creation):
- refuse **UPDATE** of quantity, price, discount, tax, taxable and cost columns (`returnedQty` stays updatable);
- refuse **DELETE** of a line;
- refuse **INSERT** into an already-final document unless it happens in the same transaction that finalises it. If that proves awkward
  in a trigger, the service enforces INSERT and the plan says so; UPDATE/DELETE stay in the database either way.
- **Order when finalising a held bill:** write the lines first, then set the invoice to FINAL.

**Final headers** (C1) — triggers on `Invoice`, `Purchase`, `SalesReturn`, `PurchaseReturn`: once not HELD, the only allowed changes are
FINAL → CANCELLED with its cancel fields (`cancelledAt`, `cancelledById`, `cancelReason`), `amountPaid`, `amountReturned`, `shareToken`
and `updatedAt`. Date, totals, party and status back to HELD are refused (HELD would unlock the lines). Held bills stay fully changeable.

**Foreign keys** (R8) — replace `ON DELETE SET NULL` with `ON DELETE RESTRICT` (and `onDelete: Restrict` in `schema.prisma`) on:
`AuditLog.userId`, `LedgerEntry.partyId`, `Invoice.partyId`, `Payment.partyId`, `Payment.invoiceId`, `Payment.purchaseId`,
`PaymentAllocation.invoiceId`, `PaymentAllocation.purchaseId`. Add missing keys (RESTRICT): `createdById`, `cancelledById` on
documents, `Payment.salesReturnId`, `Payment.purchaseReturnId`. (`Product.categoryId` stays SET NULL: deleting a category must not block.)

**CHECK rules** (R9) — written out because some negatives are valid:
| Column | Rule |
|---|---|
| `Invoice` | `status IN ('FINAL','CANCELLED')` ⇒ `number`, `seq`, `fyCode` all NOT NULL; `status = 'HELD'` ⇒ all three NULL; `cancelledAt` NOT NULL ⇔ `status = 'CANCELLED'` |
| `SalesReturn`, `Purchase`, `PurchaseReturn` | already numbered NOT NULL (created final; no HELD state) — no extra rule; `Purchase.cancelledAt` NOT NULL ⇔ `status = 'CANCELLED'` |
| Line `qty` (invoice, return, purchase) | `> 0` |
| Line prices, `taxable`, tax amounts, `unitCost`, `costTotal`, payment `amount`, expense `amount` | `>= 0` |
| `Product.salePrice`, `purchasePrice`, `avgCost` | `>= 0` |
| `InvoiceLine.returnedQty`, `PurchaseLine.returnedQty` | `>= 0 AND <= qty` |
| **Allowed negative (no sign check):** `StockMovement.qtyChange`, `valueChange`, `qtyAfter`; `StockAdjustment.qtyChange`; `Product.stockQty` (negative stock is allowed/warned per setting); all `roundOff` columns | — |

**Indexes** — `LedgerEntry.journalId`, `InvoiceLine.productId`, `SalesReturn.invoiceId`, `SalesReturnLine.salesReturnId`,
`SalesReturnLine.invoiceLineId`, `PaymentAllocation.paymentId`, `Payment.invoiceId`.
**RLS** on any new table and the L9 checklist (enable RLS, revoke `anon`/`authenticated`).

### 1b. H9 first-Admin setup and recovery (R10)
| | Setup | Recovery |
|---|---|---|
| Enabled by | `SETUP_TOKEN` in the server environment | `ADMIN_RECOVERY_TOKEN` in the server environment |
| Page when variable unset | 404 | 404 |
| Allowed when | **no user exists** | an **active Admin** exists |
| Token rules (both) | ≥ 32 characters — if shorter, the app keeps running, that page returns 404 and a clear warning is logged (without the token) (C2); compared in constant time; sent in the **form body, never the URL**; attempt limit (5 per IP / 15 min, plus 20 total); the used token's SHA-256 is stored **in the audit row that setup/recovery already writes** (append-only after §1a; no new table, C3), so it works **once** — after use the page is 404 even if the variable is still set | same |
| Does | one transaction with an advisory lock: check no user → create Business + Admin (`passwordProblem()`) | set a new password (`passwordProblem()`), **revoke all that Admin's sessions** (SEC-03) |
| Audit | logged | logged |
| `src/proxy.ts` | lets signed-out `/setup` through | lets signed-out `/recover` through |
| Tests | two parallel setups → exactly one Admin; wrong/short/missing token refused; token in URL ignored; after use → 404; weak password refused; variable unset → 404 | inactive Admin refused; sessions revoked; second use → 404; attempt limit; audit row written |
The sign-in hint for a lone Admin changes from "Ask your shop Admin" to pointing to recovery. Email reset (USR-03) stays later.

### 1c. Small items in 6.0 (cheap; protect data or the parallel work)
L1 seed refuses non-local hosts · L2 test database name must end in `_test` · L5 `SESSION_COOKIE_SECURE=false` ignored in production ·
L6 over-long `next` dropped · L7 `updateMany` for `lastSeenAt` · L9 RLS/revoke checklist · L10 unique scratch-table name · L12 database
password via `PGPASSWORD` · L13 signed-out API calls get 401 · L15 closed. Also: "built in Phase N" labels in `nav.ts` follow D-029.

### 1d. D-031 login limits (accepted by the owner)
| Limit | Proposed | Reset by a successful sign-in? |
|---|---|---|
| Wrong passwords per **username + IP** | 5 in 15 min | Yes |
| Wrong passwords per **username** (any IP) | 20 in 15 min | Yes |
| Wrong passwords per **IP** (any username) | 30 in 15 min | **No** (R5) |
| No trusted IP known | only the per-username limit (20) | Yes |
Refused attempts are stored as *refused* and never counted. Trade-off: lower numbers stop guessing sooner but make deliberate
lockout easier; reviewed again in Phase 8.

### 1e. 6.0 order, size, done
H6 → H1/H2 → H3 → H4 → H7 → H9 → H8 → H5 → §1c. About 2–3 working sessions.
Done when every test above fails on Phase 5 code and passes now; full regression (unit, integration, browser, build, clean-copy build,
restore drill) passes; Swarm retest passes; owner approves. H2's Amplify behaviour stays NOT VERIFIED until Phase 9.

### 1f. 6.0 as built (2026-12-25, waiting for Swarm QA) — tests and differences from the plan
| Item | Where | Proof (tests) |
|---|---|---|
| H1 | `auth-service.ts` `startAttempt`: attempt row + counts in one short transaction with a per-username advisory lock; scrypt outside it | `auth.test.ts` "sign-in limits": 30 parallel / one IP ≤ 5 checks; 30 IPs ≤ 20; sequential 5 then refused; right password under the limit signs in |
| H2 | D-031 limits; success clears username counts (by attempt order), never the IP count; `client-ip.ts` reads only `TRUSTED_IP_HEADER` | owner signs in while attacker IP refused; another user's success does not clear the victim's or the IP count; refused tries do not extend the lock; no-IP mode = 20/username; `client-ip.test.ts` forged `X-Forwarded-For` ignored |
| H3 | `src/server/http.ts` `sameOrigin()` (Host header; `X-Forwarded-Host` only with `TRUST_FORWARDED_HOST=true`) | `same-origin.test.ts`; e2e: evil / `null` / missing Origin → 403, own Origin → 200; Staff call sends a valid Origin → 403 = permission check |
| H4 | `/api/health` has no database import; dashboard uses `dbStatus()` ("Not reachable" instead of crashing) | `health.test.ts` (dead DATABASE_URL → 200; no db import); `db.test.ts` dbStatus down; e2e |
| H5 | `scripts/restore-compare.mjs` (count + md5 of all rows per table; schema dump without `\restrict`, comments, `\r`); `Session`/`LoginAttempt` count only | `restore-check.test.ts`: identical pass; +1 paisa fail (also behind disabled triggers); added row fail; schema change fail; two dumps equal |
| H6 | `USER_SELECT` in `auth-service.ts` | `auth.test.ts` "never returns the password hash or the shop logo" |
| H7 | migration `20261225120000_history_protection` (+ `schema.prisma`) | `history.test.ts` (16 tests) |
| H8 | inputs `text-md md:text-base`; buttons/icon buttons 40 px below 768 px; `.on-dark` gold focus ring; phone menu = native `<dialog>` | e2e @phone: Esc closes, focus back on the menu button, Tab never reaches the page behind; 16 px inputs; 40 px targets; `contrast.test.ts` |
| H9 | `setup-service.ts`, `/setup`, `/recover`, proxy lets both through | `setup.test.ts` (10 tests); e2e: both 404 with codes unset, code in URL ignored; `setup-pages.test.ts` |
| L1 L2 L5 L6 nav | seed host guard; `tests/test-db-guard.ts`; `cookie.ts`; `safeNext` ≤ 200; `nav.ts` phases | `small-fixes.test.ts` |
| L7 L10 L12 L13 | `updateMany` for lastSeenAt; unique scratch table; `PGPASSWORD` in backup/restore; proxy 401 JSON for `/api/*` | `db.test.ts` parallel self-tests; e2e 401 |

**Differences from the plan (for QA):**
1. **INSERT into a final document is enforced by the database trigger**, not the service: a new line is accepted only if the parent
   row was written in the same transaction (`xmin = pg_current_xact_id()`). Invoices: write lines while HELD, then set FINAL.
   Known gap: a later transaction that itself updates the parent header (e.g. `amountPaid`) could add a line in that same
   transaction; services never do this — UPDATE/DELETE of lines stay fully blocked.
2. `SalesReturn.refundedAmount` and `PurchaseReturn.refundReceived` stay updatable (a refund paid later); everything else on
   returns is fixed. Extra CHECKs beyond §1a: `Purchase.status <> 'HELD'`, line `discountAmount`, `billDiscountShare`,
   `lineTotal` ≥ 0, `Expense.gstAmount` ≥ 0, `PaymentAllocation.amount` ≥ 0.
3. Setup/recovery attempt limits reuse the sign-in counter (`LoginAttempt` identifiers `setup!code` / `recover!code`).
4. Touch targets: 40 px by screen width (< 768 px), not by pointer type.
5. A native modal dialog lets Tab leave to the browser's own toolbar; the test checks focus never reaches the page behind.
6. The migration was generated with `prisma migrate diff` from the up-to-date dev database (`migrate dev --create-only` refuses
   non-interactive shells). It would fail on a database holding numbered HELD invoices; none exist (billing not built). The old
   local test database had such rows from the previous test and was reset.
7. New optional env: `SETUP_TOKEN`, `ADMIN_RECOVERY_TOKEN`, `TRUSTED_IP_HEADER`, `TRUST_FORWARDED_HOST` (`.env.example`).
8. L9 checklist: written in the migration and here — every new table gets `ENABLE ROW LEVEL SECURITY` and
   `REVOKE ALL … FROM anon, authenticated` (the revoke test stays Phase 8).

---

## 2. Low-priority findings — backlog with priority
| # | Finding | Priority | When |
|---|---|---|---|
| L1 | Seed has no production guard (would reset admin/staff passwords on a live database) | High (cheap) | 6.0 |
| L2 | Test setup compares URL text only (`localhost` vs `127.0.0.1` could wipe dev data) | High (cheap; needed for parallel agents) | 6.0 |
| L3 | scrypt cost N=2^15, p=1 — check current OWASP guidance, raise if needed (stored per hash) | Medium | Phase 8 |
| L4 | Production CSP allows inline scripts — accept or move to nonces | Medium | Phase 8 |
| L5 | `SESSION_COOKIE_SECURE=false` would be honoured in production | Medium (cheap) | 6.0 |
| L6 | `next` over 200 characters makes sign-in fail silently | Low (cheap) | 6.0 |
| L7 | `session.update` can throw if sign-out deletes the row at that moment | Low (cheap) | 6.0 |
| L8 | Old `LoginAttempt`/`Session` rows never removed (1 GB limit on Basic) | Medium | Phase 8 |
| L9 | New tables need RLS and revokes by hand; test checks RLS, not revokes | Medium | 6.0 checklist; test Phase 8 |
| L10 | Self-test: fixed scratch-table name; pool of 3 limits real parallelism; checks the RLS flag, not real outside access | Low | name 6.0; rest Phase 9 |
| L11 | Some Prisma error messages include query values → could log customer data (PLAUSIBLE) | Medium | Phase 8 |
| L12 | Database password visible in the process list during backup/restore | Low (cheap) | 6.0 |
| L13 | Signed-out API calls get a 307 redirect instead of 401 | Low (cheap) | 6.0 |
| L14 | Two `<h1>` per page; Dialog not linked to its title | Low | Phase 8 |
| L15 | `pg` thought unused — **closed** (integration test uses it) | Closed | — |

Test gaps: parallel logins / IP / header parsing (6.0 H1–H2); origin check (H3); e2e against `next start` for CSP, HSTS, Secure cookies
(Phase 8); repeated e2e runs locking staff (fixed by H2 + per-run users). **Phase 9 (AWS):** `X-Forwarded-For` handling, origin on the
public domain, token refresh after 1 h, cold start.

---

## 3. Phase 6 feature work with parallel agents

### 3.1 How it really runs (R1, R2)
"Claude Agent Teams" is a CLI feature, not available in this Desktop session. Phase 6 runs as **separate Claude Code sessions** (or
background agents started by the lead), coordinated by the lead through messages. Because a second `next dev` in the same folder
refuses to start (MEASURED on Next 16.5.3), and agents would break each other's `.next` and `src/generated`, **each parallel agent
works in its own git worktree** (needs the Phase 5 commit, §0), with its own `node_modules`, generated client, test database and port.
The lead integrates by reviewing each worktree's diff and applying it to the main folder; the owner commits.

### 3.2 Team
| Role | Who | Owns (only this role edits) |
|---|---|---|
| **Integration lead** | Main session (this one) | `prisma/schema.prisma`, **every new migration**, `prisma/seed.ts`; shared code: `src/server/db.ts`, `src/server/auth/**`, `src/server/errors.ts`, `src/server/services/numbering.ts`, `src/server/services/ledger/**`, `src/lib/**` (money, GST, safe-next), `src/components/ui/**`, `src/components/shell/**`, `src/app/layout.tsx`, `src/app/(app)/layout.tsx`, `src/proxy.ts`; config: `package.json`, lockfile, `next.config.ts`, `tsconfig.json`, test configs; shared docs. Merges and runs the full suite. |
| **Agent A — Products & stock** (6.2) | separate session, own worktree | `src/app/(app)/products/**`, `…/stock/**`, `src/server/services/products/**`, `…/stock-view.ts`, their tests |
| **Agent B — Settings, users, customers & suppliers** (6.1, 6.3) | separate session, own worktree | `src/app/(app)/{settings,users,customers,suppliers}/**`, `src/server/services/{settings,users,parties}.ts`, their tests |
| **Agent C — POS, invoices & returns** (6.4), then **purchases, payments & expenses** (6.5) | separate session, own worktree | `src/app/(app)/{pos,invoices,purchases,payments,expenses}/**`, `src/server/services/{billing,returns,purchases,payments,expenses}.ts`, their tests |
| **QA reviewer** | Swarm session | Read-only review; independent retest of each step (fails on old code, passes on new). |

### 3.3 Rules that stop agents overwriting each other
1. **One writer per file.** A module agent edits only its own paths. A schema field, shared component, permission or package is a
   **request to the lead**; the lead makes it and tells all agents.
2. **Schema and migrations: lead only.** Agents never run `prisma migrate dev`. The lead batches requests into one new migration per
   step, applies it, and announces it; agents pull it into their worktree. Applied migrations are never edited.
3. **No commits, merges or pushes by agents.** The owner commits each integrated step.
4. **Own worktree, test database and port per agent:** `yaana_a_test` / `yaana_b_test` / `yaana_c_test` (names must end in `_test`,
   L2), ports 3001/3002/3003; the lead keeps the main folder, 3000 and `yaana_dev`.
5. **Shared services are built first by the lead and frozen** after QA checks them (§3.5).
6. Every action uses `authorize()` and `businessId`; cost, stock value, profit and margin are left out of Staff replies on the server
   (new `cost.view` permission, D-028).

### 3.4 Integration order and migrations
| Step | Who | Migration (lead) | Depends on | Parallel with |
|---|---|---|---|---|
| 0 | Owner | — | Phase 5 commit (§0) | — |
| 6.0 Hardening | Lead | `history_protection` (§1a) + `LoginAttempt.result` | step 0 | — |
| Shared services | Lead | `phase6_core`: `Product.mrp` (optional, ≥ 0), **`SalesReturn.roundOff`** (default 0, R11), index `SalesReturn(businessId,date)` (the other plan indexes are created once, in `history_protection`, C4), any fields A/B request; **`cost.view` permission** (R11) | 6.0 | — |
| 6.1 + 6.3 | B | via lead | shared services | 6.2 |
| 6.2 | A | via lead | shared services | 6.1, 6.3 |
| 6.4 | C | via lead | 6.2 products, 6.3 customers, numbering, ledger, GST helper | A/B fix-ups |
| 6.5 | C (or A when free) | via lead | ledger, 6.3 suppliers | 6.4 if a second agent takes it |
| Integration + full regression after each step | Lead | — | each step | — |
| Independent retest | QA | — | lead's "ready" note | — |

### 3.5 Shared services built first (R12, R13)
- **Money and GST helper** (`src/lib/gst.ts`) — GST split, inclusive/exclusive, discount sharing, round-off, exactly as
  PRICING_ANALYTICS_PLAN §2. Needed by 6.4, so it is a Phase 6 gate, not Phase 7.
- **Stock ledger posting** — append movement + update cached stock/average cost in one locked transaction (D-021, D-023).
- **Journal posting** — double-entry, one journal per document, one reversal at most; **reversal dated on the original bill date,
  refund payment dated on the day it is paid** (T21 must be right from 6.4; ledger history cannot be edited later).
- **Numbering** (exists), **audit helper**, **permission `cost.view`**.
- **Before freezing**, the lead writes a short design note with worked numbers for QA to check: the dated reversal vs dated refund, and
  the two cases where stock value and the ledger can drift apart (PRICING_ANALYTICS_PLAN §9 note 9) and how reconciliation shows them.

### 3.6 Test gates per step (R12)
Plan tests T1–T37 are in PRICING_ANALYTICS_PLAN §6; acceptance criteria AC-xx in PRODUCT_REQUIREMENTS §4.
| Step | Must pass before "ready" |
|---|---|
| Shared services | T11, T12, T14, T16; concurrency/locking/idempotency/rollback tests |
| 6.2 Products & stock | T25, T34, T35; **T27** (no cost fields to Staff); T29 |
| 6.1 / 6.3 | permissions; T29 (business isolation); audit rows |
| 6.4 POS & returns | T1–T10, T13, T15, T23, T24, T26, T30–T32, T36; **T21 dated reversal**; **T27**; AC-05/06/07 |
| 6.5 Purchases, payments, expenses | T17, T33; **T27**; T29 |
| Every report or list | T28 (Staff refused), T29 |
| Phase 7 | T18–T22 (reports view), T37 |
Responsibilities: module agent writes and runs its tests on its own test DB and lists the T/AC numbers covered; lead runs the whole
suite + build + clean-copy build + restore drill before "ready"; QA retests independently using the previous commit as the
fail-before baseline (S4); owner approves and commits.

### 3.7 Done for Phase 6
All 6.x steps integrated; all gates green; QA retest passed; docs updated; owner approval. Phase 7 starts only after that.
