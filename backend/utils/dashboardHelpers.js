function formatYmdUtc(d) {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function zeroFillDays(rows, days, todayStr) {
  const map = new Map();
  for (const r of rows || []) {
    const key = typeof r.date === 'string' ? r.date.slice(0, 10) : formatYmdUtc(new Date(r.date));
    map.set(key, Number(r.revenue || 0).toFixed(3));
  }
  const base = todayStr ? new Date(`${todayStr}T00:00:00Z`) : new Date();
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(base.getTime());
    d.setUTCDate(d.getUTCDate() - i);
    const key = formatYmdUtc(d);
    out.push({ date: key, revenue: map.get(key) || '0.000' });
  }
  return out;
}

function zeroFillMonths(rows, count = 12, todayStr) {
  const map = new Map();
  for (const r of rows || []) {
    map.set(String(r.month), Number(r.revenue || 0).toFixed(3));
  }
  const base = todayStr ? new Date(`${todayStr.slice(0, 7)}-01T00:00:00Z`) : new Date();
  const startY = base.getUTCFullYear();
  const startM = base.getUTCMonth();
  const out = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(startY, startM - i, 1));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    out.push({ month: key, revenue: map.get(key) || '0.000' });
  }
  return out;
}

function calcDeltaPct(current, prev) {
  const c = Number(current);
  const p = Number(prev);
  if (!Number.isFinite(p) || p <= 0) return null;
  return Number((((c - p) / p) * 100).toFixed(1));
}

module.exports = {
  zeroFillDays,
  zeroFillMonths,
  calcDeltaPct,
};
