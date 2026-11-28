import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../api';

const BACKEND = 'http://localhost:3000';
const QUICK_DELTAS = [-10, -5, -1, 1, 5, 10, 50];
const NOTE_CHIPS = ['Réception', 'Perte / casse', 'Usage personnel', 'Don', 'Correction'];

function norm(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function variantLabel(v) {
  const size = v.size_value ? ` ${parseFloat(v.size_value)} ${v.size_unit || ''}`.trimEnd() : '';
  return `${v.product_name}${size}`;
}

function todayYmd() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseIntInput(raw) {
  const s = String(raw ?? '').trim().replace(/\u2212/g, '-');
  if (!/^[+-]?\d+$/.test(s)) return NaN;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : NaN;
}

function stockBadgeClass(qty, threshold) {
  if (qty <= 0) return 'badge-danger';
  if (qty <= threshold) return 'badge-warning';
  return 'badge-success';
}

export default function Inventaire() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState('stock'); // 'stock' | 'history'

  // Stock tab state
  const [variants, setVariants] = useState([]);
  const [threshold, setThreshold] = useState(10);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [brandFilter, setBrandFilter] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [highlightId, setHighlightId] = useState(null);
  const [toast, setToast] = useState('');
  const searchRef = useRef(null);

  // Adjust modal state
  const [adjustVar, setAdjustVar] = useState(null);
  const [recountMode, setRecountMode] = useState(false);
  const [qtyInput, setQtyInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [adjustErr, setAdjustErr] = useState('');
  const [adjustSaving, setAdjustSaving] = useState(false);

  // History tab state
  const [movements, setMovements] = useState([]);
  const [histLoading, setHistLoading] = useState(false);
  const [histSearch, setHistSearch] = useState('');
  const [histDateMode, setHistDateMode] = useState('all'); // 'all' | 'day' | 'range'
  const [histDay, setHistDay] = useState(todayYmd());
  const [histFrom, setHistFrom] = useState(todayYmd());
  const [histTo, setHistTo] = useState(todayYmd());
  const [histLimit, setHistLimit] = useState(100);
  const [histError, setHistError] = useState('');
  const [editMov, setEditMov] = useState(null);
  const [editDelta, setEditDelta] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editErr, setEditErr] = useState('');
  const [editSaving, setEditSaving] = useState(false);

  const loadVariants = useCallback(async () => {
    const r = await api.get('/variants');
    setVariants(r.data.data || []);
    if (r.data.threshold !== undefined) setThreshold(Number(r.data.threshold));
    setLoading(false);
  }, []);

  const loadMovements = useCallback(async () => {
    setHistLoading(true);
    setHistError('');
    try {
      const params = new URLSearchParams({ limit: String(histLimit) });
      if (histDateMode === 'day' && histDay) {
        params.set('from', histDay);
        params.set('to', histDay);
      } else if (histDateMode === 'range') {
        if (histFrom) params.set('from', histFrom);
        if (histTo) params.set('to', histTo);
      }
      const r = await api.get(`/inventaire/movements?${params.toString()}`);
      setMovements(r.data.data || []);
    } catch (e) {
      setHistError(e.response?.data?.error || e.message || 'Failed to load movements');
    } finally {
      setHistLoading(false);
    }
  }, [histDateMode, histDay, histFrom, histTo, histLimit]);

  useEffect(() => {
    loadVariants().catch(() => setLoading(false));
  }, [loadVariants]);

  useEffect(() => {
    if (tab === 'history') {
      loadMovements();
    }
  }, [tab, loadMovements]);

  const openAdjust = useCallback(v => {
    setAdjustVar(v);
    setRecountMode(false);
    setQtyInput('');
    setNoteInput('');
    setAdjustErr('');
  }, []);

  // Deep link /inventaire?variant=<id>
  useEffect(() => {
    const paramId = searchParams.get('variant');
    if (!paramId || variants.length === 0) return;
    const found = variants.find(v => String(v.id) === String(paramId));
    if (found) {
      openAdjust(found);
    }
  }, [searchParams, variants, openAdjust]);

  const closeAdjust = () => {
    setAdjustVar(null);
    if (searchParams.has('variant')) {
      const next = new URLSearchParams(searchParams);
      next.delete('variant');
      setSearchParams(next, { replace: true });
    }
    setTimeout(() => searchRef.current?.focus(), 0);
  };

  useEffect(() => {
    if (!adjustVar) return undefined;
    const onKey = e => {
      if (e.key === 'Escape') closeAdjust();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const categories = useMemo(
    () => Array.from(new Set(variants.map(v => v.category_name).filter(Boolean))).sort(),
    [variants]
  );
  const brands = useMemo(
    () => Array.from(new Set(variants.map(v => v.brand_name).filter(Boolean))).sort(),
    [variants]
  );

  const filteredVariants = useMemo(() => {
    const words = norm(search).trim().split(/\s+/).filter(Boolean);
    return variants.filter(v => {
      if (catFilter && v.category_name !== catFilter) return false;
      if (brandFilter && v.brand_name !== brandFilter) return false;
      if (lowOnly && Number(v.stock_quantity) > threshold) return false;
      if (words.length === 0) return true;
      const hay = norm(
        `${v.product_name} ${v.reference || ''} ${v.brand_name || ''} ${v.category_name || ''} ${v.size_value || ''} ${v.size_unit || ''}`
      );
      return words.every(w => hay.includes(w));
    });
  }, [variants, search, catFilter, brandFilter, lowOnly, threshold]);

  const filteredMovements = useMemo(() => {
    const words = norm(histSearch).trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return movements;
    return movements.filter(m => {
      const hay = norm(`${m.product_name} ${m.reference || ''} ${m.size_value || ''} ${m.size_unit || ''} ${m.note || ''}`);
      return words.every(w => hay.includes(w));
    });
  }, [movements, histSearch]);

  const parsedQty = parseIntInput(qtyInput);
  const currentStock = adjustVar ? Number(adjustVar.stock_quantity) : 0;
  const previewStock = Number.isInteger(parsedQty)
    ? (recountMode ? parsedQty : currentStock + parsedQty)
    : null;
  const previewInvalid = previewStock !== null && previewStock < 0;
  const canSubmitAdjust =
    adjustVar &&
    !adjustSaving &&
    Number.isInteger(parsedQty) &&
    (recountMode ? parsedQty >= 0 : parsedQty !== 0) &&
    !previewInvalid;

  const submitAdjust = async () => {
    if (!canSubmitAdjust) return;
    setAdjustSaving(true);
    setAdjustErr('');
    try {
      const body = recountMode
        ? { variant_id: adjustVar.id, set_to: parsedQty, note: noteInput }
        : { variant_id: adjustVar.id, delta: parsedQty, note: noteInput };
      const r = await api.post('/inventaire/adjust', body);
      const updatedVar = r.data.data.variant;
      const oldStock = currentStock;
      const newStock = Number(updatedVar.stock_quantity);

      setVariants(prev => prev.map(v => (v.id === updatedVar.id ? updatedVar : v)));
      setHighlightId(updatedVar.id);
      setTimeout(() => setHighlightId(id => (id === updatedVar.id ? null : id)), 1600);

      setToast(`${variantLabel(updatedVar)} : ${oldStock} → ${newStock}`);
      setTimeout(() => setToast(''), 3500);

      closeAdjust();
    } catch (e) {
      setAdjustErr(e.response?.data?.error || e.message || 'Error adjusting stock');
    } finally {
      setAdjustSaving(false);
    }
  };

  const applyChip = delta => {
    const cur = parseIntInput(qtyInput);
    const base = Number.isInteger(cur) ? cur : (recountMode ? currentStock : 0);
    const next = base + delta;
    setQtyInput(next > 0 && !recountMode ? `+${next}` : String(next));
  };

  const openEditMov = m => {
    setEditMov(m);
    setEditDelta(m.delta > 0 ? `+${m.delta}` : String(m.delta));
    setEditNote(m.note || '');
    setEditErr('');
  };

  const saveEditMov = async () => {
    if (editSaving || !editMov) return;
    const d = parseIntInput(editDelta);
    if (!Number.isInteger(d) || d === 0) {
      return setEditErr('Delta must be a non-zero integer');
    }
    setEditSaving(true);
    setEditErr('');
    try {
      await api.put(`/inventaire/movements/${editMov.id}`, { delta: d, note: editNote });
      setEditMov(null);
      await Promise.all([loadMovements(), loadVariants()]);
    } catch (e) {
      setEditErr(e.response?.data?.error || e.message || 'Error updating movement');
    } finally {
      setEditSaving(false);
    }
  };

  const deleteMov = async m => {
    if (!confirm(`Delete this movement (${m.delta > 0 ? '+' : ''}${m.delta}) and reverse stock?`)) return;
    setHistError('');
    try {
      await api.delete(`/inventaire/movements/${m.id}`);
      await Promise.all([loadMovements(), loadVariants()]);
    } catch (e) {
      setHistError(e.response?.data?.error || e.message || 'Cannot delete movement');
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h2 className="page-title">Inventaire</h2>
          <p className="page-subtitle">
            {tab === 'stock'
              ? `${filteredVariants.length} / ${variants.length} produits`
              : 'Manual adjustments only'}
          </p>
        </div>
        <div className="filter-tabs">
          <button type="button" className={`filter-tab ${tab === 'stock' ? 'active' : ''}`} onClick={() => setTab('stock')}>Stock</button>
          <button type="button" className={`filter-tab ${tab === 'history' ? 'active' : ''}`} onClick={() => setTab('history')}>Historique</button>
        </div>
      </div>

      {toast && <div className="alert alert-success inv-toast">{toast}</div>}

      {tab === 'stock' && (
        <div className="card">
          <div className="filter-bar">
            <input
              ref={searchRef}
              className="form-input"
              style={{ flex: '1 1 280px', fontSize: '0.95rem', minHeight: 44 }}
              placeholder="Rechercher un produit, une référence, une marque…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              autoFocus
            />
            <select className="form-select" style={{ width: 165, minHeight: 44 }} value={catFilter} onChange={e => setCatFilter(e.target.value)}>
              <option value="">All categories</option>
              {categories.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <select className="form-select" style={{ width: 155, minHeight: 44 }} value={brandFilter} onChange={e => setBrandFilter(e.target.value)}>
              <option value="">All brands</option>
              {brands.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
            <button
              type="button"
              className={`btn ${lowOnly ? 'btn-primary' : 'btn-ghost'}`}
              style={{ minHeight: 44 }}
              onClick={() => setLowOnly(x => !x)}
            >
              Stock bas (≤ {threshold})
            </button>
          </div>

          {loading ? (
            <div className="loading-wrap"><div className="spinner" /> Loading…</div>
          ) : filteredVariants.length === 0 ? (
            <div className="empty-state"><div className="empty-icon">📦</div><p>No matching products</p></div>
          ) : (
            <>
              <div className="table-wrap inv-desktop-table">
                <table>
                  <thead>
                    <tr>
                      <th>Produit</th>
                      <th>Catégorie</th>
                      <th>Marque</th>
                      <th>Stock</th>
                      <th style={{ width: 120 }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredVariants.map(v => (
                      <tr
                        key={v.id}
                        style={{
                          cursor: 'pointer',
                          background: highlightId === v.id ? 'var(--accent-glow)' : undefined,
                        }}
                        onClick={() => openAdjust(v)}
                      >
                        <td>
                          <div className="td-primary">{variantLabel(v)}</div>
                          {v.reference && <div className="text-muted" style={{ fontSize: '0.78rem' }}>Réf: {v.reference}</div>}
                        </td>
                        <td><span className="badge badge-neutral">{v.category_name || '—'}</span></td>
                        <td>
                          <div className="flex items-center gap-2">
                            {v.brand_logo_path && (
                              <img
                                src={`${BACKEND}/${v.brand_logo_path}`}
                                alt={v.brand_name}
                                style={{ width: 20, height: 20, objectFit: 'contain', borderRadius: 3 }}
                              />
                            )}
                            <span className="text-muted">{v.brand_name || '—'}</span>
                          </div>
                        </td>
                        <td>
                          <span className={`badge ${stockBadgeClass(Number(v.stock_quantity), threshold)}`} style={{ fontSize: '0.85rem', padding: '5px 12px' }}>
                            {v.stock_quantity}
                          </span>
                        </td>
                        <td onClick={e => e.stopPropagation()}>
                          <button className="btn btn-primary btn-sm" style={{ minHeight: 38 }} onClick={() => openAdjust(v)}>
                            Ajuster
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="inv-mobile-cards">
                {filteredVariants.map(v => (
                  <div
                    key={v.id}
                    className="inv-card"
                    style={{ background: highlightId === v.id ? 'var(--accent-glow)' : undefined }}
                    onClick={() => openAdjust(v)}
                  >
                    <div style={{ flex: 1 }}>
                      <div className="td-primary">{variantLabel(v)}</div>
                      <div className="text-muted" style={{ fontSize: '0.78rem' }}>
                        {[v.reference, v.category_name, v.brand_name].filter(Boolean).join(' · ') || '—'}
                      </div>
                    </div>
                    <span className={`badge ${stockBadgeClass(Number(v.stock_quantity), threshold)}`} style={{ fontSize: '0.9rem', padding: '6px 12px' }}>
                      {v.stock_quantity}
                    </span>
                    <button
                      className="btn btn-primary btn-sm"
                      style={{ minHeight: 44 }}
                      onClick={e => { e.stopPropagation(); openAdjust(v); }}
                    >
                      Ajuster
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'history' && (
        <div className="card">
          <div className="filter-bar">
            <input
              className="form-input"
              style={{ width: 220 }}
              placeholder="Search product / note…"
              value={histSearch}
              onChange={e => setHistSearch(e.target.value)}
            />
            <div className="filter-tabs">
              <button type="button" className={`filter-tab ${histDateMode === 'all' ? 'active' : ''}`} onClick={() => setHistDateMode('all')}>All</button>
              <button type="button" className={`filter-tab ${histDateMode === 'day' ? 'active' : ''}`} onClick={() => setHistDateMode('day')}>Day</button>
              <button type="button" className={`filter-tab ${histDateMode === 'range' ? 'active' : ''}`} onClick={() => setHistDateMode('range')}>Range</button>
            </div>
            {histDateMode === 'day' && (
              <input className="form-input" style={{ width: 155 }} type="date" value={histDay} onChange={e => setHistDay(e.target.value)} />
            )}
            {histDateMode === 'range' && (
              <>
                <input
                  className="form-input"
                  style={{ width: 155 }}
                  type="date"
                  value={histFrom}
                  onChange={e => {
                    const v = e.target.value;
                    setHistFrom(v);
                    if (histTo && v > histTo) setHistTo(v);
                  }}
                />
                <span className="text-muted">→</span>
                <input
                  className="form-input"
                  style={{ width: 155 }}
                  type="date"
                  min={histFrom}
                  value={histTo}
                  onChange={e => setHistTo(e.target.value)}
                />
              </>
            )}
            <select className="form-select" style={{ width: 110 }} value={histLimit} onChange={e => setHistLimit(Number(e.target.value))}>
              <option value={100}>100</option>
              <option value={250}>250</option>
              <option value={500}>500</option>
            </select>
          </div>

          {histError && <div className="alert alert-error" style={{ margin: 16 }}>{histError}</div>}

          {histLoading ? (
            <div className="loading-wrap"><div className="spinner" /> Loading…</div>
          ) : filteredMovements.length === 0 ? (
            <div className="empty-state"><div className="empty-icon">📋</div><p>No stock movements yet</p></div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Produit</th>
                    <th>Variation</th>
                    <th>Note</th>
                    <th style={{ width: 130 }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMovements.map(m => (
                    <tr key={m.id}>
                      <td className="text-muted">{new Date(m.created_at).toLocaleString('fr-FR')}</td>
                      <td className="td-primary">
                        {m.reference ? `${m.reference} · ` : ''}
                        {m.product_name}{m.size_value ? ` ${parseFloat(m.size_value)} ${m.size_unit || ''}` : ''}
                      </td>
                      <td>
                        <span
                          className={`badge ${m.delta >= 0 ? 'badge-success' : 'badge-danger'}`}
                          style={{ fontWeight: 700 }}
                        >
                          {m.delta > 0 ? `+${m.delta}` : `−${Math.abs(m.delta)}`}
                        </span>
                      </td>
                      <td className="text-muted">{m.note || '—'}</td>
                      <td>
                        <div className="flex gap-2">
                          <button className="btn btn-ghost btn-sm" onClick={() => openEditMov(m)}>Edit</button>
                          <button className="btn btn-danger btn-sm" onClick={() => deleteMov(m)}>Del</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {adjustVar && (
        <div className="modal-overlay" onClick={e => e.target === e.currentTarget && closeAdjust()}>
          <div className="modal">
            <div className="modal-header">
              <span className="modal-title">{variantLabel(adjustVar)}{adjustVar.reference ? ` (${adjustVar.reference})` : ''}</span>
              <button className="modal-close" onClick={closeAdjust}>✕</button>
            </div>
            <div className="modal-body">
              {adjustErr && <div className="alert alert-error">{adjustErr}</div>}

              <div className="inv-current-box">
                <div className="stat-label" style={{ marginBottom: 4 }}>Stock actuel</div>
                <div style={{ fontSize: '2.4rem', fontWeight: 800, lineHeight: 1 }}>{currentStock}</div>
                {previewStock !== null && (
                  <div
                    style={{
                      marginTop: 8,
                      fontSize: '1.1rem',
                      fontWeight: 700,
                      color: previewInvalid ? 'var(--danger)' : previewStock >= currentStock ? 'var(--success)' : 'var(--danger)',
                    }}
                  >
                    {previewInvalid ? 'Stock négatif impossible' : `${currentStock} → ${previewStock}`}
                  </div>
                )}
              </div>

              <div className="form-group" style={{ marginBottom: 12 }}>
                <label className="form-label">
                  {recountMode ? 'Nouveau stock total' : 'Quantité à ajouter (+) ou retirer (−)'}
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ minWidth: 44, minHeight: 44, justifyContent: 'center', fontSize: '1.1rem' }}
                    onClick={() => applyChip(-1)}
                  >
                    −
                  </button>
                  <input
                    className="form-input"
                    type="text"
                    inputMode="numeric"
                    placeholder={recountMode ? String(currentStock) : '+50 ou -5'}
                    value={qtyInput}
                    onChange={e => setQtyInput(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter' && canSubmitAdjust) submitAdjust(); }}
                    autoFocus
                    style={{ textAlign: 'center', fontSize: '1.15rem', fontWeight: 700 }}
                  />
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ minWidth: 44, minHeight: 44, justifyContent: 'center', fontSize: '1.1rem' }}
                    onClick={() => applyChip(1)}
                  >
                    +
                  </button>
                </div>
              </div>

              {!recountMode && (
                <div className="inv-chips" style={{ marginBottom: 14 }}>
                  {QUICK_DELTAS.map(d => (
                    <button
                      key={d}
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ minHeight: 36 }}
                      onClick={() => applyChip(d)}
                    >
                      {d > 0 ? `+${d}` : `−${Math.abs(d)}`}
                    </button>
                  ))}
                </div>
              )}

              <div className="form-group" style={{ marginBottom: 10 }}>
                <label className="form-label">Note (optionnel)</label>
                <input
                  className="form-input"
                  placeholder="Réception, casse, don…"
                  value={noteInput}
                  onChange={e => setNoteInput(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter' && canSubmitAdjust) submitAdjust(); }}
                />
                <div className="inv-chips" style={{ marginTop: 6 }}>
                  {NOTE_CHIPS.map(n => (
                    <button
                      key={n}
                      type="button"
                      className={`btn btn-sm ${noteInput === n ? 'btn-primary' : 'btn-ghost'}`}
                      onClick={() => setNoteInput(n)}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setRecountMode(m => !m);
                  setQtyInput('');
                }}
              >
                {recountMode ? '← Revenir à + / −' : 'Fixer le stock exact'}
              </button>
            </div>
            <div className="modal-footer">
              <button className="btn btn-ghost" onClick={closeAdjust}>Cancel</button>
              <button className="btn btn-primary" onClick={submitAdjust} disabled={!canSubmitAdjust}>
                {adjustSaving ? 'Saving…' : 'Enregistrer'}
              </button>
            </div>
          </div>
        </div>
      )}

      {editMov && (
        <div className="modal-overlay" onClick={e => e.target === e.currentTarget && setEditMov(null)}>
          <div className="modal">
            <div className="modal-header">
              <span className="modal-title">Edit Movement #{editMov.id}</span>
              <button className="modal-close" onClick={() => setEditMov(null)}>✕</button>
            </div>
            <div className="modal-body">
              {editErr && <div className="alert alert-error">{editErr}</div>}
              <div className="form-group" style={{ marginBottom: 14 }}>
                <label className="form-label">Variation (delta)</label>
                <input className="form-input" type="text" inputMode="numeric" value={editDelta} onChange={e => setEditDelta(e.target.value)} />
              </div>
              <div className="form-group">
                <label className="form-label">Note</label>
                <input className="form-input" value={editNote} onChange={e => setEditNote(e.target.value)} />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-ghost" onClick={() => setEditMov(null)}>Cancel</button>
              <button className="btn btn-primary" onClick={saveEditMov} disabled={editSaving}>{editSaving ? 'Saving…' : 'Save'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
