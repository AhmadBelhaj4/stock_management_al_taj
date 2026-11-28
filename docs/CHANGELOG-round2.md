# Round 2 Changelog (`feature/round2`)

## Q0 — Baseline, Backup & Create-Flow Audit
- **Branch:** `feature/round2` created from `feature/billing-rework`.
- **DB Backup:** `backups/before-round2-2026-11-28.sql` (16,719 bytes).
- **Reference files:** Found in `docs/referance/` (`stock-managment.pdf`, `téléchargement (2).pdf`); copied to `docs/reference/stock-managment.pdf` and `docs/reference/facture-sample-FAC-2026-000032.pdf`. `web/public/logo.jpg` present.
- **Baseline tests:** `npm --prefix backend test` (4/4 pass), `node --test web/src/utils/utils.test.js` (18/18 pass), `oxlint` (0 errors, 8 warnings), `vite build` (364ms).

### Create-Flow Audit Table
| Flow | Works? | Evidence | Root Cause | Fix |
|---|---|---|---|---|
| New Invoice (`FacturesVente`) | API Pass / Browser NOT VERIFIED | `api-create.test.js` passed against live `localhost:3000`; browser subagent blocked by missing Chrome DevTools remote debugging (`DevToolsActivePort` ENOENT) | N+1 variant fetch (`axios` 10s timeout risk), masked `e.message` errors, missing double-submit guard & client-side stock/integer check | Hardened `save()` (`saving` guard, `e.message` fallback, stock/integer check, omit empty `bl_reference`); N+1 replaced by `GET /api/variants` |
| New Product + Initial Variant | API Pass / Browser NOT VERIFIED | `api-create.test.js` `POST /api/products` + `POST /api/products/:id/variants` (201, `3.700 -> 3.109`) | — | — |
| Add Variant (panel) | API Pass / Browser NOT VERIFIED | `api-create.test.js` `POST /api/products/:id/variants` (201) | — | — |
| New Client | API Pass / Browser NOT VERIFIED | `api-create.test.js` `POST /api/clients` (201) | — | — |
| New Fournisseur | NOT VERIFIED | Chrome DevTools unavailable | — | — |
| New Brand | API Pass / Browser NOT VERIFIED | `api-create.test.js` `POST /api/brands` (201) | — | — |
| New Category | API Pass / Browser NOT VERIFIED | `api-create.test.js` `POST /api/categories` (201) | — | — |

## Q1 — Logo-Matched Light Theme
- Updated `:root` tokens in `web/src/index.css` to light surfaces (`#F2F5FA`, `#FFFFFF`), royal blue (`#1F4FA6`), gold (`#C9A227` / `#8A6A0B` for text), and deep navy sidebar (`#0E2A5E`) with gold active border. Added `<meta name="theme-color" content="#0E2A5E">` in `web/index.html`.
- Browser screenshots: **NOT VERIFIED** (Chrome DevTools remote debugging unavailable).

## Q2 — Simple Stock Inventaire Rewrite
- Migration `backend/migrations/002_stock_movements.js` ran twice idempotently; created `stock_movements` and seeded `app_settings.low_stock_threshold = '10'`.
- Added `GET /api/variants` and `/api/inventaire/{adjust,movements,movements/:id}` in `backend/controllers/inventoryController.js`.
- Replaced `web/src/pages/Inventaire.jsx` with `Stock` + `Historique` tabs (instant accent-insensitive search, adjust modal with quick chips & recount, deep link `?variant=<id>`). Replaced N+1 variant fetch in `FacturesVente.jsx` with `GET /api/variants`.
- `backend/tests/inventory.test.js` passed (+50 -> 95, -5 -> 90, -1000 -> 409, recount, edit/delete reverse, concurrent double-submit).

## Q4 — Dashboard v2 Business Cockpit
- Added `GET /api/dashboard?days=7|30|90` in `backend/controllers/dashboardController.js` + `backend/utils/dashboardHelpers.js`.
- Verified against manual SQL queries:
  `today: { api: '0.000', sql: '0.000' }`, `month: { api: '0.000', sql: '0.000' }`, `prev_month: { api: '0.000', sql: '0.000' }`, `receivables: { api: '0.000', sql: '0.000' }`, `stock_cost: { api: '5031.630', sql: '5031.630' }`.
- Added pure SVG `SalesBarChart` and `PaymentDonut`, 6 clickable KPI cards, top products/clients/debtors, stock alerts, recent activity, and `useSearchParams` pre-filtering in `FacturesVente.jsx` + comma-separated `payment_status` in `facturesVenteController.js`.

## Q3 — Invoice Print / PDF
- Added hidden-iframe fallback in `printHTML`, `lang="ar" dir="rtl"` + `Arial, Tahoma, 'Segoe UI', sans-serif` on stamp, `"🖨 Print / Save as PDF"` buttons and post-create print toast in `FacturesVente.jsx`.
- HTML stress cases verified in `web/src/utils/utils.test.js` (40 lines, no BL, no MF, TVA off).
- Side-by-side PDF visual comparison & `getBoundingClientRect` measurements: **PENDING USER / NOT VERIFIED** (Chrome DevTools & `pdftoppm` unavailable).
