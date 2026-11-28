const pool = require('../db');
const { round3, toMillimes, htToTtc } = require('../utils/money');
const { computeInvoice, buildTvaSummaryFromLines } = require('../utils/invoiceCalc');

function resolvePayment(paymentStatus, amountPaid, totalDue) {
  const status = paymentStatus || 'unpaid';
  if (!['paid', 'unpaid', 'partial'].includes(status)) {
    return { error: 'Invalid payment_status' };
  }
  if (status === 'paid') {
    return { status, amountPaid: round3(totalDue) };
  }
  if (status === 'unpaid') {
    return { status, amountPaid: 0 };
  }
  const paid = round3(amountPaid);
  if (!Number.isFinite(Number(amountPaid)) || paid <= 0 || toMillimes(paid) > toMillimes(totalDue)) {
    return { error: 'For partial payment, amount_paid must be > 0 and <= total_ttc' };
  }
  return { status, amountPaid: paid };
}

// ─── POST /api/factures-achat — Create a purchase/inventaire entry ──
exports.create = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const { fournisseur_id, payment_status, amount_paid, lines, tva_active } = req.body;
    const isTvaActive = tva_active !== false && tva_active !== 0 && tva_active !== 'false';

    if (!fournisseur_id) return res.status(400).json({ success: false, error: 'fournisseur_id is required' });
    if (!lines || !Array.isArray(lines) || lines.length === 0) {
      return res.status(400).json({ success: false, error: 'At least one line is required' });
    }

    await conn.beginTransaction();

    const rawLines = [];
    for (const line of lines) {
      const qty = Number(line.quantity);
      if (!line.variant_id || !Number.isInteger(qty) || qty <= 0) {
        await conn.rollback();
        return res.status(400).json({ success: false, error: 'Each line needs variant_id and integer quantity > 0' });
      }

      const [variants] = await conn.query(
        'SELECT id, purchase_price_ttc, purchase_price_ht, tax_rate FROM product_variants WHERE id = ? FOR UPDATE',
        [line.variant_id]
      );
      if (variants.length === 0) {
        await conn.rollback();
        return res.status(400).json({ success: false, error: `Variant ${line.variant_id} not found` });
      }

      const variant = variants[0];
      let unitPriceTtc;
      if (line.unit_price_ttc !== undefined && line.unit_price_ttc !== null && line.unit_price_ttc !== '') {
        unitPriceTtc = Number(line.unit_price_ttc);
      } else if (line.unit_price_ht !== undefined && line.unit_price_ht !== null && line.unit_price_ht !== '') {
        unitPriceTtc = htToTtc(line.unit_price_ht, variant.tax_rate);
      } else {
        unitPriceTtc = Number(variant.purchase_price_ttc);
      }

      if (!Number.isFinite(unitPriceTtc) || unitPriceTtc < 0) {
        await conn.rollback();
        return res.status(400).json({ success: false, error: 'unit_price_ttc must be >= 0' });
      }

      rawLines.push({
        variant_id: line.variant_id,
        quantity: qty,
        unit_price_ttc: unitPriceTtc,
        tax_rate: Number(variant.tax_rate),
      });
    }

    const calc = computeInvoice(rawLines, { tvaActive: isTvaActive, timbre: 0 });
    const pay = resolvePayment(payment_status, amount_paid, calc.total_ttc);
    if (pay.error) {
      await conn.rollback();
      return res.status(400).json({ success: false, error: pay.error });
    }

    const [headerResult] = await conn.query(
      `INSERT INTO factures_achat (fournisseur_id, total_ht, total_tax, total_ttc, payment_status, amount_paid, tva_active)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [fournisseur_id, calc.total_ht, calc.total_tax, calc.total_ttc, pay.status, pay.amountPaid, isTvaActive]
    );
    const factureId = headerResult.insertId;

    for (let i = 0; i < rawLines.length; i++) {
      const rl = rawLines[i];
      const cl = calc.lines[i];
      await conn.query(
        `INSERT INTO facture_achat_lignes
         (facture_id, variant_id, quantity, unit_price_ht, unit_price_ttc, tax_rate, line_total_ht, line_total_ttc)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          factureId,
          rl.variant_id,
          rl.quantity,
          cl.unit_price_ht,
          cl.unit_price_ttc,
          cl.tax_rate,
          cl.line_total_ht,
          cl.line_total_ttc,
        ]
      );
      await conn.query(
        'UPDATE product_variants SET stock_quantity = stock_quantity + ? WHERE id = ?',
        [rl.quantity, rl.variant_id]
      );
    }

    await conn.commit();

    const invoice = await getFullInvoice(factureId);
    res.status(201).json({ success: true, data: invoice });
  } catch (err) {
    await conn.rollback();
    if (err.code === 'ER_NO_REFERENCED_ROW_2') {
      return res.status(400).json({ success: false, error: 'Invalid fournisseur_id' });
    }
    next(err);
  } finally {
    conn.release();
  }
};

// ─── GET /api/factures-achat — List all purchase/inventaire entries ─
exports.getAll = async (req, res, next) => {
  try {
    let sql = `SELECT fa.*, f.name AS fournisseur_name
               FROM factures_achat fa
               JOIN fournisseurs f ON fa.fournisseur_id = f.id`;
    const conditions = [];
    const params = [];

    if (req.query.fournisseur_id) {
      conditions.push('fa.fournisseur_id = ?');
      params.push(req.query.fournisseur_id);
    }
    if (req.query.payment_status) {
      conditions.push('fa.payment_status = ?');
      params.push(req.query.payment_status);
    }

    if (conditions.length > 0) sql += ' WHERE ' + conditions.join(' AND ');
    sql += ' ORDER BY fa.date DESC, fa.id DESC';

    const [rows] = await pool.query(sql, params);
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
};

// ─── GET /api/factures-achat/:id — Get one entry with lines ─────────
exports.getOne = async (req, res, next) => {
  try {
    const invoice = await getFullInvoice(req.params.id);
    if (!invoice) {
      return res.status(404).json({ success: false, error: 'Invoice not found' });
    }
    res.json({ success: true, data: invoice });
  } catch (err) {
    next(err);
  }
};

// ─── PUT /api/factures-achat/:id — Edit (B1-safe) ───────────────────
exports.update = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const { fournisseur_id, payment_status, amount_paid, lines, tva_active } = req.body;
    const factureId = req.params.id;
    const hasLines = lines !== undefined;

    if (hasLines && (!Array.isArray(lines) || lines.length === 0)) {
      return res.status(400).json({ success: false, error: 'At least one line is required' });
    }

    await conn.beginTransaction();

    const [existing] = await conn.query(
      'SELECT id, fournisseur_id, tva_active, total_ttc, payment_status, amount_paid FROM factures_achat WHERE id = ? FOR UPDATE',
      [factureId]
    );
    if (existing.length === 0) {
      await conn.rollback();
      return res.status(404).json({ success: false, error: 'Invoice not found' });
    }
    const cur = existing[0];

    if (hasLines) {
      const isTvaActive = tva_active !== undefined
        ? (tva_active !== false && tva_active !== 0 && tva_active !== 'false')
        : Boolean(cur.tva_active);

      const [oldLines] = await conn.query('SELECT variant_id, quantity FROM facture_achat_lignes WHERE facture_id = ?', [factureId]);

      for (const ol of oldLines) {
        const [variants] = await conn.query(
          'SELECT stock_quantity FROM product_variants WHERE id = ? FOR UPDATE',
          [ol.variant_id]
        );
        if (variants.length > 0 && variants[0].stock_quantity < ol.quantity) {
          await conn.rollback();
          return res.status(409).json({
            success: false,
            error: `Cannot edit: reversing variant ${ol.variant_id} would cause negative stock (current: ${variants[0].stock_quantity}, need to remove: ${ol.quantity})`,
          });
        }
      }

      for (const ol of oldLines) {
        await conn.query(
          'UPDATE product_variants SET stock_quantity = stock_quantity - ? WHERE id = ?',
          [ol.quantity, ol.variant_id]
        );
      }

      await conn.query('DELETE FROM facture_achat_lignes WHERE facture_id = ?', [factureId]);

      const rawLines = [];
      for (const line of lines) {
        const qty = Number(line.quantity);
        if (!line.variant_id || !Number.isInteger(qty) || qty <= 0) {
          await conn.rollback();
          return res.status(400).json({ success: false, error: 'Each line needs variant_id and integer quantity > 0' });
        }

        const [variants] = await conn.query(
          'SELECT id, purchase_price_ttc, purchase_price_ht, tax_rate FROM product_variants WHERE id = ? FOR UPDATE',
          [line.variant_id]
        );
        if (variants.length === 0) {
          await conn.rollback();
          return res.status(400).json({ success: false, error: `Variant ${line.variant_id} not found` });
        }

        const variant = variants[0];
        let unitPriceTtc;
        if (line.unit_price_ttc !== undefined && line.unit_price_ttc !== null && line.unit_price_ttc !== '') {
          unitPriceTtc = Number(line.unit_price_ttc);
        } else if (line.unit_price_ht !== undefined && line.unit_price_ht !== null && line.unit_price_ht !== '') {
          unitPriceTtc = htToTtc(line.unit_price_ht, variant.tax_rate);
        } else {
          unitPriceTtc = Number(variant.purchase_price_ttc);
        }

        if (!Number.isFinite(unitPriceTtc) || unitPriceTtc < 0) {
          await conn.rollback();
          return res.status(400).json({ success: false, error: 'unit_price_ttc must be >= 0' });
        }

        rawLines.push({
          variant_id: line.variant_id,
          quantity: qty,
          unit_price_ttc: unitPriceTtc,
          tax_rate: Number(variant.tax_rate),
        });
      }

      const calc = computeInvoice(rawLines, { tvaActive: isTvaActive, timbre: 0 });
      const pay = resolvePayment(
        payment_status !== undefined ? payment_status : cur.payment_status,
        amount_paid !== undefined ? amount_paid : cur.amount_paid,
        calc.total_ttc
      );
      if (pay.error) {
        await conn.rollback();
        return res.status(400).json({ success: false, error: pay.error });
      }

      for (let i = 0; i < rawLines.length; i++) {
        const rl = rawLines[i];
        const cl = calc.lines[i];
        await conn.query(
          `INSERT INTO facture_achat_lignes
           (facture_id, variant_id, quantity, unit_price_ht, unit_price_ttc, tax_rate, line_total_ht, line_total_ttc)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            factureId,
            rl.variant_id,
            rl.quantity,
            cl.unit_price_ht,
            cl.unit_price_ttc,
            cl.tax_rate,
            cl.line_total_ht,
            cl.line_total_ttc,
          ]
        );
        await conn.query(
          'UPDATE product_variants SET stock_quantity = stock_quantity + ? WHERE id = ?',
          [rl.quantity, rl.variant_id]
        );
      }

      await conn.query(
        `UPDATE factures_achat
         SET fournisseur_id = ?, total_ht = ?, total_tax = ?, total_ttc = ?,
             payment_status = ?, amount_paid = ?, tva_active = ?
         WHERE id = ?`,
        [
          fournisseur_id || cur.fournisseur_id,
          calc.total_ht,
          calc.total_tax,
          calc.total_ttc,
          pay.status,
          pay.amountPaid,
          isTvaActive,
          factureId,
        ]
      );
    } else {
      // Header-only update: never touch lines, stock, or totals
      const nextStatus = payment_status !== undefined ? payment_status : cur.payment_status;
      const nextAmount = amount_paid !== undefined ? amount_paid : cur.amount_paid;
      const pay = resolvePayment(nextStatus, nextAmount, cur.total_ttc);
      if (pay.error) {
        await conn.rollback();
        return res.status(400).json({ success: false, error: pay.error });
      }

      await conn.query(
        `UPDATE factures_achat
         SET fournisseur_id = ?, payment_status = ?, amount_paid = ?
         WHERE id = ?`,
        [fournisseur_id || cur.fournisseur_id, pay.status, pay.amountPaid, factureId]
      );
    }

    await conn.commit();

    const invoice = await getFullInvoice(factureId);
    res.json({ success: true, data: invoice });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
};

// ─── DELETE /api/factures-achat/:id — Delete and reverse stock ──────
exports.remove = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const factureId = req.params.id;

    await conn.beginTransaction();

    const [existing] = await conn.query('SELECT id FROM factures_achat WHERE id = ? FOR UPDATE', [factureId]);
    if (existing.length === 0) {
      await conn.rollback();
      return res.status(404).json({ success: false, error: 'Invoice not found' });
    }

    const [lines] = await conn.query('SELECT variant_id, quantity FROM facture_achat_lignes WHERE facture_id = ?', [factureId]);
    for (const line of lines) {
      const [variants] = await conn.query(
        'SELECT stock_quantity FROM product_variants WHERE id = ? FOR UPDATE',
        [line.variant_id]
      );
      if (variants.length > 0 && variants[0].stock_quantity < line.quantity) {
        await conn.rollback();
        return res.status(409).json({
          success: false,
          error: `Cannot delete: variant ${line.variant_id} stock would go negative (current: ${variants[0].stock_quantity}, would remove: ${line.quantity})`,
        });
      }
    }

    for (const line of lines) {
      await conn.query(
        'UPDATE product_variants SET stock_quantity = stock_quantity - ? WHERE id = ?',
        [line.variant_id ? line.quantity : 0, line.variant_id]
      );
    }

    await conn.query('DELETE FROM factures_achat WHERE id = ?', [factureId]);

    await conn.commit();
    res.json({ success: true, message: 'Purchase invoice deleted, stock reversed' });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
};

// ─── Helper: fetch full invoice with nested lines ───────────────────
async function getFullInvoice(factureId) {
  const [headers] = await pool.query(
    `SELECT fa.*, f.name AS fournisseur_name
     FROM factures_achat fa
     JOIN fournisseurs f ON fa.fournisseur_id = f.id
     WHERE fa.id = ?`,
    [factureId]
  );
  if (headers.length === 0) return null;

  const [lines] = await pool.query(
    `SELECT fal.*, p.name AS product_name, pv.size_value, pv.size_unit, pv.reference
     FROM facture_achat_lignes fal
     JOIN product_variants pv ON fal.variant_id = pv.id
     JOIN products p ON pv.product_id = p.id
     WHERE fal.facture_id = ?
     ORDER BY fal.id`,
    [factureId]
  );

  const tva_summary = buildTvaSummaryFromLines(lines, Boolean(headers[0].tva_active));
  return { ...headers[0], tva_summary, lines };
}
