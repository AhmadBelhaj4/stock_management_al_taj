# Billing Rework Changelog

## P0 — Preparation & Safety
- Backup created: `backups/before-billing-rework-2026-11-28.sql` (14,137 bytes).
- Inspected real MySQL schema (`utf8mb4_0900_ai_ci`):
  - `product_variants`: `purchase_price_ht`, `selling_price_ht` (`decimal(10,2)`), `tax_rate` (`decimal(5,2)`), `size_value` (`decimal(10,2)`), `size_unit` (`varchar(10)`), `stock_quantity` (`int`), `photo_path` (`varchar(255)`).
  - `factures_vente` & `factures_achat`: `date` (`datetime`), `total_ht`, `amount_paid`, `total_tax`, `total_ttc` (`decimal(10,2)`), `tva_active` (`tinyint(1)`), `payment_status` (`enum`).
  - `facture_vente_lignes` & `facture_achat_lignes`: `quantity` (`int`), `unit_price_ht`, `line_total_ht`, `line_total_ttc` (`decimal(10,2)`), `tax_rate` (`decimal(5,2)`).
  - `clients`: `id`, `name`, `phone`, `address`, `matricule_fiscal`, `is_active`.
- Baseline checks: `npm --prefix web run lint` -> 11 warnings, 0 errors; `npm --prefix web run build` -> passed (907ms).
- Note: `docs/reference/stock-managment.pdf` and `docs/reference/facture-sample-FAC-2026-000032.pdf` were not present in the workspace; `web/public/logo.jpg` was present. Implemented per `Plan.md` §7.6 specs.

## P1–P9 — Implementation & Decisions
- `001_billing_rework.js`: widened 16 money columns to `DECIMAL(12,3)`, added `reference`, `purchase_price_ttc`, `selling_price_ttc` on `product_variants`, `unit_price_ttc` on line tables, `numero`, `bl_reference`, `timbre_fiscal`, `net_a_payer` on `factures_vente`, and created `document_counters` + `app_settings` (`timbre_fiscal_default = 1.000`).
- Decisions applied: per-year counter (`FAC-YYYY-000001`), immutable `numero` after creation, TTC as primary input with derived HT via `round3`, B1 fix (header-only `PUT` never touches lines/stock/totals), B4 fix (`COALESCE(?, photo_path)`), strict `YYYY-MM-DD` calendar validation in `facturesVenteController`.
- Replaced `FacturesAchat` UI with `Inventaire` (keeping `/api/factures-achat` backend and redirecting `/factures-achat` -> `/inventaire`).
- Added client invoices modal in `Clients.jsx`, resizable/expandable TTC variants panel in `Products.jsx`, TVA calculator page + global floating modal, and `/logo.jpg` in sidebar, favicon, and printed invoice.
