const pool = require('../db');
const { round3 } = require('../utils/money');

async function getSettingsData() {
  const [settingsRows] = await pool.query(
    "SELECT `value` FROM app_settings WHERE `key` = 'timbre_fiscal_default'"
  );
  const timbreDefault = settingsRows.length > 0 ? round3(settingsRows[0].value) : 1;

  const year = new Date().getFullYear();
  const [counterRows] = await pool.query(
    "SELECT last_number FROM document_counters WHERE doc_type = 'FAC' AND year = ?",
    [year]
  );
  const lastNumber = counterRows.length > 0 ? Number(counterRows[0].last_number) : 0;
  const nextNumber = lastNumber + 1;
  const nextNumero = `FAC-${year}-${String(nextNumber).padStart(6, '0')}`;

  return {
    timbre_fiscal_default: timbreDefault,
    numbering: {
      year,
      prefix: 'FAC',
      last_number: lastNumber,
      next_number: nextNumber,
      next_numero: nextNumero,
    },
  };
}

exports.getAll = async (req, res, next) => {
  try {
    const data = await getSettingsData();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.updateNumbering = async (req, res, next) => {
  try {
    const year = req.body.year !== undefined ? Number(req.body.year) : new Date().getFullYear();
    const nextNumber = Number(req.body.next_number);

    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      return res.status(400).json({ success: false, error: 'Invalid year' });
    }
    if (!Number.isInteger(nextNumber) || nextNumber < 1 || nextNumber > 999999) {
      return res.status(400).json({ success: false, error: 'next_number must be an integer between 1 and 999999' });
    }

    const [[maxRow]] = await pool.query(
      `SELECT MAX(CAST(SUBSTRING_INDEX(numero, '-', -1) AS UNSIGNED)) AS max_seq
       FROM factures_vente
       WHERE numero LIKE ?`,
      [`FAC-${year}-%`]
    );
    const maxSeq = maxRow && maxRow.max_seq !== null ? Number(maxRow.max_seq) : 0;
    if (nextNumber <= maxSeq) {
      return res.status(409).json({
        success: false,
        error: 'Number already used by an existing invoice',
      });
    }

    await pool.query(
      `INSERT INTO document_counters (doc_type, year, last_number)
       VALUES ('FAC', ?, ?)
       ON DUPLICATE KEY UPDATE last_number = VALUES(last_number)`,
      [year, nextNumber - 1]
    );

    const data = await getSettingsData();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.updateSettings = async (req, res, next) => {
  try {
    const rawTimbre = req.body.timbre_fiscal_default;
    const timbre = Number(rawTimbre);
    if (rawTimbre === undefined || rawTimbre === null || rawTimbre === '' || !Number.isFinite(timbre) || timbre < 0) {
      return res.status(400).json({ success: false, error: 'timbre_fiscal_default must be a number >= 0' });
    }

    const rounded = round3(timbre).toFixed(3);
    await pool.query(
      `INSERT INTO app_settings (\`key\`, \`value\`)
       VALUES ('timbre_fiscal_default', ?)
       ON DUPLICATE KEY UPDATE \`value\` = VALUES(\`value\`)`,
      [rounded]
    );

    const data = await getSettingsData();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
