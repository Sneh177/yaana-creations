# Security Requirements — Yaana Creations

_Phase 3 · 2026-12-25 · Status: draft for owner review_

## 1. What we protect
Sales, purchase, stock and profit data; customer phone numbers/GSTINs; staff accounts; the integrity of invoices
(numbers, amounts, cancellations).

## 2. Requirements
| ID | Requirement | How |
|---|---|---|
| SEC-01 | HTTPS everywhere | TLS at hosting/reverse proxy; HSTS header |
| SEC-02 | Strong password storage | Node `crypto.scrypt`, random 16-byte salt, stored params; minimum 8 chars, block common passwords list (small built-in list) |
| SEC-03 | Safe sessions | 32-byte random token, `HttpOnly; Secure; SameSite=Lax` cookie, only SHA-256 hash in DB; idle + absolute expiry; rotate on login; revoke all on password change/deactivation |
| SEC-04 | Brute-force protection | 5 failed logins / 15 min per identifier and per IP → 15 min wait; generic error message. **Being revised by D-031** (per username+IP / username / IP limits, resistant to deliberate lockout) in Phase 6.0 |
| SEC-05 | Server-side authorization | `requireUser()` + `can()` in every Server Action and Route Handler; UI hiding is not security |
| SEC-06 | Input validation | Zod schemas at every entry point; money/qty as strings → Decimal; length limits on all text |
| SEC-07 | Injection safety | Prisma parameterised queries; the few raw SQL statements (`FOR UPDATE`, `UPDATE … RETURNING`) use tagged parameters only |
| SEC-08 | XSS protection | React escaping; no `dangerouslySetInnerHTML` with user data; Content-Security-Policy; logos validated as PNG/JPEG/WebP, size ≤ 1 MB, re-served with correct content type |
| SEC-09 | CSRF protection | Next.js Server Action origin checks; Origin check on POST route handlers; SameSite cookies |
| SEC-10 | Clickjacking | `frame-ancestors 'none'` / `X-Frame-Options: DENY` |
| SEC-11 | Secrets | `.env` only (gitignored), `.env.example` committed without values; DB user with least privilege (no superuser) |
| SEC-12 | Audit trail | AuditLog for finalise, cancel, returns, purchases, payments, expenses, stock adjustments, price changes, settings, user changes; append-only from the app |
| SEC-13 | Integrity of financial records | No delete of finalised documents (D-014); cancellations by Admin with reason; DB unique constraints (numbers, idempotency, stock movements, journals) |
| SEC-14 | Share links | 128-bit random tokens (too long to guess, so no own rate limit; the host may add one), revocable, `noindex`; no other data reachable from the link |
| SEC-15 | Logging hygiene | No passwords, tokens, full phone numbers or GSTINs in logs; error reference IDs shown to users |
| SEC-16 | Dependencies | Minimal libraries; `npm audit` and lockfile committed; update monthly |
| SEC-17 | Backups | Nightly `aws amplifygen3 db dump` from the owner's PC, encrypted, synced to the owner's cloud drive; 30 daily + 12 monthly; monthly restore test (HOSTING_AMPLIFY §5) |
| SEC-18 | Privacy | Collect only needed customer data; Admin can export a customer's data; deactivate instead of delete (financial history must be kept) |
| SEC-19 | Camera permission | Requested only when the user taps "Scan with camera"; never stored |
| SEC-20 | Amplify Data API closed | We never use the Data API or ship its keys; every table has RLS enabled with no policies and grants revoked from `anon`/`authenticated`; smoke test proves it can't read data |
| SEC-21 | AWS account safety | Root account with MFA and no access keys; separate IAM user for backups limited to this app's `db dump`; Amplify usage alerts at 50/80/100 %; never deploy with `--allow-destroy` (deletes database and backups) |
| SEC-22 | Database credentials | On Amplify, short-lived signed tokens via `@aws-amplifygen3/db-js` (no stored DB password); TLS required |

## 3. Security testing (Phase 9)
Permission tests for every action (Staff vs Admin), session tests (expiry, revocation), rate-limit tests, attempt to read
another business's records by ID (future-proofing), CSV export injection check (cells starting with `=`, `+`, `-`, `@`
are escaped), OWASP Top 10 review, dependency audit.
