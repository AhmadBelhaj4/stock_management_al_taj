# Round 2 Changelog (`feature/round2`)

## Q0 — Baseline, Backup & Create-Flow Audit
- **Branch:** `feature/round2` created from `feature/billing-rework`.
- **DB Backup:** `backups/before-round2-2026-11-28.sql` (16,719 bytes).
- **Reference files:** Found in `docs/referance/` (`stock-managment.pdf`, `téléchargement (2).pdf`); copied to `docs/reference/stock-managment.pdf` and `docs/reference/facture-sample-FAC-2026-000032.pdf`. `web/public/logo.jpg` present.
- **Baseline tests:** `npm --prefix backend test` (4/4 pass), `node --test web/src/utils/utils.test.js` (18/18 pass), `oxlint` (0 errors, 8 warnings), `vite build` (364ms).

### Create-Flow Audit Table
| Flow | Works? | Evidence | Root Cause | Fix |
|---|---|---|---|---|
| New Invoice (`FacturesVente`) | API Pass / Browser NOT VERIFIED | `api-create.test.js` passed against live `localhost:3000`; browser subagent blocked by missing Chrome DevTools remote debugging (`DevToolsActivePort` ENOENT) | N+1 variant fetch (`axios` 10s timeout risk), masked `e.message` errors, missing double-submit guard & client-side stock/integer check | Hardened `save()` (`saving` guard, `e.message` fallback, stock/integer check, omit empty `bl_reference`); N+1 replaced by `GET /api/variants` in Q2 |
| New Product + Initial Variant | API Pass / Browser NOT VERIFIED | `api-create.test.js` `POST /api/products` + `POST /api/products/:id/variants` (201, `3.700 -> 3.109`) | — | — |
| Add Variant (panel) | API Pass / Browser NOT VERIFIED | `api-create.test.js` `POST /api/products/:id/variants` (201) | — | — |
| New Client | API Pass / Browser NOT VERIFIED | `api-create.test.js` `POST /api/clients` (201) | — | — |
| New Fournisseur | NOT TESTED IN BROWSER | Chrome DevTools unavailable | — | — |
| New Brand | API Pass / Browser NOT VERIFIED | `api-create.test.js` `POST /api/brands` (201) | — | — |
| New Category | API Pass / Browser NOT VERIFIED | `api-create.test.js` `POST /api/categories` (201) | — | — |
