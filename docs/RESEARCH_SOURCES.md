# Research Sources

All accessed 2026-12-25, logged out, read-only. Codes are used in `FEATURE_MATRIX.md`.

| Code | Source | Method | Used for |
|---|---|---|---|
| S1 | https://store.ezobooks.in/ and /pages/ezo-billing-machine | Browser page text | Marketing feature claims |
| S2 | https://store.ezobooks.in/products.json, /sitemap.xml | Public Shopify JSON | Product catalogue, pricing, add-ons |
| S3 | Product images `EZO_APP_-_1..4.png`, `Bada_Billing_Machine_-_2/3.png`, `EZO_WEB_IMG_1/2.png` (cdn.shopify.com) | Viewed in browser | App screens, feature icons |
| S4 | https://app.ezoapps.com/main.ed3a8636630d6e64.js | Plain-string scan in browser (no de-obfuscation) | Screen (`*Page`) and data-store (`*Dao`) names |
| S5 | https://app.ezoapps.com/sign-in-with-gmail | Browser + REA scenarios | Login methods, validation state, responsive layout |
| S6 | https://app.ezoapps.com/manifest.webmanifest, IndexedDB names, deep-link redirect | Browser | PWA, local DB `ezo_dbx_1`, route guard |
| S7 | REA `capture-browser-scenario` (desktop + mobile) on app | REA | Network on load, lazy chunks, Sentry, licence-check log |
| S8 | REA `analyze-web-bundle` on app | REA | Showed 0 recoverable routes/endpoints (obfuscation) |
| S9 | REA `capture-browser-scenario` on store | REA | Third-party store stack |
| S10 | https://ezoapps.com/tnc (via `db.ezoapps.com/kappa/tnc/redirect`) | Browser | OTP via SMS; terms restricting automated access |
| S11 | https://store.ezobooks.in/blogs/importance-of-billing-machine/why-ezo-billing-machine-is-important | Browser | Generic marketing (no new features) |
| R | Customer reviews on product pages | Browser | Weak signals only (unverified user claims) |
| L1 | GitHub https://github.com/morluto/rea, https://rea.tools/get-started/, npm `rea-agents` | Web + `npm view` | Tool review |

## Evidence files
| Path | Content | In Git? |
|---|---|---|
| `research/screenshots/app-*.png` | REA screenshots of the app login (desktop, mobile) | **no** — kept privately outside the repository (`D:\Yaana-Creations-private\research-ezo\`); never committed (D-032) |
| `research/screenshots/store-*.png` | REA screenshots of the store (contain Ezo branding/images — internal reference only) | **no** — kept privately outside the repository (`D:\Yaana-Creations-private\research-ezo\`); never committed (D-032) |
| `research/ezo-books/rea-scenario-summary.json` | Per-step URLs, accessibility trees, request hosts, console | **no** — kept privately outside the repository (`D:\Yaana-Creations-private\research-ezo\`); never committed (D-032) |
| `research/ezo-books/rea-scenarios/` | Scenario JSON + helper scripts to reproduce | yes |
| `research/ezo-books/raw/` | Full REA evidence bundles | no (gitignored; private copy as above) |

Not used: Android/iOS apps (out of scope), any authenticated page, any paid resource.
