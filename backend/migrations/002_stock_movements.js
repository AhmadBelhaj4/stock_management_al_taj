const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const pool = require('../db');

async function tableExists(conn, table) {
  const [rows] = await conn.query(
    `SELECT 1 FROM information_schema.tables
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? LIMIT 1`,
    [table]
  );
  return rows.length > 0;
}

async function run() {
  const conn = await pool.getConnection();
  try {
    console.log('=== Migration 002_stock_movements ===');

    const [idMeta] = await conn.query(
      `SELECT COLUMN_TYPE FROM information_schema.columns
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_variants' AND COLUMN_NAME = 'id'`
    );
    if (idMeta.length === 0) {
      throw new Error('product_variants.id column not found');
    }
    const variantIdType = idMeta[0].COLUMN_TYPE;

    if (!(await tableExists(conn, 'stock_movements'))) {
      await conn.query(
        `CREATE TABLE stock_movements (
          id INT AUTO_INCREMENT PRIMARY KEY,
          variant_id ${variantIdType} NOT NULL,
          delta INT NOT NULL,
          kind ENUM('adjust','recount') NOT NULL DEFAULT 'adjust',
          note VARCHAR(255) NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_sm_variant (variant_id),
          INDEX idx_sm_created (created_at),
          CONSTRAINT fk_sm_variant FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`
      );
      console.log(`[create] table stock_movements (variant_id ${variantIdType})`);
    } else {
      console.log('[skip] table stock_movements already exists');
    }

    await conn.query(
      "INSERT INTO app_settings (`key`, `value`) VALUES ('low_stock_threshold', '10') ON DUPLICATE KEY UPDATE `key` = `key`"
    );
    console.log('[seed] app_settings.low_stock_threshold ensured (10)');
  } finally {
    conn.release();
    await pool.end();
  }
}

run()
  .then(() => process.exit(0))
  .catch(err => {
    console.error('Migration failed:', err);
    process.exit(1);
  });
