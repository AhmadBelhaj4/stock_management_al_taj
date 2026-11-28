# Billing Rework Changelog

## P0 — Preparation & Safety
- Backup created: `backups/before-billing-rework-2026-11-28.sql` (14,137 bytes).
- Inspected real MySQL schema (`utf8mb4_0900_ai_ci`):
  - `product_variants`: `purchase_price_ht`, `selling_price_ht` are `decimal(10,2) NOT NULL DEFAULT '0.00'`; `tax_rate` is `decimal(5,2) NOT NULL DEFAULT '19.00'`; `size_value` is `decimal(10,2) DEFAULT NULL`; `size_unit` is `varchar(10) DEFAULT NULL`; `stock_quantity` is `int NOT NULL DEFAULT '0'`; `photo_path` is `varchar(255) DEFAULT NULL`.
  - `factures_vente`: `date` is `datetime DEFAULT CURRENT_TIMESTAMP`; `total_ht`, `amount_paid`, `total_tax`, `total_ttc` are `decimal(10,2) NOT NULL DEFAULT '0.00'`; `tva_active` is `tinyint(1) DEFAULT '1'`; `payment_status` is `enum('paid','unpaid','partial') NOT NULL DEFAULT 'unpaid'`.
  - `facture_vente_lignes`: `quantity` `int NOT NULL`, `unit_price_ht`, `line_total_ht`, `line_total_ttc` are `decimal(10,2) NOT NULL`; `tax_rate` is `decimal(5,2) NOT NULL`.
  - `factures_achat`: same header columns as `factures_vente` with `fournisseur_id` instead of `client_id`.
  - `facture_achat_lignes`: same line columns as `facture_vente_lignes`.
  - `clients`: `id`, `name` (`varchar(150)`), `phone`, `address` (`varchar(255)`), `matricule_fiscal` (`varchar(30)`), `is_active` (`tinyint(1)`).
- Baseline checks: `npm --prefix web run lint` -> 11 warnings, 0 errors; `npm --prefix web run build` -> passed (907ms).
- Note: `docs/reference/stock-managment.pdf`, `docs/reference/facture-sample-FAC-2026-000032.pdf`, and `web/public/logo.jpg` were not present in the workspace; following `Plan.md` §7.6 specs directly.
