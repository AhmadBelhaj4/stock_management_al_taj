const pool = require('../db');

const FLAT_VARIANT_SELECT = `
  SELECT pv.id, pv.product_id, p.name AS product_name,
         b.name AS brand_name, b.logo_path AS brand_logo_path,
         c.name AS category_name,
         pv.reference, pv.size_value, pv.size_unit,
         pv.stock_quantity, pv.selling_price_ttc, pv.purchase_price_ttc,
         pv.selling_price_ht, pv.purchase_price_ht, pv.tax_rate
  FROM product_variants pv
  JOIN products p ON pv.product_id = p.id
  LEFT JOIN brands b ON p.brand_id = b.id
  LEFT JOIN categories c ON p.category_id = c.id
`;

function isValidYmd(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() + 1 === mo && dt.getUTCDate() === d;
}

function parseStrictInt(val) {
  if (typeof val === 'number') return Number.isInteger(val) ? val : NaN;
  if (typeof val === 'string') {
    const s = val.trim();
    if (!/^[+-]?\d+$/.test(s)) return NaN;
    const n = Number(s);
    return Number.isSafeInteger(n) ? n : NaN;
  }
  return NaN;
}

// GET /api/variants
exports.listVariants = async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `${FLAT_VARIANT_SELECT}
       ORDER BY p.name ASC, pv.size_value ASC, pv.id ASC`
    );
    const [sRows] = await pool.query("SELECT `value` FROM app_settings WHERE `key` = 'low_stock_threshold'");
    const threshold = sRows.length > 0 ? Number(sRows[0].value) : 10;
    res.json({ success: true, data: rows, threshold: Number.isFinite(threshold) ? threshold : 10 });
  } catch (err) {
    next(err);
  }
};

// POST /api/inventaire/adjust
exports.adjust = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const { variant_id, delta: rawDelta, set_to: rawSetTo, note } = req.body;
    const variantId = parseStrictInt(variant_id);
    if (!Number.isInteger(variantId) || variantId <= 0) {
      return res.status(400).json({ success: false, error: 'variant_id must be a positive integer' });
    }

    const hasDelta = rawDelta !== undefined && rawDelta !== null && rawDelta !== '';
    const hasSetTo = rawSetTo !== undefined && rawSetTo !== null && rawSetTo !== '';
    if (hasDelta === hasSetTo) {
      return res.status(400).json({ success: false, error: 'Provide exactly one of delta or set_to' });
    }

    let deltaParsed;
    let setToParsed;
    if (hasDelta) {
      deltaParsed = parseStrictInt(rawDelta);
      if (!Number.isInteger(deltaParsed) || deltaParsed === 0 || Math.abs(deltaParsed) > 1000000) {
        return res.status(400).json({ success: false, error: 'delta must be a non-zero integer with |delta| <= 1000000' });
      }
    } else {
      setToParsed = parseStrictInt(rawSetTo);
      if (!Number.isInteger(setToParsed) || setToParsed < 0 || setToParsed > 1000000) {
        return res.status(400).json({ success: false, error: 'set_to must be an integer >= 0' });
      }
    }

    const cleanNote = note !== undefined && note !== null && String(note).trim() !== ''
      ? String(note).trim().slice(0, 255)
      : null;

    await conn.beginTransaction();

    const [rows] = await conn.query('SELECT id, stock_quantity FROM product_variants WHERE id = ? FOR UPDATE', [variantId]);
    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ success: false, error: 'Variant not found' });
    }

    const current = Number(rows[0].stock_quantity);
    const kind = hasSetTo ? 'recount' : 'adjust';
    const delta = hasSetTo ? setToParsed - current : deltaParsed;
    const nextStock = current + delta;

    if (nextStock < 0) {
      await conn.rollback();
      return res.status(409).json({
        success: false,
        error: `Stock cannot go below 0 (current: ${current})`,
      });
    }

    await conn.query('UPDATE product_variants SET stock_quantity = ? WHERE id = ?', [nextStock, variantId]);
    const [ins] = await conn.query(
      'INSERT INTO stock_movements (variant_id, delta, kind, note) VALUES (?, ?, ?, ?)',
      [variantId, delta, kind, cleanNote]
    );

    await conn.commit();

    const [[variant]] = await pool.query(`${FLAT_VARIANT_SELECT} WHERE pv.id = ?`, [variantId]);
    const [[movement]] = await pool.query(
      `SELECT sm.id, sm.variant_id, sm.delta, sm.kind, sm.note, sm.created_at,
              p.name AS product_name, pv.size_value, pv.size_unit, pv.reference
       FROM stock_movements sm
       JOIN product_variants pv ON sm.variant_id = pv.id
       JOIN products p ON pv.product_id = p.id
       WHERE sm.id = ?`,
      [ins.insertId]
    );

    res.status(201).json({ success: true, data: { variant, movement } });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
};

// GET /api/inventaire/movements
exports.listMovements = async (req, res, next) => {
  try {
    const { variant_id, from, to, limit: rawLimit } = req.query;
    if (from && !isValidYmd(from)) {
      return res.status(400).json({ success: false, error: 'Invalid from date (expected YYYY-MM-DD)' });
    }
    if (to && !isValidYmd(to)) {
      return res.status(400).json({ success: false, error: 'Invalid to date (expected YYYY-MM-DD)' });
    }
    if (from && to && from > to) {
      return res.status(400).json({ success: false, error: 'from date must be <= to date' });
    }

    let limit = rawLimit !== undefined ? Number(rawLimit) : 100;
    if (!Number.isInteger(limit) || limit < 1) limit = 100;
    if (limit > 500) limit = 500;

    let sql = `SELECT sm.id, sm.variant_id, sm.delta, sm.kind, sm.note, sm.created_at,
                      p.name AS product_name, pv.size_value, pv.size_unit, pv.reference
               FROM stock_movements sm
               JOIN product_variants pv ON sm.variant_id = pv.id
               JOIN products p ON pv.product_id = p.id`;
    const conds = [];
    const params = [];

    if (variant_id) {
      conds.push('sm.variant_id = ?');
      params.push(Number(variant_id));
    }
    if (from) {
      conds.push('sm.created_at >= ?');
      params.push(from);
    }
    if (to) {
      conds.push('sm.created_at < DATE_ADD(?, INTERVAL 1 DAY)');
      params.push(to);
    }

    if (conds.length > 0) sql += ' WHERE ' + conds.join(' AND ');
    sql += ' ORDER BY sm.created_at DESC, sm.id DESC LIMIT ?';
    params.push(limit);

    const [rows] = await pool.query(sql, params);
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
};

// PUT /api/inventaire/movements/:id
exports.updateMovement = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const id = parseStrictInt(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid movement id' });
    }

    const { delta: rawDelta, note } = req.body;
    const hasDelta = rawDelta !== undefined && rawDelta !== null && rawDelta !== '';
    let newDelta;
    if (hasDelta) {
      newDelta = parseStrictInt(rawDelta);
      if (!Number.isInteger(newDelta) || newDelta === 0 || Math.abs(newDelta) > 1000000) {
        return res.status(400).json({ success: false, error: 'delta must be a non-zero integer with |delta| <= 1000000' });
      }
    }

    await conn.beginTransaction();

    const [mRows] = await conn.query('SELECT * FROM stock_movements WHERE id = ? FOR UPDATE', [id]);
    if (mRows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ success: false, error: 'Movement not found' });
    }
    const mov = mRows[0];

    const finalDelta = hasDelta ? newDelta : Number(mov.delta);
    const finalNote = note !== undefined
      ? (note !== null && String(note).trim() !== '' ? String(note).trim().slice(0, 255) : null)
      : mov.note;

    const [vRows] = await conn.query('SELECT stock_quantity FROM product_variants WHERE id = ? FOR UPDATE', [mov.variant_id]);
    if (vRows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ success: false, error: 'Variant not found' });
    }

    const currentStock = Number(vRows[0].stock_quantity);
    const nextStock = currentStock - Number(mov.delta) + finalDelta;
    if (nextStock < 0) {
      await conn.rollback();
      return res.status(409).json({
        success: false,
        error: `Cannot update movement: stock would go below 0 (current: ${currentStock})`,
      });
    }

    await conn.query('UPDATE product_variants SET stock_quantity = ? WHERE id = ?', [nextStock, mov.variant_id]);
    await conn.query('UPDATE stock_movements SET delta = ?, note = ? WHERE id = ?', [finalDelta, finalNote, id]);

    await conn.commit();

    const [[updated]] = await pool.query(
      `SELECT sm.id, sm.variant_id, sm.delta, sm.kind, sm.note, sm.created_at,
              p.name AS product_name, pv.size_value, pv.size_unit, pv.reference
       FROM stock_movements sm
       JOIN product_variants pv ON sm.variant_id = pv.id
       JOIN products p ON pv.product_id = p.id
       WHERE sm.id = ?`,
      [id]
    );
    res.json({ success: true, data: updated });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
};

// DELETE /api/inventaire/movements/:id
exports.deleteMovement = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const id = parseStrictInt(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid movement id' });
    }

    await conn.beginTransaction();

    const [mRows] = await conn.query('SELECT * FROM stock_movements WHERE id = ? FOR UPDATE', [id]);
    if (mRows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ success: false, error: 'Movement not found' });
    }
    const mov = mRows[0];

    const [vRows] = await conn.query('SELECT stock_quantity FROM product_variants WHERE id = ? FOR UPDATE', [mov.variant_id]);
    if (vRows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ success: false, error: 'Variant not found' });
    }

    const currentStock = Number(vRows[0].stock_quantity);
    const nextStock = currentStock - Number(mov.delta);
    if (nextStock < 0) {
      await conn.rollback();
      return res.status(409).json({
        success: false,
        error: `Cannot delete movement: reversing ${mov.delta > 0 ? '+' : ''}${mov.delta} would cause negative stock (current: ${currentStock})`,
      });
    }

    await conn.query('UPDATE product_variants SET stock_quantity = ? WHERE id = ?', [nextStock, mov.variant_id]);
    await conn.query('DELETE FROM stock_movements WHERE id = ?', [id]);

    await conn.commit();
    res.json({ success: true, message: 'Movement deleted and stock reversed' });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
};
