const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const BASE = 'http://localhost:3000/api';

async function req(method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

async function isServerUp() {
  try {
    const res = await fetch(`${BASE}/db-test`);
    return res.ok;
  } catch {
    return false;
  }
}

describe('API create flows (Q0)', async () => {
  const up = await isServerUp();

  it('creates category, brand, product, variants (TTC->HT), client, invoice (G-1), checks stock & numero, and cleans up', { skip: !up && 'Backend server not reachable at http://localhost:3000' }, async () => {
    const tag = Date.now();
    const created = {};

    try {
      const origSettings = await req('GET', '/settings');
      assert.equal(origSettings.status, 200);
      const origNext = origSettings.data.data.numbering.next_number;

      const cat = await req('POST', '/categories', { name: `__TEST__Cat_${tag}` });
      assert.equal(cat.status, 201);
      created.catId = cat.data.data.id;

      const brand = await req('POST', '/brands', { name: `__TEST__Brand_${tag}` });
      assert.equal(brand.status, 201);
      created.brandId = brand.data.data.id;

      const client = await req('POST', '/clients', { name: `__TEST__Client_${tag}` });
      assert.equal(client.status, 201);
      created.clientId = client.data.data.id;

      const prod = await req('POST', '/products', {
        name: `__TEST__Prod_${tag}`,
        category_id: created.catId,
        brand_id: created.brandId,
      });
      assert.equal(prod.status, 201);
      created.prodId = prod.data.data.id;

      const v1 = await req('POST', `/products/${created.prodId}/variants`, {
        reference: 'T1.5',
        size_value: 1.5,
        size_unit: 'Lt',
        purchase_price_ttc: 3.0,
        selling_price_ttc: 3.7,
        tax_rate: 19,
        stock_quantity: 50,
      });
      assert.equal(v1.status, 201);
      assert.equal(Number(v1.data.data.selling_price_ht), 3.109);
      const v1Id = v1.data.data.id;

      const v2 = await req('POST', `/products/${created.prodId}/variants`, {
        reference: 'Sab1.5',
        size_value: 1.5,
        size_unit: 'Lt',
        purchase_price_ttc: 3.0,
        selling_price_ttc: 3.65,
        tax_rate: 19,
        stock_quantity: 20,
      });
      assert.equal(v2.status, 201);
      const v2Id = v2.data.data.id;

      // Insufficient stock -> 400 with message, does not burn number
      const badInv = await req('POST', '/factures-vente', {
        client_id: created.clientId,
        date: '2026-07-17',
        lines: [{ variant_id: v1Id, quantity: 999 }],
      });
      assert.equal(badInv.status, 400);
      assert.match(badInv.data.error, /Insufficient stock/i);
      const afterBad = await req('GET', '/settings');
      assert.equal(afterBad.data.data.numbering.next_number, origNext);

      // Golden G-1 create
      const inv1 = await req('POST', '/factures-vente', {
        client_id: created.clientId,
        date: '2026-07-17',
        bl_reference: 'BL-2026-000031',
        tva_active: true,
        timbre_fiscal: 1,
        payment_status: 'unpaid',
        lines: [
          { variant_id: v1Id, quantity: 30 },
          { variant_id: v2Id, quantity: 8 },
        ],
      });
      assert.equal(inv1.status, 201);
      created.inv1Id = inv1.data.data.id;
      assert.equal(Number(inv1.data.data.net_a_payer), 141.189);

      // Next invoice increments numero
      const inv2 = await req('POST', '/factures-vente', {
        client_id: created.clientId,
        date: '2026-07-17',
        tva_active: true,
        timbre_fiscal: 1,
        payment_status: 'unpaid',
        lines: [{ variant_id: v1Id, quantity: 1 }],
      });
      assert.equal(inv2.status, 201);
      created.inv2Id = inv2.data.data.id;
      const seq1 = Number(inv1.data.data.numero.split('-').pop());
      const seq2 = Number(inv2.data.data.numero.split('-').pop());
      assert.equal(seq2, seq1 + 1);

      // Header-only PUT keeps lines & totals
      const paid = await req('PUT', `/factures-vente/${created.inv1Id}`, {
        client_id: created.clientId,
        payment_status: 'paid',
      });
      assert.equal(paid.status, 200);
      assert.equal(paid.data.data.lines.length, 2);
      assert.equal(Number(paid.data.data.amount_paid), 141.189);
    } finally {
      if (created.inv1Id) await req('DELETE', `/factures-vente/${created.inv1Id}`);
      if (created.inv2Id) await req('DELETE', `/factures-vente/${created.inv2Id}`);
      if (created.prodId) await req('DELETE', `/products/${created.prodId}`);
      if (created.catId) await req('DELETE', `/categories/${created.catId}`);
      if (created.brandId) await req('DELETE', `/brands/${created.brandId}`);
      if (created.clientId) await req('DELETE', `/clients/${created.clientId}`);
    }
  });
});
