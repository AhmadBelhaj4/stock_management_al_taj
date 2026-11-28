const pool = require('../db');
const path = require('path');
const fs = require('fs');
const { round3, ttcToHt, htToTtc } = require('../utils/money');

function parseVariantInput(body) {
  const {
    reference,
    size_value,
    size_unit,
    purchase_price_ttc,
    selling_price_ttc,
    purchase_price_ht,
    selling_price_ht,
    tax_rate,
    stock_quantity,
    photo_path,
  } = body;

  const taxRate = tax_rate !== undefined && tax_rate !== null && tax_rate !== '' ? Number(tax_rate) : 19;
  if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
    return { error: 'tax_rate must be between 0 and 100' };
  }

  const stockQty =
    stock_quantity !== undefined && stock_quantity !== null && stock_quantity !== ''
      ? Number(stock_quantity)
      : 0;
  if (!Number.isInteger(stockQty) || stockQty < 0) {
    return { error: 'stock_quantity must be an integer >= 0' };
  }

  let pTtc = 0;
  let pHt = 0;
  if (purchase_price_ttc !== undefined && purchase_price_ttc !== null && purchase_price_ttc !== '') {
    pTtc = round3(purchase_price_ttc);
    if (!Number.isFinite(Number(purchase_price_ttc)) || pTtc < 0) {
      return { error: 'purchase_price_ttc must be >= 0' };
    }
    pHt = ttcToHt(pTtc, taxRate);
  } else if (purchase_price_ht !== undefined && purchase_price_ht !== null && purchase_price_ht !== '') {
    pHt = round3(purchase_price_ht);
    if (!Number.isFinite(Number(purchase_price_ht)) || pHt < 0) {
      return { error: 'purchase_price_ht must be >= 0' };
    }
    pTtc = htToTtc(pHt, taxRate);
  }

  let sTtc = 0;
  let sHt = 0;
  if (selling_price_ttc !== undefined && selling_price_ttc !== null && selling_price_ttc !== '') {
    sTtc = round3(selling_price_ttc);
    if (!Number.isFinite(Number(selling_price_ttc)) || sTtc < 0) {
      return { error: 'selling_price_ttc must be >= 0' };
    }
    sHt = ttcToHt(sTtc, taxRate);
  } else if (selling_price_ht !== undefined && selling_price_ht !== null && selling_price_ht !== '') {
    sHt = round3(selling_price_ht);
    if (!Number.isFinite(Number(selling_price_ht)) || sHt < 0) {
      return { error: 'selling_price_ht must be >= 0' };
    }
    sTtc = htToTtc(sHt, taxRate);
  }

  return {
    data: {
      reference: reference ? String(reference).trim() : null,
      size_value: size_value !== undefined && size_value !== '' ? size_value : null,
      size_unit: size_unit ? String(size_unit).trim() : null,
      purchase_price_ht: pHt,
      purchase_price_ttc: pTtc,
      selling_price_ht: sHt,
      selling_price_ttc: sTtc,
      tax_rate: taxRate,
      stock_quantity: stockQty,
      photo_path: photo_path !== undefined ? (photo_path || null) : null,
    },
  };
}

// GET /api/products/:productId/variants — list all variants for a product
exports.getAll = async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      'SELECT * FROM product_variants WHERE product_id = ? ORDER BY id',
      [req.params.productId]
    );
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
};

// GET /api/products/:productId/variants/:id — get one variant
exports.getOne = async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      'SELECT * FROM product_variants WHERE id = ? AND product_id = ?',
      [req.params.id, req.params.productId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Variant not found' });
    }
    res.json({ success: true, data: rows[0] });
  } catch (err) {
    next(err);
  }
};

// POST /api/products/:productId/variants — create a variant
exports.create = async (req, res, next) => {
  try {
    const parsed = parseVariantInput(req.body);
    if (parsed.error) {
      return res.status(400).json({ success: false, error: parsed.error });
    }
    const v = parsed.data;
    const product_id = req.params.productId;

    const [product] = await pool.query('SELECT id FROM products WHERE id = ?', [product_id]);
    if (product.length === 0) {
      return res.status(404).json({ success: false, error: 'Product not found' });
    }

    const [result] = await pool.query(
      `INSERT INTO product_variants
       (product_id, reference, size_value, size_unit, purchase_price_ht, purchase_price_ttc,
        selling_price_ht, selling_price_ttc, tax_rate, stock_quantity, photo_path)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        product_id,
        v.reference,
        v.size_value,
        v.size_unit,
        v.purchase_price_ht,
        v.purchase_price_ttc,
        v.selling_price_ht,
        v.selling_price_ttc,
        v.tax_rate,
        v.stock_quantity,
        v.photo_path,
      ]
    );

    const [created] = await pool.query('SELECT * FROM product_variants WHERE id = ?', [result.insertId]);
    res.status(201).json({ success: true, data: created[0] });
  } catch (err) {
    next(err);
  }
};

// PUT /api/products/:productId/variants/:id — update a variant
exports.update = async (req, res, next) => {
  try {
    const parsed = parseVariantInput(req.body);
    if (parsed.error) {
      return res.status(400).json({ success: false, error: parsed.error });
    }
    const v = parsed.data;

    const [result] = await pool.query(
      `UPDATE product_variants
       SET reference = ?, size_value = ?, size_unit = ?,
           purchase_price_ht = ?, purchase_price_ttc = ?,
           selling_price_ht = ?, selling_price_ttc = ?,
           tax_rate = ?, stock_quantity = ?,
           photo_path = COALESCE(?, photo_path)
       WHERE id = ? AND product_id = ?`,
      [
        v.reference,
        v.size_value,
        v.size_unit,
        v.purchase_price_ht,
        v.purchase_price_ttc,
        v.selling_price_ht,
        v.selling_price_ttc,
        v.tax_rate,
        v.stock_quantity,
        v.photo_path,
        req.params.id,
        req.params.productId,
      ]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, error: 'Variant not found' });
    }

    const [updated] = await pool.query('SELECT * FROM product_variants WHERE id = ?', [req.params.id]);
    res.json({ success: true, data: updated[0] });
  } catch (err) {
    next(err);
  }
};

// DELETE /api/products/:productId/variants/:id — delete (only if not in any invoice line)
exports.remove = async (req, res, next) => {
  try {
    const id = req.params.id;

    const [salesLines] = await pool.query(
      'SELECT COUNT(*) AS count FROM facture_vente_lignes WHERE variant_id = ?', [id]
    );
    const [purchaseLines] = await pool.query(
      'SELECT COUNT(*) AS count FROM facture_achat_lignes WHERE variant_id = ?', [id]
    );

    const total = salesLines[0].count + purchaseLines[0].count;
    if (total > 0) {
      return res.status(409).json({
        success: false,
        error: `Cannot delete: variant is referenced in ${total} invoice line(s)`,
      });
    }

    const [result] = await pool.query(
      'DELETE FROM product_variants WHERE id = ? AND product_id = ?',
      [id, req.params.productId]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, error: 'Variant not found' });
    }
    res.json({ success: true, message: 'Variant deleted' });
  } catch (err) {
    next(err);
  }
};

// POST /api/products/:productId/variants/:id/photo — upload or replace a variant photo
exports.uploadPhoto = async (req, res, next) => {
  try {
    const id = req.params.id;

    const [rows] = await pool.query(
      'SELECT id, photo_path FROM product_variants WHERE id = ? AND product_id = ?',
      [id, req.params.productId]
    );
    if (rows.length === 0) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(404).json({ success: false, error: 'Variant not found' });
    }

    if (rows[0].photo_path) {
      const oldPath = path.join(__dirname, '..', rows[0].photo_path);
      fs.unlink(oldPath, () => {});
    }

    const relativePath = path.join('uploads', 'variants', req.file.filename).replace(/\\/g, '/');

    await pool.query(
      'UPDATE product_variants SET photo_path = ? WHERE id = ?',
      [relativePath, id]
    );

    const [updated] = await pool.query('SELECT * FROM product_variants WHERE id = ?', [id]);
    res.json({ success: true, data: updated[0] });
  } catch (err) {
    if (req.file) fs.unlink(req.file.path, () => {});
    next(err);
  }
};

// DELETE /api/products/:productId/variants/:id/photo — remove a variant photo
exports.deletePhoto = async (req, res, next) => {
  try {
    const id = req.params.id;

    const [rows] = await pool.query(
      'SELECT id, photo_path FROM product_variants WHERE id = ? AND product_id = ?',
      [id, req.params.productId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Variant not found' });
    }
    if (!rows[0].photo_path) {
      return res.status(404).json({ success: false, error: 'This variant has no photo' });
    }

    const filePath = path.join(__dirname, '..', rows[0].photo_path);
    fs.unlink(filePath, () => {});

    await pool.query('UPDATE product_variants SET photo_path = NULL WHERE id = ?', [id]);

    res.json({ success: true, message: 'Photo removed' });
  } catch (err) {
    next(err);
  }
};
