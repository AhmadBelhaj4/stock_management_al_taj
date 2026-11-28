import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { round3, fmt3, fmtDT, parseNum } from './money.js';
import { computeInvoice } from './invoiceCalc.js';
import { amountToFrenchWords } from './numberToFrench.js';

describe('frontend money & invoiceCalc', () => {
  it('G-1: reproduces golden sample invoice (141.189 DT)', () => {
    const res = computeInvoice(
      [
        { quantity: 30, unit_price_ttc: 3.7, tax_rate: 19 },
        { quantity: 8, unit_price_ttc: 3.65, tax_rate: 19 },
      ],
      { tvaActive: true, timbre: 1 }
    );
    assert.equal(res.lines[0].unit_price_ht, 3.109);
    assert.equal(res.lines[1].unit_price_ht, 3.067);
    assert.equal(res.total_ht, 117.806);
    assert.equal(res.total_tax, 22.383);
    assert.equal(res.total_ttc, 140.189);
    assert.equal(res.net_a_payer, 141.189);
    assert.equal(fmtDT(res.net_a_payer), '141,189 DT');
    assert.equal(fmt3(1234.5), '1 234,500');
  });

  it('G-2: handles mixed TVA rates', () => {
    const res = computeInvoice(
      [
        { quantity: 10, unit_price_ttc: 1.19, tax_rate: 19 },
        { quantity: 5, unit_price_ttc: 1.07, tax_rate: 7 },
      ],
      { tvaActive: true, timbre: 1 }
    );
    assert.equal(res.total_ht, 15);
    assert.equal(res.total_tax, 2.25);
    assert.equal(res.total_ttc, 17.25);
    assert.equal(res.net_a_payer, 18.25);
  });

  it('G-3: handles TVA off', () => {
    const res = computeInvoice(
      [{ quantity: 10, unit_price_ttc: 3.7, tax_rate: 19 }],
      { tvaActive: false, timbre: 0 }
    );
    assert.equal(res.total_ht, 31.09);
    assert.equal(res.total_tax, 0);
    assert.equal(res.net_a_payer, 31.09);
  });

  it('G-4: round3 and parseNum', () => {
    assert.equal(round3(1.0005), 1.001);
    assert.equal(round3(2.0005), 2.001);
    assert.equal(round3(0.1 + 0.2), 0.3);
    assert.equal(parseNum('3,7'), 3.7);
    assert.equal(parseNum('1 234,500'), 1234.5);
    assert.ok(Number.isNaN(parseNum('abc')));
  });
});

describe('amountToFrenchWords', () => {
  const cases = [
    [141.189, 'cent quarante et un dinars cent quatre-vingt-neuf millimes'],
    [1, 'un dinar'],
    [1.001, 'un dinar un millime'],
    [0.5, 'cinq cents millimes'],
    [80, 'quatre-vingts dinars'],
    [81, 'quatre-vingt-un dinars'],
    [71, 'soixante et onze dinars'],
    [91, 'quatre-vingt-onze dinars'],
    [200, 'deux cents dinars'],
    [201, 'deux cent un dinars'],
    [1000, 'mille dinars'],
    [1200, 'mille deux cents dinars'],
    [80000, 'quatre-vingt mille dinars'],
    [1000000, 'un million de dinars'],
  ];

  for (const [val, expected] of cases) {
    it(`${val} -> ${expected}`, () => {
      assert.equal(amountToFrenchWords(val), expected);
    });
  }
});
