import { useState } from 'react';
import { fmtDT, fromMillimes, htToTtc, parseNum, round3, toMillimes, ttcToHt } from '../utils/money';

const QUICK_RATES = [0, 7, 13, 19];

export default function TvaCalculator() {
  const [amountStr, setAmountStr] = useState('');
  const [rateStr, setRateStr] = useState('19');
  const [mode, setMode] = useState('ht_to_ttc'); // 'ht_to_ttc' | 'ttc_to_ht'
  const [copiedKey, setCopiedKey] = useState('');

  const amount = parseNum(amountStr);
  const rate = parseNum(rateStr);
  const valid = Number.isFinite(amount) && amount >= 0 && Number.isFinite(rate) && rate >= 0 && rate <= 100;

  let htVal = null;
  let tvaVal = null;
  let ttcVal = null;

  if (valid) {
    if (mode === 'ht_to_ttc') {
      htVal = round3(amount);
      ttcVal = htToTtc(htVal, rate);
      tvaVal = fromMillimes(toMillimes(ttcVal) - toMillimes(htVal));
    } else {
      ttcVal = round3(amount);
      htVal = ttcToHt(ttcVal, rate);
      tvaVal = fromMillimes(toMillimes(ttcVal) - toMillimes(htVal));
    }
  }

  const copyVal = (key, val) => {
    if (val === null) return;
    const text = round3(val).toFixed(3);
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(k => (k === key ? '' : k)), 1200);
  };

  return (
    <div>
      <div className="filter-tabs" style={{ marginBottom: 16 }}>
        <button
          type="button"
          className={`filter-tab ${mode === 'ht_to_ttc' ? 'active' : ''}`}
          onClick={() => setMode('ht_to_ttc')}
        >
          HT → TTC
        </button>
        <button
          type="button"
          className={`filter-tab ${mode === 'ttc_to_ht' ? 'active' : ''}`}
          onClick={() => setMode('ttc_to_ht')}
        >
          TTC → HT
        </button>
      </div>

      <div className="form-grid-2" style={{ marginBottom: 16 }}>
        <div className="form-group">
          <label className="form-label">{mode === 'ht_to_ttc' ? 'Montant HT (DT)' : 'Montant TTC (DT)'}</label>
          <input
            className="form-input"
            type="text"
            placeholder="e.g. 3,700"
            value={amountStr}
            onChange={e => setAmountStr(e.target.value)}
            autoFocus
          />
        </div>
        <div className="form-group">
          <label className="form-label">TVA (%)</label>
          <input
            className="form-input"
            type="text"
            value={rateStr}
            onChange={e => setRateStr(e.target.value)}
          />
          <div className="flex gap-2" style={{ marginTop: 6 }}>
            {QUICK_RATES.map(r => (
              <button
                key={r}
                type="button"
                className={`btn btn-sm ${Number(rate) === r ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => setRateStr(String(r))}
              >
                {r}%
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="totals-box" style={{ marginTop: 0 }}>
        {[
          { key: 'ht', label: 'Montant HT', val: htVal },
          { key: 'tva', label: 'Montant TVA', val: tvaVal },
          { key: 'ttc', label: 'Montant TTC', val: ttcVal, bold: true },
        ].map(row => (
          <div
            key={row.key}
            className={`totals-row${row.bold ? ' total-ttc' : ''}`}
            style={{ alignItems: 'center' }}
          >
            <span>{row.label}</span>
            <div className="flex items-center gap-2">
              <span>{row.val !== null ? fmtDT(row.val) : '—'}</span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={row.val === null}
                onClick={() => copyVal(row.key, row.val)}
                title="Copy value"
              >
                {copiedKey === row.key ? '✓' : '📋'}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
