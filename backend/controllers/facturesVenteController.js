const pool = require('../db');
const { round3, toMillimes, fromMillimes, htToTtc } = require('../utils/money');
const { computeInvoice, buildTvaSummaryFromLines } = require('../utils/invoiceCalc');
const { nextNumero } = require('../utils/numbering');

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
    return { error: 'For partial payment, amount_paid must be > 0 and <= net_a_payer' };
  }
  return { status, amountPaid: paid };
}

function isValidYmd(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() + 1 === mo && dt.getUTCDate() === d;
}

function parseInvoiceDate(rawDate) {
  if (rawDate === undefined || rawDate === null || rawDate === '') {
    const now = new Date();
    return { dateValue: now, year: now.getFullYear() };
  }
  const s = String(rawDate).trim();
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  if (!match || !isValidYmd(match[1])) {
    return { error: 'Invalid date format (expected YYYY-MM-DD)' };
  }
  const year = Number(match[1].slice(0, 4));
  return { dateValue: s, year };
}

// ─── POST /api/factures-vente — Create a sales invoice ──────────────
exports.create = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const { client_id, date, bl_reference, payment_status, amount_paid, lines, tva_active, timbre_fiscal } = req.body;
    const isTvaActive = tva_active !== false && tva_active !== 0 && tva_active !== 'false';

    if (!client_id) return res.status(400).json({ success: false, error: 'client_id is required' });
    if (!lines || !Array.isArray(lines) || lines.length === 0) {
      return res.status(400).json({ success: false, error: 'At least one line is required' });
    }

    const parsedDate = parseInvoiceDate(date);
    if (parsedDate.error) {
      return res.status(400).json({ success: false, error: parsedDate.error });
    }

    await conn.beginTransaction();

    let timbre = 0;
    if (timbre_fiscal !== undefined && timbre_fiscal !== null && timbre_fiscal !== '') {
      timbre = round3(timbre_fiscal);
      if (!Number.isFinite(Number(timbre_fiscal)) || timbre < 0) {
        await conn.rollback();
        return res.status(400).json({ success: false, error: 'timbre_fiscal must be >= 0' });
      }
    } else {
      const [sRows] = await conn.query("SELECT `value` FROM app_settings WHERE `key` = 'timbre_fiscal_default'");
      timbre = sRows.length > 0 ? round3(sRows[0].value) : 1;
    }

    const rawLines = [];
    for (const line of lines) {
      const qty = Number(line.quantity);
      if (!line.variant_id || !Number.isInteger(qty) || qty <= 0) {
        await conn.rollback();
        return res.status(400).json({ success: false, error: 'Each line needs variant_id and integer quantity > 0' });
      }

      const [variants] = await conn.query(
        'SELECT id, selling_price_ttc, selling_price_ht, tax_rate, stock_quantity FROM product_variants WHERE id = ? FOR UPDATE',
        [line.variant_id]
      );
      if (variants.length === 0) {
        await conn.rollback();
        return res.status(400).json({ success: false, error: `Variant ${line.variant_id} not found` });
      }

      const variant = variants[0];
      if (qty > variant.stock_quantity) {
        await conn.rollback();
        return res.status(400).json({
          success: false,
          error: `Insufficient stock for variant ${line.variant_id}: requested ${qty}, available ${variant.stock_quantity}`,
        });
      }

      let unitPriceTtc;
      if (line.unit_price_ttc !== undefined && line.unit_price_ttc !== null && line.unit_price_ttc !== '') {
        unitPriceTtc = Number(line.unit_price_ttc);
      } else if (line.unit_price_ht !== undefined && line.unit_price_ht !== null && line.unit_price_ht !== '') {
        unitPriceTtc = htToTtc(line.unit_price_ht, variant.tax_rate);
      } else {
        unitPriceTtc = Number(variant.selling_price_ttc);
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

    const calc = computeInvoice(rawLines, { tvaActive: isTvaActive, timbre });
    const pay = resolvePayment(payment_status, amount_paid, calc.net_a_payer);
    if (pay.error) {
      await conn.rollback();
      return res.status(400).json({ success: false, error: pay.error });
    }

    const numero = await nextNumero(conn, 'FAC', parsedDate.year, 'FAC');
    const blRef = bl_reference !== undefined && bl_reference !== null && String(bl_reference).trim() !== ''
      ? String(bl_reference).trim()
      : null;

    const [headerResult] = await conn.query(
      `INSERT INTO factures_vente
       (client_id, numero, bl_reference, date, total_ht, total_tax, total_ttc, timbre_fiscal, net_a_payer, payment_status, amount_paid, tva_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        client_id,
        numero,
        blRef,
        parsedDate.dateValue,
        calc.total_ht,
        calc.total_tax,
        calc.total_ttc,
        calc.timbre_fiscal,
        calc.net_a_payer,
        pay.status,
        pay.amountPaid,
        isTvaActive,
      ]
    );
    const factureId = headerResult.insertId;

    for (let i = 0; i < rawLines.length; i++) {
      const rl = rawLines[i];
      const cl = calc.lines[i];
      await conn.query(
        `INSERT INTO facture_vente_lignes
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
        'UPDATE product_variants SET stock_quantity = stock_quantity - ? WHERE id = ?',
        [rl.quantity, rl.variant_id]
      );
    }

    await conn.commit();

    const invoice = await getFullInvoice(factureId);
    res.status(201).json({ success: true, data: invoice });
  } catch (err) {
    await conn.rollback();
    if (err.code === 'ER_NO_REFERENCED_ROW_2') {
      return res.status(400).json({ success: false, error: 'Invalid client_id' });
    }
    next(err);
  } finally {
    conn.release();
  }
};

// ─── GET /api/factures-vente — List all sales invoices ──────────────
exports.getAll = async (req, res, next) => {
  try {
    const { client_id, client, payment_status, from, to } = req.query;

    if (from && !isValidYmd(from)) {
      return res.status(400).json({ success: false, error: 'Invalid from date (expected YYYY-MM-DD)' });
    }
    if (to && !isValidYmd(to)) {
      return res.status(400).json({ success: false, error: 'Invalid to date (expected YYYY-MM-DD)' });
    }
    if (from && to && from > to) {
      return res.status(400).json({ success: false, error: 'from date must be <= to date' });
    }

    let sql = `SELECT fv.*, cl.name AS client_name
               FROM factures_vente fv
               JOIN clients cl ON fv.client_id = cl.id`;
    const conditions = [];
    const params = [];

    if (client_id) {
      conditions.push('fv.client_id = ?');
      params.push(client_id);
    }
    if (client && client.trim() !== '') {
      conditions.push('LOWER(cl.name) LIKE ?');
      params.push(`%${client.trim().toLowerCase()}%`);
    }
    if (payment_status) {
      const statuses = String(payment_status).split(',').map(s => s.trim()).filter(Boolean);
      if (statuses.length === 1) {
        conditions.push('fv.payment_status = ?');
        params.push(statuses[0]);
      } else if (statuses.length > 1) {
        conditions.push(`fv.payment_status IN (${statuses.map(() => '?').join(',')})`);
        params.push(...statuses);
      }
    }
    if (from) {
      conditions.push('fv.date >= ?');
      params.push(from);
    }
    if (to) {
      conditions.push('fv.date < DATE_ADD(?, INTERVAL 1 DAY)');
      params.push(to);
    }

    if (conditions.length > 0) sql += ' WHERE ' + conditions.join(' AND ');
    sql += ' ORDER BY fv.date DESC, fv.id DESC';

    const [rows] = await pool.query(sql, params);

    let htM = 0;
    let taxM = 0;
    let ttcM = 0;
    let timbreM = 0;
    let netM = 0;
    let paidM = 0;
    for (const r of rows) {
      htM += toMillimes(r.total_ht);
      taxM += toMillimes(r.total_tax);
      ttcM += toMillimes(r.total_ttc);
      timbreM += toMillimes(r.timbre_fiscal);
      netM += toMillimes(r.net_a_payer);
      paidM += toMillimes(r.amount_paid);
    }

    const summary = {
      count: rows.length,
      total_ht: fromMillimes(htM),
      total_tax: fromMillimes(taxM),
      total_ttc: fromMillimes(ttcM),
      total_timbre: fromMillimes(timbreM),
      net_a_payer: fromMillimes(netM),
      total_paid: fromMillimes(paidM),
      total_remaining: fromMillimes(Math.max(0, netM - paidM)),
    };

    res.json({ success: true, data: rows, summary });
  } catch (err) {
    next(err);
  }
};

// ─── GET /api/factures-vente/:id — Get one invoice with lines ───────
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

// ─── PUT /api/factures-vente/:id — Edit (B1-safe) ───────────────────
exports.update = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const { client_id, date, bl_reference, payment_status, amount_paid, lines, tva_active, timbre_fiscal } = req.body;
    const factureId = req.params.id;
    const hasLines = lines !== undefined;

    if (hasLines && (!Array.isArray(lines) || lines.length === 0)) {
      return res.status(400).json({ success: false, error: 'At least one line is required' });
    }

    let parsedDate = null;
    if (date !== undefined && date !== null && date !== '') {
      parsedDate = parseInvoiceDate(date);
      if (parsedDate.error) {
        return res.status(400).json({ success: false, error: parsedDate.error });
      }
    }

    await conn.beginTransaction();

    const [existing] = await conn.query(
      'SELECT id, client_id, date, bl_reference, tva_active, timbre_fiscal, net_a_payer, payment_status, amount_paid FROM factures_vente WHERE id = ? FOR UPDATE',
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

      const timbre = timbre_fiscal !== undefined && timbre_fiscal !== null && timbre_fiscal !== ''
        ? round3(timbre_fiscal)
        : round3(cur.timbre_fiscal);
      if (!Number.isFinite(timbre) || timbre < 0) {
        await conn.rollback();
        return res.status(400).json({ success: false, error: 'timbre_fiscal must be >= 0' });
      }

      // Restore old stock and delete old lines
      const [oldLines] = await conn.query('SELECT variant_id, quantity FROM facture_vente_lignes WHERE facture_id = ?', [factureId]);
      for (const ol of oldLines) {
        await conn.query(
          'UPDATE product_variants SET stock_quantity = stock_quantity + ? WHERE id = ?',
          [ol.quantity, ol.variant_id]
        );
      }
      await conn.query('DELETE FROM facture_vente_lignes WHERE facture_id = ?', [factureId]);

      const rawLines = [];
      for (const line of lines) {
        const qty = Number(line.quantity);
        if (!line.variant_id || !Number.isInteger(qty) || qty <= 0) {
          await conn.rollback();
          return res.status(400).json({ success: false, error: 'Each line needs variant_id and integer quantity > 0' });
        }

        const [variants] = await conn.query(
          'SELECT id, selling_price_ttc, selling_price_ht, tax_rate, stock_quantity FROM product_variants WHERE id = ? FOR UPDATE',
          [line.variant_id]
        );
        if (variants.length === 0) {
          await conn.rollback();
          return res.status(400).json({ success: false, error: `Variant ${line.variant_id} not found` });
        }

        const variant = variants[0];
        if (qty > variant.stock_quantity) {
          await conn.rollback();
          return res.status(400).json({
            success: false,
            error: `Insufficient stock for variant ${line.variant_id}: requested ${qty}, available ${variant.stock_quantity}`,
          });
        }

        let unitPriceTtc;
        if (line.unit_price_ttc !== undefined && line.unit_price_ttc !== null && line.unit_price_ttc !== '') {
          unitPriceTtc = Number(line.unit_price_ttc);
        } else if (line.unit_price_ht !== undefined && line.unit_price_ht !== null && line.unit_price_ht !== '') {
          unitPriceTtc = htToTtc(line.unit_price_ht, variant.tax_rate);
        } else {
          unitPriceTtc = Number(variant.selling_price_ttc);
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

      const calc = computeInvoice(rawLines, { tvaActive: isTvaActive, timbre });
      const pay = resolvePayment(
        payment_status !== undefined ? payment_status : cur.payment_status,
        amount_paid !== undefined ? amount_paid : cur.amount_paid,
        calc.net_a_payer
      );
      if (pay.error) {
        await conn.rollback();
        return res.status(400).json({ success: false, error: pay.error });
      }

      for (let i = 0; i < rawLines.length; i++) {
        const rl = rawLines[i];
        const cl = calc.lines[i];
        await conn.query(
          `INSERT INTO facture_vente_lignes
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
          'UPDATE product_variants SET stock_quantity = stock_quantity - ? WHERE id = ?',
          [rl.quantity, rl.variant_id]
        );
      }

      const nextBl = bl_reference !== undefined
        ? (bl_reference && String(bl_reference).trim() !== '' ? String(bl_reference).trim() : null)
        : cur.bl_reference;

      await conn.query(
        `UPDATE factures_vente
         SET client_id = ?, bl_reference = ?, date = ?, total_ht = ?, total_tax = ?, total_ttc = ?,
             timbre_fiscal = ?, net_a_payer = ?, payment_status = ?, amount_paid = ?, tva_active = ?
         WHERE id = ?`,
        [
          client_id || cur.client_id,
          nextBl,
          parsedDate ? parsedDate.dateValue : cur.date,
          calc.total_ht,
          calc.total_tax,
          calc.total_ttc,
          calc.timbre_fiscal,
          calc.net_a_payer,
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
      const pay = resolvePayment(nextStatus, nextAmount, cur.net_a_payer);
      if (pay.error) {
        await conn.rollback();
        return res.status(400).json({ success: false, error: pay.error });
      }

      const nextBl = bl_reference !== undefined
        ? (bl_reference && String(bl_reference).trim() !== '' ? String(bl_reference).trim() : null)
        : cur.bl_reference;

      await conn.query(
        `UPDATE factures_vente
         SET client_id = ?, bl_reference = ?, date = ?, payment_status = ?, amount_paid = ?
         WHERE id = ?`,
        [
          client_id || cur.client_id,
          nextBl,
          parsedDate ? parsedDate.dateValue : cur.date,
          pay.status,
          pay.amountPaid,
          factureId,
        ]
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

// ─── DELETE /api/factures-vente/:id — Delete and restore stock ──────
exports.remove = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const factureId = req.params.id;

    await conn.beginTransaction();

    const [existing] = await conn.query('SELECT id FROM factures_vente WHERE id = ? FOR UPDATE', [factureId]);
    if (existing.length === 0) {
      await conn.rollback();
      return res.status(404).json({ success: false, error: 'Invoice not found' });
    }

    const [lines] = await conn.query('SELECT variant_id, quantity FROM facture_vente_lignes WHERE facture_id = ?', [factureId]);
    for (const line of lines) {
      await conn.query(
        'UPDATE product_variants SET stock_quantity = stock_quantity + ? WHERE id = ?',
        [line.quantity, line.variant_id]
      );
    }

    await conn.query('DELETE FROM factures_vente WHERE id = ?', [factureId]);

    await conn.commit();
    res.json({ success: true, message: 'Sales invoice deleted, stock restored' });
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
    `SELECT fv.*, cl.name AS client_name, cl.address AS client_address,
            cl.matricule_fiscal AS client_matricule_fiscal, cl.phone AS client_phone
     FROM factures_vente fv
     JOIN clients cl ON fv.client_id = cl.id
     WHERE fv.id = ?`,
    [factureId]
  );
  if (headers.length === 0) return null;

  const [lines] = await pool.query(
    `SELECT fvl.*, p.name AS product_name, pv.size_value, pv.size_unit, pv.reference
     FROM facture_vente_lignes fvl
     JOIN product_variants pv ON fvl.variant_id = pv.id
     JOIN products p ON pv.product_id = p.id
     WHERE fvl.facture_id = ?
     ORDER BY fvl.id`,
    [factureId]
  );

  const tva_summary = buildTvaSummaryFromLines(lines, Boolean(headers[0].tva_active));
  return { ...headers[0], tva_summary, lines };
}
