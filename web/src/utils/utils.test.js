import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { round3, fmt3, fmtDT, parseNum } from './money.js';
import { computeInvoice } from './invoiceCalc.js';
import { amountToFrenchWords } from './numberToFrench.js';
import { buildInvoiceHTML } from './invoicePrint.js';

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

describe('invoicePrint stress cases', () => {
  const base = {
    id: 32,
    numero: 'FAC-2026-000032',
    date: '2026-07-17',
    client_name: 'DOYIELD Tunisie',
    total_ht: 117.806,
    total_tax: 22.383,
    total_ttc: 140.189,
    timbre_fiscal: 1,
    net_a_payer: 141.189,
    tva_active: true,
    tva_summary: [{ rate: 19, base: 117.806, amount: 22.383 }],
    lines: [
      {
        reference: 'T1.5',
        product_name: 'TIJANE',
        size_value: 1.5,
        size_unit: 'Lt',
        quantity: 30,
        unit_price_ht: 3.109,
        tax_rate: 19,
        line_total_ht: 93.27,
      },
    ],
  };

  it('omits BL row and M/F when absent, omits TVA table when off, and renders 40 lines', () => {
    const h1 = buildInvoiceHTML(base);
    assert.ok(h1.includes('141,189 DT'));
    assert.ok(!h1.includes('class="bl-row"'));
    assert.ok(!h1.includes('M/F'));

    const hNoTva = buildInvoiceHTML({ ...base, tva_active: false, total_tax: 0, tva_summary: [] });
    assert.ok(!hNoTva.includes('class="tva-table"'));

    const h40 = buildInvoiceHTML({
      ...base,
      lines: Array.from({ length: 40 }, (_, i) => ({ ...base.lines[0], reference: `R${i}` })),
    });
    assert.equal((h40.match(/class="col-num"/g) || []).length, 40);
  });
});
