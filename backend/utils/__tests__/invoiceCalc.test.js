const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { round3 } = require('../money');
const { computeInvoice } = require('../invoiceCalc');

describe('money & invoiceCalc', () => {
  it('G-1: reproduces golden sample invoice (141.189 DT)', () => {
    const res = computeInvoice(
      [
        { quantity: 30, unit_price_ttc: 3.7, tax_rate: 19 },
        { quantity: 8, unit_price_ttc: 3.65, tax_rate: 19 },
      ],
      { tvaActive: true, timbre: 1 }
    );

    assert.equal(res.lines[0].unit_price_ht, 3.109);
    assert.equal(res.lines[0].line_total_ht, 93.27);
    assert.equal(res.lines[1].unit_price_ht, 3.067);
    assert.equal(res.lines[1].line_total_ht, 24.536);
    assert.equal(res.total_ht, 117.806);
    assert.deepEqual(res.tva_summary, [{ rate: 19, base: 117.806, amount: 22.383 }]);
    assert.equal(res.total_tax, 22.383);
    assert.equal(res.total_ttc, 140.189);
    assert.equal(res.timbre_fiscal, 1);
    assert.equal(res.net_a_payer, 141.189);
  });

  it('G-2: handles mixed TVA rates', () => {
    const res = computeInvoice(
      [
        { quantity: 10, unit_price_ttc: 1.19, tax_rate: 19 },
        { quantity: 5, unit_price_ttc: 1.07, tax_rate: 7 },
      ],
      { tvaActive: true, timbre: 1 }
    );

    assert.equal(res.lines[0].line_total_ht, 10);
    assert.equal(res.lines[1].line_total_ht, 5);
    assert.equal(res.total_ht, 15);
    assert.deepEqual(res.tva_summary, [
      { rate: 7, base: 5, amount: 0.35 },
      { rate: 19, base: 10, amount: 1.9 },
    ]);
    assert.equal(res.total_tax, 2.25);
    assert.equal(res.total_ttc, 17.25);
    assert.equal(res.net_a_payer, 18.25);
  });

  it('G-3: handles TVA off (tvaActive=false)', () => {
    const res = computeInvoice(
      [{ quantity: 10, unit_price_ttc: 3.7, tax_rate: 19 }],
      { tvaActive: false, timbre: 0 }
    );

    assert.equal(res.lines[0].unit_price_ht, 3.109);
    assert.equal(res.lines[0].tax_rate, 0);
    assert.equal(res.lines[0].line_total_ht, 31.09);
    assert.deepEqual(res.tva_summary, []);
    assert.equal(res.total_tax, 0);
    assert.equal(res.total_ttc, 31.09);
    assert.equal(res.net_a_payer, 31.09);
  });

  it('G-4: round3 half-up and float artefacts', () => {
    assert.equal(round3(1.0005), 1.001);
    assert.equal(round3(2.0005), 2.001);
    assert.equal(round3(0.1 + 0.2), 0.3);
  });
});
