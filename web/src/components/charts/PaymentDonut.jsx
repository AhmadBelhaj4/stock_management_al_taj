import { fmtDT } from '../../utils/money';

const SEGMENTS = [
  { key: 'paid', label: 'Payé', color: 'var(--success)' },
  { key: 'partial', label: 'Partiel', color: 'var(--warning)' },
  { key: 'unpaid', label: 'Impayé', color: 'var(--danger)' },
];

export default function PaymentDonut({ split }) {
  const data = split || {
    paid: { count: 0, amount: '0.000' },
    partial: { count: 0, amount: '0.000' },
    unpaid: { count: 0, amount: '0.000' },
  };

  const total = SEGMENTS.reduce((sum, s) => sum + Number(data[s.key]?.amount || 0), 0);
  const r = 54;
  const c = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
      <svg viewBox="0 0 150 150" style={{ width: 150, height: 150 }}>
        <circle cx="75" cy="75" r={r} fill="none" stroke="var(--border)" strokeWidth="18" />
        {total > 0 &&
          SEGMENTS.map(seg => {
            const val = Number(data[seg.key]?.amount || 0);
            const len = (val / total) * c;
            const dash = `${len} ${c - len}`;
            const curOffset = offset;
            offset += len;
            return (
              <circle
                key={seg.key}
                cx="75"
                cy="75"
                r={r}
                fill="none"
                stroke={seg.color}
                strokeWidth="18"
                strokeDasharray={dash}
                strokeDashoffset={-curOffset}
                transform="rotate(-90 75 75)"
              >
                <title>{`${seg.label} : ${fmtDT(val)} (${data[seg.key]?.count || 0})`}</title>
              </circle>
            );
          })}
        <text x="75" y="70" textAnchor="middle" fontSize="10" fill="var(--text-muted)">TOTAL</text>
        <text x="75" y="88" textAnchor="middle" fontSize="12" fontWeight="700" fill="var(--text-primary)">
          {total > 0 ? fmtDT(total) : '0,000 DT'}
        </text>
      </svg>

      <div style={{ width: '100%', display: 'grid', gap: 6 }}>
        {SEGMENTS.map(seg => {
          const item = data[seg.key] || { count: 0, amount: '0.000' };
          return (
            <div key={seg.key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.82rem' }}>
              <span className="flex items-center gap-2">
                <span style={{ width: 10, height: 10, borderRadius: '50%', background: seg.color, display: 'inline-block' }} />
                <span>{seg.label} ({item.count})</span>
              </span>
              <span style={{ fontWeight: 600 }}>{fmtDT(item.amount)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
