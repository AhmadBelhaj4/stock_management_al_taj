# Al Taj — Stock Management

Full-stack inventory and billing application for **Société Al Taj de Commerce Bellaaj (SACB)**, built with **React 19 + Vite** (`web/`) and **Express 5 + MySQL** (`backend/`).

## Features
- **Dashboard:** Daily/monthly revenue (TTC), receivables, estimated margin, TVA collected, 7/30/90-day & 12-month sales charts, payment split, top products/clients, debtors, and low-stock alerts.
- **Factures Vente:** Automatic yearly numbering (`FAC-YYYY-000001`), TTC-first pricing with 3-decimal Tunisian Dinar (millimes) rounding, TVA toggle, timbre fiscal, date/client/status filters, and A4 print / Save as PDF.
- **Inventaire:** Fast stock adjustment (`+` / `−` / recount) with movement history and audit trail.
- **Catalogue & Contacts:** Categories, Brands (with logo upload), Products & resizable TTC Variants panel, Clients (with per-client invoice history), and Fournisseurs.
- **Calculatrice TVA:** Dedicated page and global floating popup for `HT ↔ TTC` conversions.

## Setup

### 1. Database (MySQL)
Create the database and import the schema + default settings:
```bash
mysql -u root -p -e "CREATE DATABASE IF NOT EXISTS stock_management CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;"
mysql -u root -p stock_management < database/schema.sql
```

### 2. Backend configuration
Copy `backend/.env.example` to `backend/.env` and fill in your MySQL credentials:
```bash
cp backend/.env.example backend/.env
```

### 3. Install dependencies
```bash
npm install
npm --prefix backend install
npm --prefix web install
```

### 4. Run
- **Development (backend + Vite dev server):**
  ```bash
  npm run dev:watch
  ```
  Frontend: `http://localhost:5173` · Backend API: `http://localhost:3000`
- **Backend only (dev):**
  ```bash
  npm run backend
  ```
- **Production (build frontend & serve from Express on port 3000):**
  ```bash
  npm start
  ```

## Tests & Lint
> **Warning:** The backend integration tests (`backend/tests/*.test.js`) connect to the database configured in `backend/.env` and create/delete temporary `__TEST__` rows. **Do not run them against a live production database.**

```bash
npm --prefix backend test
node --test web/src/utils/utils.test.js
npm --prefix web run lint
npm run build
```
