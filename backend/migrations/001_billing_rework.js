const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const pool = require('../db');

async function getColumnMeta(conn, table, column) {
  const [rows] = await conn.query(
    `SELECT COLUMN_NAME, DATA_TYPE, NUMERIC_PRECISION, NUMERIC_SCALE, IS_NULLABLE, COLUMN_DEFAULT
     FROM information_schema.columns
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column]
  );
  return rows[0] || null;
}

async function columnExists(conn, table, column) {
  return Boolean(await getColumnMeta(conn, table, column));
}

async function indexExists(conn, table, indexName) {
  const [rows] = await conn.query(
    `SELECT 1 FROM information_schema.statistics
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1`,
    [table, indexName]
  );
  return rows.length > 0;
}

async function tableExists(conn, table) {
  const [rows] = await conn.query(
    `SELECT 1 FROM information_schema.tables
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? LIMIT 1`,
    [table]
  );
  return rows.length > 0;
}

async function widenToDecimal12_3(conn, table, column, stats) {
  const meta = await getColumnMeta(conn, table, column);
  if (!meta) {
    throw new Error(`Missing expected column ${table}.${column}`);
  }
  if (Number(meta.NUMERIC_SCALE) >= 3 && Number(meta.NUMERIC_PRECISION) >= 12) {
    console.log(`[skip] ${table}.${column} already DECIMAL(${meta.NUMERIC_PRECISION},${meta.NUMERIC_SCALE})`);
    return;
  }
  const nullable = meta.IS_NULLABLE === 'YES' ? 'NULL' : 'NOT NULL';
  let defaultClause = '';
  if (meta.COLUMN_DEFAULT !== null) {
    defaultClause = `DEFAULT '${Number(meta.COLUMN_DEFAULT).toFixed(3)}'`;
  } else if (meta.IS_NULLABLE === 'YES') {
    defaultClause = 'DEFAULT NULL';
  }
  const sql = `ALTER TABLE \`${table}\` MODIFY COLUMN \`${column}\` DECIMAL(12,3) ${nullable} ${defaultClause}`.trim();
  await conn.query(sql);
  stats.columnsWidened.push(`${table}.${column}`);
  console.log(`[widen] ${table}.${column} -> DECIMAL(12,3) ${nullable} ${defaultClause}`);
}

async function addColumnIfMissing(conn, table, column, definition, stats) {
  if (await columnExists(conn, table, column)) {
    console.log(`[skip] ${table}.${column} already exists`);
    return false;
  }
  await conn.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
  stats.columnsAdded.push(`${table}.${column}`);
  console.log(`[add] ${table}.${column} ${definition}`);
  return true;
}

async function run() {
  const stats = {
    columnsWidened: [],
    columnsAdded: [],
    tablesCreated: [],
    indexesAdded: [],
    rowsBackfilled: {},
  };

  const conn = await pool.getConnection();
  try {
    console.log('=== Migration 001_billing_rework ===');

    // 1. Widen money columns to DECIMAL(12,3)
    const widenTargets = [
      ['product_variants', 'purchase_price_ht'],
      ['product_variants', 'selling_price_ht'],
      ['factures_vente', 'total_ht'],
      ['factures_vente', 'total_tax'],
      ['factures_vente', 'total_ttc'],
      ['factures_vente', 'amount_paid'],
      ['facture_vente_lignes', 'unit_price_ht'],
      ['facture_vente_lignes', 'line_total_ht'],
      ['facture_vente_lignes', 'line_total_ttc'],
      ['factures_achat', 'total_ht'],
      ['factures_achat', 'total_tax'],
      ['factures_achat', 'total_ttc'],
      ['factures_achat', 'amount_paid'],
      ['facture_achat_lignes', 'unit_price_ht'],
      ['facture_achat_lignes', 'line_total_ht'],
      ['facture_achat_lignes', 'line_total_ttc'],
    ];
    for (const [table, column] of widenTargets) {
      await widenToDecimal12_3(conn, table, column, stats);
    }

    // 2. product_variants new columns + backfill
    await addColumnIfMissing(conn, 'product_variants', 'reference', 'VARCHAR(50) NULL', stats);
    const addedPurchaseTtc = await addColumnIfMissing(
      conn,
      'product_variants',
      'purchase_price_ttc',
      'DECIMAL(12,3) NOT NULL DEFAULT 0.000',
      stats
    );
    const addedSellingTtc = await addColumnIfMissing(
      conn,
      'product_variants',
      'selling_price_ttc',
      'DECIMAL(12,3) NOT NULL DEFAULT 0.000',
      stats
    );
    if (addedPurchaseTtc) {
      const [res] = await conn.query(
        'UPDATE product_variants SET purchase_price_ttc = ROUND(purchase_price_ht * (1 + tax_rate / 100), 3)'
      );
      stats.rowsBackfilled['product_variants.purchase_price_ttc'] = res.affectedRows;
      console.log(`[backfill] product_variants.purchase_price_ttc: ${res.affectedRows} rows`);
    }
    if (addedSellingTtc) {
      const [res] = await conn.query(
        'UPDATE product_variants SET selling_price_ttc = ROUND(selling_price_ht * (1 + tax_rate / 100), 3)'
      );
      stats.rowsBackfilled['product_variants.selling_price_ttc'] = res.affectedRows;
      console.log(`[backfill] product_variants.selling_price_ttc: ${res.affectedRows} rows`);
    }

    // 3. facture_vente_lignes and facture_achat_lignes unit_price_ttc
    const addedVenteLineTtc = await addColumnIfMissing(
      conn,
      'facture_vente_lignes',
      'unit_price_ttc',
      'DECIMAL(12,3) NOT NULL DEFAULT 0.000',
      stats
    );
    if (addedVenteLineTtc) {
      const [res] = await conn.query(
        'UPDATE facture_vente_lignes SET unit_price_ttc = ROUND(unit_price_ht * (1 + tax_rate / 100), 3)'
      );
      stats.rowsBackfilled['facture_vente_lignes.unit_price_ttc'] = res.affectedRows;
      console.log(`[backfill] facture_vente_lignes.unit_price_ttc: ${res.affectedRows} rows`);
    }

    const addedAchatLineTtc = await addColumnIfMissing(
      conn,
      'facture_achat_lignes',
      'unit_price_ttc',
      'DECIMAL(12,3) NOT NULL DEFAULT 0.000',
      stats
    );
    if (addedAchatLineTtc) {
      const [res] = await conn.query(
        'UPDATE facture_achat_lignes SET unit_price_ttc = ROUND(unit_price_ht * (1 + tax_rate / 100), 3)'
      );
      stats.rowsBackfilled['facture_achat_lignes.unit_price_ttc'] = res.affectedRows;
      console.log(`[backfill] facture_achat_lignes.unit_price_ttc: ${res.affectedRows} rows`);
    }

    // 4. factures_vente new columns + backfill + unique index
    await addColumnIfMissing(conn, 'factures_vente', 'numero', 'VARCHAR(30) NULL', stats);
    await addColumnIfMissing(conn, 'factures_vente', 'bl_reference', 'VARCHAR(60) NULL', stats);
    await addColumnIfMissing(
      conn,
      'factures_vente',
      'timbre_fiscal',
      'DECIMAL(10,3) NOT NULL DEFAULT 0.000',
      stats
    );
    const addedNetAPayer = await addColumnIfMissing(
      conn,
      'factures_vente',
      'net_a_payer',
      'DECIMAL(12,3) NOT NULL DEFAULT 0.000',
      stats
    );

    const [numRes] = await conn.query(
      "UPDATE factures_vente SET numero = CONCAT('FAC-', YEAR(date), '-', LPAD(id, 6, '0')) WHERE numero IS NULL"
    );
    if (numRes.affectedRows > 0) {
      stats.rowsBackfilled['factures_vente.numero'] = numRes.affectedRows;
      console.log(`[backfill] factures_vente.numero: ${numRes.affectedRows} rows`);
    }

    if (addedNetAPayer) {
      const [netRes] = await conn.query('UPDATE factures_vente SET net_a_payer = total_ttc');
      stats.rowsBackfilled['factures_vente.net_a_payer'] = netRes.affectedRows;
      console.log(`[backfill] factures_vente.net_a_payer: ${netRes.affectedRows} rows`);
    }

    if (!(await indexExists(conn, 'factures_vente', 'uq_factures_vente_numero'))) {
      await conn.query('ALTER TABLE factures_vente ADD UNIQUE INDEX uq_factures_vente_numero (numero)');
      stats.indexesAdded.push('factures_vente.uq_factures_vente_numero');
      console.log('[index] Added uq_factures_vente_numero on factures_vente(numero)');
    } else {
      console.log('[skip] index uq_factures_vente_numero already exists');
    }

    // 5. document_counters & app_settings
    if (!(await tableExists(conn, 'document_counters'))) {
      await conn.query(
        `CREATE TABLE document_counters (
          doc_type VARCHAR(10) NOT NULL,
          year INT NOT NULL,
          last_number INT NOT NULL DEFAULT 0,
          PRIMARY KEY (doc_type, year)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`
      );
      stats.tablesCreated.push('document_counters');
      console.log('[create] table document_counters');
    } else {
      console.log('[skip] table document_counters already exists');
    }

    if (!(await tableExists(conn, 'app_settings'))) {
      await conn.query(
        `CREATE TABLE app_settings (
          \`key\` VARCHAR(100) NOT NULL PRIMARY KEY,
          \`value\` VARCHAR(255) NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`
      );
      stats.tablesCreated.push('app_settings');
      console.log('[create] table app_settings');
    } else {
      console.log('[skip] table app_settings already exists');
    }

    await conn.query(
      "INSERT INTO app_settings (`key`, `value`) VALUES ('timbre_fiscal_default', '1.000') ON DUPLICATE KEY UPDATE `key` = `key`"
    );

    await conn.query(
      `INSERT INTO document_counters (doc_type, year, last_number)
       SELECT 'FAC', CAST(SUBSTRING_INDEX(SUBSTRING_INDEX(numero, '-', 2), '-', -1) AS UNSIGNED) AS yr,
              MAX(CAST(SUBSTRING_INDEX(numero, '-', -1) AS UNSIGNED)) AS max_seq
       FROM factures_vente
       WHERE numero LIKE 'FAC-%-%'
       GROUP BY yr
       ON DUPLICATE KEY UPDATE last_number = GREATEST(last_number, VALUES(last_number))`
    );
    console.log('[seed] app_settings & document_counters synced');

    // 6. Summary
    console.log('\n=== Migration Summary ===');
    console.log('Columns widened:', stats.columnsWidened.length, stats.columnsWidened);
    console.log('Columns added:', stats.columnsAdded.length, stats.columnsAdded);
    console.log('Tables created:', stats.tablesCreated.length, stats.tablesCreated);
    console.log('Indexes added:', stats.indexesAdded.length, stats.indexesAdded);
    console.log('Rows backfilled:', stats.rowsBackfilled);
  } finally {
    conn.release();
    await pool.end();
  }
}

run()
  .then(() => {
    process.exit(0);
  })
  .catch(err => {
    console.error('Migration failed:', err);
    process.exit(1);
  });
