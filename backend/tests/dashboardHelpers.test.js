const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { zeroFillDays, zeroFillMonths, calcDeltaPct } = require('../utils/dashboardHelpers');

describe('dashboardHelpers', () => {
  it('zero-fills days series', () => {
    const res = zeroFillDays([{ date: '2026-11-26', revenue: 120.5 }], 3, '2026-11-28');
    assert.deepEqual(res, [
      { date: '2026-11-26', revenue: '120.500' },
      { date: '2026-11-27', revenue: '0.000' },
      { date: '2026-11-28', revenue: '0.000' },
    ]);
  });

  it('zero-fills 12 months series', () => {
    const res = zeroFillMonths([{ month: '2026-11', revenue: 500 }], 3, '2026-11-28');
    assert.deepEqual(res, [
      { month: '2026-09', revenue: '0.000' },
      { month: '2026-10', revenue: '0.000' },
      { month: '2026-11', revenue: '500.000' },
    ]);
  });

  it('computes delta percentage safely', () => {
    assert.equal(calcDeltaPct(150, 100), 50);
    assert.equal(calcDeltaPct(75, 100), -25);
    assert.equal(calcDeltaPct(100, 0), null);
  });
});
