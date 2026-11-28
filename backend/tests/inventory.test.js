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

describe('Inventory API (Q2)', async () => {
  const up = await isServerUp();

  it('adjusts stock (+50 -> 95, -5 -> 90, -1000 -> 409), recount, edit, delete, and concurrent double-submit', { skip: !up && 'Backend server not reachable at http://localhost:3000' }, async () => {
    const tag = Date.now();
    const created = {};
    try {
      const cat = await req('POST', '/categories', { name: `__TEST__InvCat_${tag}` });
      created.catId = cat.data.data.id;
      const prod = await req('POST', '/products', { name: `__TEST__InvProd_${tag}`, category_id: created.catId });
      created.prodId = prod.data.data.id;
      const v = await req('POST', `/products/${created.prodId}/variants`, {
        reference: 'INV1',
        size_value: 1,
        size_unit: 'Lt',
        purchase_price_ttc: 1,
        selling_price_ttc: 2,
        tax_rate: 19,
        stock_quantity: 45,
      });
      const vId = v.data.data.id;

      // +50 -> 95
      const r1 = await req('POST', '/inventaire/adjust', { variant_id: vId, delta: 50, note: 'Réception' });
      assert.equal(r1.status, 201);
      assert.equal(r1.data.data.variant.stock_quantity, 95);
      const m1Id = r1.data.data.movement.id;

      // -5 -> 90
      const r2 = await req('POST', '/inventaire/adjust', { variant_id: vId, delta: -5, note: 'Don' });
      assert.equal(r2.status, 201);
      assert.equal(r2.data.data.variant.stock_quantity, 90);
      const m2Id = r2.data.data.movement.id;

      // -1000 -> 409, stock unchanged
      const rBad = await req('POST', '/inventaire/adjust', { variant_id: vId, delta: -1000 });
      assert.equal(rBad.status, 409);
      const listAfterBad = await req('GET', '/variants');
      const foundAfterBad = listAfterBad.data.data.find(x => x.id === vId);
      assert.equal(foundAfterBad.stock_quantity, 90);

      // set_to recount -> 100 (delta +10)
      const rRecount = await req('POST', '/inventaire/adjust', { variant_id: vId, set_to: 100, note: 'Recount' });
      assert.equal(rRecount.status, 201);
      assert.equal(rRecount.data.data.variant.stock_quantity, 100);
      assert.equal(rRecount.data.data.movement.kind, 'recount');
      assert.equal(rRecount.data.data.movement.delta, 10);

      // Edit m2 (-5 -> -15) => stock 100 - (-5) + (-15) = 90
      const rEdit = await req('PUT', `/inventaire/movements/${m2Id}`, { delta: -15, note: 'Updated' });
      assert.equal(rEdit.status, 200);
      assert.equal(rEdit.data.data.delta, -15);

      // Delete m2 (-15) => stock 90 - (-15) = 105
      const rDel = await req('DELETE', `/inventaire/movements/${m2Id}`);
      assert.equal(rDel.status, 200);

      // Concurrent double-submit (+10 and +20 in parallel) => 105 + 30 = 135
      const [c1, c2] = await Promise.all([
        req('POST', '/inventaire/adjust', { variant_id: vId, delta: 10 }),
        req('POST', '/inventaire/adjust', { variant_id: vId, delta: 20 }),
      ]);
      assert.equal(c1.status, 201);
      assert.equal(c2.status, 201);
      const finalList = await req('GET', '/variants');
      const finalVar = finalList.data.data.find(x => x.id === vId);
      assert.equal(finalVar.stock_quantity, 135);

      // Verify movements list filter
      const movs = await req('GET', `/inventaire/movements?variant_id=${vId}`);
      assert.equal(movs.status, 200);
      assert.ok(movs.data.data.some(m => m.id === m1Id));
    } finally {
      if (created.prodId) await req('DELETE', `/products/${created.prodId}`);
      if (created.catId) await req('DELETE', `/categories/${created.catId}`);
    }
  });
});
