import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../api';
import { fmtDT, fromMillimes, toMillimes } from '../utils/money';
import SalesBarChart from '../components/charts/SalesBarChart';
import PaymentDonut from '../components/charts/PaymentDonut';

function todayYmd() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function firstOfMonthYmd() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

function deltaChip(current, prev) {
  const c = Number(current);
  const p = Number(prev);
  if (!Number.isFinite(p) || p <= 0) {
    return <span className="dash-delta muted">—</span>;
  }
  const pct = ((c - p) / p) * 100;
  const up = pct >= 0;
  return (
    <span className={`dash-delta ${up ? 'up' : 'down'}`}>
      {up ? '▲' : '▼'} {Math.abs(pct).toFixed(1)}%
    </span>
  );
}

export default function Dashboard() {
  const navigate = useNavigate();
  const [days, setDays] = useState(30);
  const [chartMode, setChartMode] = useState('days'); // 'days' | 'months'
  const [activityTab, setActivityTab] = useState('invoices'); // 'invoices' | 'movements'
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const r = await api.get(`/dashboard?days=${days}`);
      setData(r.data.data);
      setError('');
    } catch (e) {
      setError(e.response?.data?.error || e.message || 'Erreur chargement dashboard');
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        load();
      }
    }, 60000);
    return () => clearInterval(timer);
  }, [load]);

  const dateLabel = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());

  const today = todayYmd();
  const monthStart = firstOfMonthYmd();

  if (loading && !data) {
    return (
      <div>
        <div className="page-header">
          <div>
            <h2 className="page-title">Bonjour 👋</h2>
            <p className="page-subtitle">{dateLabel}</p>
          </div>
        </div>
        <div className="dash-kpi-grid">
          {[1, 2, 3, 4, 5, 6].map(i => (
            <div key={i} className="card dash-skeleton" style={{ height: 112 }} />
          ))}
        </div>
        <div className="dash-charts-grid">
          <div className="card dash-skeleton" style={{ height: 260 }} />
          <div className="card dash-skeleton" style={{ height: 260 }} />
        </div>
      </div>
    );
  }

  const d = data;
  const series = chartMode === 'months' ? d.series_months : d.series_days;
  const periodTotalM = series.reduce((acc, s) => acc + toMillimes(s.revenue), 0);
  const periodTotal = fromMillimes(periodTotalM);
  const periodAvg = series.length > 0 ? periodTotal / series.length : 0;

  const stockCostM = toMillimes(d.stock.value_cost_ttc);
  const stockSellM = toMillimes(d.stock.value_sell_ttc);
  const stockPotentialGain = fromMillimes(Math.max(0, stockSellM - stockCostM));
  const maxTopProd = Math.max(...d.top_products.map(p => Number(p.revenue || 0)), 1);

  return (
    <div>
      <div className="page-header" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 className="page-title">Bonjour 👋</h2>
          <p className="page-subtitle">{dateLabel}</p>
        </div>
        <div className="flex items-center gap-2" style={{ flexWrap: 'wrap' }}>
          <div className="filter-tabs">
            {[7, 30, 90].map(p => (
              <button
                key={p}
                type="button"
                className={`filter-tab ${days === p ? 'active' : ''}`}
                onClick={() => setDays(p)}
              >
                {p}j
              </button>
            ))}
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={load} title="Rafraîchir">↻</button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate('/factures-vente')}>＋ Nouvelle facture</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/inventaire')}>📦 Ajuster le stock</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => window.dispatchEvent(new CustomEvent('open-tva-calc'))}>🧮 Calculatrice</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/clients')}>＋ Client</button>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {/* KPI Cards */}
      <div className="dash-kpi-grid">
        <div className="stat-card dash-kpi" onClick={() => navigate(`/factures-vente?from=${today}&to=${today}`)}>
          <div className="stat-label">CA aujourd’hui</div>
          <div className="dash-kpi-val">{fmtDT(d.today.revenue)}</div>
          <div className="text-muted">{d.today.invoices} facture(s)</div>
        </div>

        <div className="stat-card dash-kpi" onClick={() => navigate(`/factures-vente?from=${monthStart}&to=${today}`)}>
          <div className="flex items-center" style={{ justifyContent: 'space-between' }}>
            <div className="stat-label" style={{ marginBottom: 0 }}>CA du mois</div>
            {deltaChip(d.month.revenue, d.month.revenue_prev)}
          </div>
          <div className="dash-kpi-val" style={{ marginTop: 8 }}>{fmtDT(d.month.revenue)}</div>
          <div className="text-muted">{d.month.invoices} facture(s)</div>
        </div>

        <div className="stat-card dash-kpi" onClick={() => navigate('/factures-vente?payment_status=unpaid,partial')}>
          <div className="stat-label">À encaisser</div>
          <div className="dash-kpi-val" style={{ color: Number(d.receivables.total) > 0 ? 'var(--danger)' : 'var(--success)' }}>
            {fmtDT(d.receivables.total)}
          </div>
          <div className="text-muted" style={{ color: d.receivables.oldest_days > 30 ? 'var(--danger)' : undefined }}>
            {d.receivables.invoices} impayée(s) · plus ancienne : {d.receivables.oldest_days} j
          </div>
        </div>

        <div className="stat-card dash-kpi" onClick={() => navigate('/inventaire')}>
          <div className="stat-label">Valeur du stock</div>
          <div className="dash-kpi-val">{fmtDT(d.stock.value_cost_ttc)}</div>
          <div className="text-muted">Vente : {fmtDT(d.stock.value_sell_ttc)} (+{fmtDT(stockPotentialGain)})</div>
        </div>

        <div
          className="stat-card dash-kpi"
          title="computed with the current purchase price"
          onClick={() => navigate('/products')}
        >
          <div className="stat-label">Marge estimée (HT)</div>
          <div className="dash-kpi-val" style={{ color: 'var(--success)' }}>{fmtDT(d.month.est_margin_ht)}</div>
          <div className="text-muted">Mois en cours · prix achat actuel</div>
        </div>

        <div className="stat-card dash-kpi" onClick={() => navigate('/calculatrice-tva')}>
          <div className="flex items-center" style={{ justifyContent: 'space-between' }}>
            <div className="stat-label" style={{ marginBottom: 0 }}>TVA collectée</div>
            {deltaChip(d.month.tva_collected, d.month.tva_collected_prev)}
          </div>
          <div className="dash-kpi-val" style={{ marginTop: 8 }}>{fmtDT(d.month.tva_collected)}</div>
          <div className="text-muted">Mois en cours</div>
        </div>
      </div>

      {/* Charts row */}
      <div className="dash-charts-grid">
        <div className="card" style={{ padding: 20 }}>
          <div className="flex items-center" style={{ justifyContent: 'space-between', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
            <div>
              <div style={{ fontWeight: 700 }}>Évolution des ventes</div>
              <div className="text-muted">
                Total : <b>{fmtDT(periodTotal)}</b> · Moyenne : <b>{fmtDT(periodAvg)}</b> / {chartMode === 'months' ? 'mois' : 'jour'}
              </div>
            </div>
            <div className="filter-tabs">
              <button type="button" className={`filter-tab ${chartMode === 'days' ? 'active' : ''}`} onClick={() => setChartMode('days')}>Jours</button>
              <button type="button" className={`filter-tab ${chartMode === 'months' ? 'active' : ''}`} onClick={() => setChartMode('months')}>12 mois</button>
            </div>
          </div>
          <SalesBarChart data={series} mode={chartMode} />
        </div>

        <div className="card" style={{ padding: 20 }}>
          <div style={{ fontWeight: 700, marginBottom: 12 }}>Répartition paiements</div>
          <PaymentDonut split={d.payment_split} />
        </div>
      </div>

      {/* 3 Compact Lists */}
      <div className="dash-lists-grid">
        <div className="card" style={{ padding: 18 }}>
          <div style={{ fontWeight: 700, marginBottom: 12 }}>Top produits ({days}j)</div>
          {d.top_products.length === 0 ? (
            <div className="text-muted">Aucune vente sur la période</div>
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              {d.top_products.map(p => (
                <div key={p.variant_id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', marginBottom: 3 }}>
                    <span className="td-primary">{p.label} ({p.qty})</span>
                    <span style={{ fontWeight: 600 }}>{fmtDT(p.revenue)}</span>
                  </div>
                  <div style={{ height: 6, borderRadius: 3, background: 'var(--bg-hover)', overflow: 'hidden' }}>
                    <div style={{ width: `${Math.round((Number(p.revenue) / maxTopProd) * 100)}%`, height: '100%', background: 'var(--accent)' }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card" style={{ padding: 18 }}>
          <div style={{ fontWeight: 700, marginBottom: 12 }}>Meilleurs clients ({days}j)</div>
          {d.top_clients.length === 0 ? (
            <div className="text-muted">Aucun client sur la période</div>
          ) : (
            <div style={{ display: 'grid', gap: 8 }}>
              {d.top_clients.map(c => (
                <div key={c.client_id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', paddingBottom: 6, borderBottom: '1px solid var(--border)' }}>
                  <span className="td-primary">{c.name} <span className="text-muted">({c.invoices})</span></span>
                  <span style={{ fontWeight: 600 }}>{fmtDT(c.revenue)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card" style={{ padding: 18 }}>
          <div style={{ fontWeight: 700, marginBottom: 12 }}>Plus gros impayés</div>
          {d.debtors.length === 0 ? (
            <div className="text-muted">Aucun impayé ✅</div>
          ) : (
            <div style={{ display: 'grid', gap: 8 }}>
              {d.debtors.map(c => (
                <div key={c.client_id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem', paddingBottom: 6, borderBottom: '1px solid var(--border)' }}>
                  <div>
                    <div className="td-primary">{c.name}</div>
                    <div className="text-muted" style={{ fontSize: '0.75rem' }}>{fmtDT(c.remaining)} · {c.oldest_days}j</div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => navigate(`/factures-vente?client_id=${c.client_id}&payment_status=unpaid,partial`)}
                  >
                    Voir factures
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Stock alerts + Recent activity */}
      <div className="dash-bottom-grid">
        <div className="card" style={{ padding: 18 }}>
          <div className="flex items-center" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
            <div style={{ fontWeight: 700 }}>Alertes de stock</div>
            <span className="text-muted">Seuil ≤ {d.stock.threshold}</span>
          </div>
          {d.stock_alerts.length === 0 ? (
            <div className="text-muted">Tout va bien ✅</div>
          ) : (
            <div style={{ display: 'grid', gap: 8 }}>
              {d.stock_alerts.map(a => (
                <div key={a.variant_id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingBottom: 6, borderBottom: '1px solid var(--border)' }}>
                  <div>
                    <div className="td-primary" style={{ fontSize: '0.86rem' }}>{a.label}</div>
                    <div className="text-muted" style={{ fontSize: '0.76rem' }}>
                      {a.days_left !== null ? `≈ ${a.days_left} jours restants` : 'Stock faible'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`badge ${a.stock <= 0 ? 'badge-danger' : 'badge-warning'}`}>{a.stock}</span>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => navigate(`/inventaire?variant=${a.variant_id}`)}
                    >
                      ＋ Ajuster
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card" style={{ padding: 18 }}>
          <div className="flex items-center" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
            <div style={{ fontWeight: 700 }}>Activité récente</div>
            <div className="filter-tabs">
              <button type="button" className={`filter-tab ${activityTab === 'invoices' ? 'active' : ''}`} onClick={() => setActivityTab('invoices')}>Factures</button>
              <button type="button" className={`filter-tab ${activityTab === 'movements' ? 'active' : ''}`} onClick={() => setActivityTab('movements')}>Stock</button>
            </div>
          </div>

          {activityTab === 'invoices' ? (
            d.recent_invoices.length === 0 ? (
              <div className="text-muted">Aucune facture</div>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                {d.recent_invoices.map(inv => (
                  <div
                    key={inv.id}
                    style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.84rem', paddingBottom: 6, borderBottom: '1px solid var(--border)', cursor: 'pointer' }}
                    onClick={() => navigate('/factures-vente')}
                  >
                    <div>
                      <span style={{ fontWeight: 600 }}>{inv.numero || `#${inv.id}`}</span> · <span className="text-muted">{inv.client_name}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span style={{ fontWeight: 600 }}>{fmtDT(inv.net_a_payer)}</span>
                      <span className={`badge ${inv.payment_status === 'paid' ? 'badge-success' : inv.payment_status === 'partial' ? 'badge-warning' : 'badge-danger'}`}>
                        {inv.payment_status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : d.recent_movements.length === 0 ? (
            <div className="text-muted">Aucun mouvement manuel</div>
          ) : (
            <div style={{ display: 'grid', gap: 8 }}>
              {d.recent_movements.map(m => (
                <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.84rem', paddingBottom: 6, borderBottom: '1px solid var(--border)' }}>
                  <div>
                    <div className="td-primary">{m.label}</div>
                    {m.note && <div className="text-muted" style={{ fontSize: '0.75rem' }}>{m.note}</div>}
                  </div>
                  <span className={`badge ${m.delta >= 0 ? 'badge-success' : 'badge-danger'}`}>
                    {m.delta > 0 ? `+${m.delta}` : `−${Math.abs(m.delta)}`}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Footer chips */}
      <div className="dash-footer-chips">
        <Link className="variant-chip" to="/products">📦 {d.counts.products} produits ({d.counts.variants} variantes)</Link>
        <Link className="variant-chip" to="/clients">👥 {d.counts.clients} clients</Link>
        <Link className="variant-chip" to="/categories">🏷️ {d.counts.categories} catégories</Link>
        <Link className="variant-chip" to="/brands">⭐ {d.counts.brands} marques</Link>
      </div>
    </div>
  );
}
