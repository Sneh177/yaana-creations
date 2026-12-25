# REA Investigation Report — Phase 1.1

Date: 2026-12-25 · Tool: REA 7.2.0 (CLI, same engine as the `rea` MCP server) · Browser: Microsoft Edge 159 (headless, isolated profile)

## 1. Goal
Use REA on the two official Ezo web properties to learn more than the first browser-based pass:
- https://store.ezobooks.in/ — Shopify marketing/sales store
- https://app.ezoapps.com/ — the actual billing web app (reached from "Ezo App Login" → `app.ezobooks.in` → redirect)

Rules followed: no login, no OTP request, no protected resource, no private data, no source copied or stored in the repo.

## 2. What was run
| # | REA command | Target | Result | Evidence (gitignored) |
|---|---|---|---|---|
| 1 | `inspect-web-page` (8 s, accessibility, JSON shapes, storage keys, console) | app sign-in page | DOM 804 nodes, 18 scripts, 0 network requests in window (idle page) | `research/ezo-books/raw/app-signin-inspect` |
| 2 | `analyze-web-bundle` (static, 4 GB heap, 240 s/script) | app scripts (18) | **0 routes, 0 endpoints, 0 endpoint candidates**; main 18 MB script hit the deadline; obfuscation hides route strings | `raw/app-bundle-analysis` |
| 3 | `inspect-web-page` across a reload | app | Refused (`target_changed`) — passive capture cannot span navigation | `raw/app-reload-inspect.json` |
| 4 | `capture-browser-scenario` desktop 1366×900: load, wait 8 s, click "GET OTP" with empty form | app | 32 requests captured; click timed out (button disabled) | `raw/app-desktop-scenario` |
| 5 | `capture-browser-scenario` mobile 390×844 | app | Same flow, responsive layout captured | `raw/app-mobile-scenario` |
| 6 | `capture-browser-scenario` desktop: home → app-subscription product page | store | ~650 requests, 27 third-party hosts | `raw/store-scenario` |

Screenshots (`research/screenshots/app-*.png`, `store-*.png`) and step summaries incl. accessibility trees
(`research/ezo-books/rea-scenario-summary.json`) are kept privately, not in the public repository (D-032).
Reproducible inputs: `research/ezo-books/rea-scenarios/`.
Supplementary browser checks (Claude browser pane): deep-link redirect, manifest, IndexedDB names, terms page.

## 3. New findings (app.ezoapps.com)
| Finding | Label | Evidence |
|---|---|---|
| **No backend API call before login.** Page load fetches only static files (runtime, polyfills, main, ~14 lazy chunks, `common`, styles, SVG icons, PWA icons), Google Identity Services, Sentry, Google Play log | Verified | scenario #4/#5 network list |
| Code is split into **~16 lazy-loaded chunks** (numbered `9536.*.js`, `5836.*.js`, …) — Angular lazy feature modules | Verified (chunks) / Inferred (module mapping) | scenario network list |
| Error monitoring with **Sentry** (EU ingest `ingest.de.sentry.io`) | Verified | POST to Sentry envelope endpoint |
| Startup **licence check** runs before login: console `checkFetchAllLicence res => null` | Verified (log) / Inferred (meaning: subscription gating) | console event |
| Local browser database **`ezo_dbx_1`** (IndexedDB) is created even before login → offline-first local store | Verified | `indexedDB.databases()` |
| Backend host family: `db.ezoapps.com` (service path `/kappa/…`), marketing/auth site `ezoapps.com` | Verified (hosts) | terms link `https://db.ezoapps.com/kappa/tnc/redirect` |
| **Route guard**: any deep link (e.g. `/dashboard`) redirects to `/sign-in-with-gmail` when logged out | Verified | browser check |
| Login options: **Sign in with Google** + **mobile number → OTP**; terms checkbox required (`*`) | Verified | accessibility tree + screenshots |
| Mobile number field is `type="number"`; on load the number field, terms checkbox and "Get OTP" are all **disabled**; clicking "Get OTP" with empty form is impossible | Verified (observed state) / Not Verified (exact enabling rule — possibly Google script init or consent) | accessibility tree, timed-out click |
| PWA: manifest name `ezobooks`, `display: standalone`, theme `#1976d2`, maskable icons 72–512 px | Verified | `/manifest.webmanifest` |
| Responsive: same single-column login on 390 px and 1366 px; no layout break | Verified (login page only) | mobile/desktop screenshots |
| UI icon set named like Ionicons (`wifi-outline`, `alert-outline`, `call`, `add`) — online/offline indicator & call-support icons | Inferred | SVG requests |
| Terms: OTP via SMS for verification; registration authorises Ezo to contact the user | Verified | https://ezoapps.com/tnc |

## 4. New findings (store.ezobooks.in)
The store is a standard Shopify theme with plugins; it contains **no billing logic**. Third-party services observed:
GoKwik (checkout / COD), Vitals (reviews, upsell), Shiprocket (shipping), Ecomsend (pop-ups), Instafeed (Instagram feed),
Shopify Forms, AppSolve bundles (BOGO offer), Google Analytics/Ads, Facebook pixel. Useful only as business context
(they sell hardware with doorstep delivery and COD). Shopify Storefront GraphQL (`/api/2026-07/graphql.json`) and
`/products/*.json` confirm the product catalogue already recorded in Phase 1.

## 5. Important limitation — Ezo's Terms & Conditions
Ezo's terms (https://ezoapps.com/tnc, §1(c) and §1(e)) prohibit accessing their resources "through any robotized … means"
and copying/imitating their assets. All our captures (the Phase 1 browser checks and bundle-string scan, and the
Phase 1.1 REA runs) were of public, logged-out pages, read-only, low volume (under a dozen page loads of the app) and
kept private. **We stopped automated access after reading this** and recommend no further automated crawling of
`app.ezoapps.com`. Yaana is an independent implementation of common billing features (features/ideas are not
copied code or assets); keep it that way: no Ezo text, images, layouts, names or code. Legal review is the owner's call.

## 6. What REA could not do (and why)
- **Static route/endpoint recovery failed**: the bundle is deliberately obfuscated (string-array encoding); REA does not
  execute code, so route paths and API URLs stay unknown. Raising limits would not fix this. We did not de-obfuscate.
- **No authenticated traffic**: without an account, REA cannot observe sync APIs, data models, invoice/print flows, reports or
  permission checks — where REA would add the most value.
- Store analysis adds only marketing/e-commerce plumbing, not product behaviour.
Conclusion: REA added **architecture-level evidence** (no pre-login APIs, lazy modules, local DB, Sentry, licence check,
route guard, login validation, responsive login) but **no new functional modules** beyond the Phase 1 inventory.
Further REA runs without a licensed login would repeat the same results.

## 7. If the owner later buys a licence
With the owner's own paid account (and only as allowed by Ezo's terms, ideally with their written permission), a single
manual walkthrough recorded by REA (`capture-browser-scenario` or HAR) would reveal: invoice form fields and tax maths,
print/share outputs, report list, staff permission behaviour, and the sync API shape. Do not automate beyond that.
