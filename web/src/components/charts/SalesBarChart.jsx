import { fmtDT } from '../../utils/money';

export default function SalesBarChart({ data, mode }) {
  const items = Array.isArray(data) ? data : [];
  if (items.length === 0) {
    return <div className="empty-state" style={{ padding: 32 }}><p>Aucune donnée sur la période</p></div>;
  }

  const values = items.map(d => Number(d.revenue || 0));
  const max = Math.max(...values, 1);
  const w = 640;
  const h = 190;
  const padL = 8;
  const padR = 8;
  const padT = 14;
  const padB = 26;
  const chartW = w - padL - padR;
  const chartH = h - padT - padB;
  const step = chartW / items.length;
  const barW = Math.max(3, Math.min(28, step * 0.68));

  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: 'auto', display: 'block' }} role="img" aria-label="Graphique des ventes">
      <line x1={padL} y1={padT + chartH} x2={w - padR} y2={padT + chartH} stroke="var(--border)" strokeWidth="1" />
      {items.map((item, idx) => {
        const val = Number(item.revenue || 0);
        const barH = Math.max(val > 0 ? 3 : 0, (val / max) * chartH);
        const x = padL + idx * step + (step - barW) / 2;
        const y = padT + chartH - barH;
        const rawLabel = mode === 'months' ? item.month : item.date;
        const showTick =
          items.length <= 12 ||
          idx === 0 ||
          idx === items.length - 1 ||
          idx % Math.ceil(items.length / 6) === 0;
        const shortTick = mode === 'months' ? rawLabel.slice(2) : rawLabel.slice(5);
        return (
          <g key={rawLabel}>
            <rect
              x={x}
              y={y}
              width={barW}
              height={barH}
              rx={3}
              fill={val > 0 ? 'var(--accent)' : 'var(--border)'}
              opacity={val > 0 ? 0.9 : 0.4}
            >
              <title>{`${rawLabel} : ${fmtDT(val)}`}</title>
            </rect>
            {showTick && (
              <text
                x={x + barW / 2}
                y={h - 6}
                textAnchor="middle"
                fontSize="10"
                fill="var(--text-muted)"
              >
                {shortTick}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
