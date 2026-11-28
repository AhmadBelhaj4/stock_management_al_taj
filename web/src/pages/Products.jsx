import { useEffect, useRef, useState } from 'react';
import api from '../api';
import { fmt3, parseNum, round3 } from '../utils/money';

const BACKEND = 'http://localhost:3000';
const PANEL_WIDTH_KEY = 'altaj.productPanelWidth';
const DEFAULT_PANEL_WIDTH = 560;

const emptyVariantForm = {
  reference: '',
  size_value: '',
  size_unit: 'Lt',
  purchase_price_ttc: '',
  selling_price_ttc: '',
  tax_rate: 19,
  stock_quantity: 0,
};

function readSavedWidth() {
  try {
    const raw = localStorage.getItem(PANEL_WIDTH_KEY);
    const n = Number(raw);
    if (Number.isFinite(n) && n >= 420) return n;
  } catch {
    // ignore storage errors
  }
  return DEFAULT_PANEL_WIDTH;
}

function clampWidth(w) {
  const maxW = typeof window !== 'undefined' ? Math.min(1000, Math.floor(window.innerWidth * 0.7)) : 1000;
  return Math.max(420, Math.min(maxW, Math.round(w)));
}

function VariantRow({ variant, productId, onRefresh, onRemove }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    reference: variant.reference || '',
    size_value: variant.size_value || '',
    size_unit: variant.size_unit || 'Lt',
    purchase_price_ttc: variant.purchase_price_ttc !== undefined ? String(round3(variant.purchase_price_ttc)) : '',
    selling_price_ttc: variant.selling_price_ttc !== undefined ? String(round3(variant.selling_price_ttc)) : '',
    tax_rate: variant.tax_rate,
    stock_quantity: variant.stock_quantity,
  });
  const [saving, setSaving] = useState(false);

  const sizLabel = variant.size_value ? `${parseFloat(variant.size_value)} ${variant.size_unit || ''}`.trim() : 'Default';

  const startEdit = () => {
    setForm({
      reference: variant.reference || '',
      size_value: variant.size_value || '',
      size_unit: variant.size_unit || 'Lt',
      purchase_price_ttc: variant.purchase_price_ttc !== undefined ? String(round3(variant.purchase_price_ttc)) : '',
      selling_price_ttc: variant.selling_price_ttc !== undefined ? String(round3(variant.selling_price_ttc)) : '',
      tax_rate: variant.tax_rate,
      stock_quantity: variant.stock_quantity,
    });
    setEditing(true);
  };

  const saveEdit = async () => {
    const buyTtc = parseNum(form.purchase_price_ttc);
    const sellTtc = parseNum(form.selling_price_ttc);
    if (form.purchase_price_ttc !== '' && (!Number.isFinite(buyTtc) || buyTtc < 0)) {
      return alert('Buy price TTC must be >= 0');
    }
    if (form.selling_price_ttc !== '' && (!Number.isFinite(sellTtc) || sellTtc < 0)) {
      return alert('Sell price TTC must be >= 0');
    }
    setSaving(true);
    try {
      await api.put(`/products/${productId}/variants/${variant.id}`, {
        reference: form.reference,
        size_value: form.size_value,
        size_unit: form.size_unit,
        purchase_price_ttc: Number.isFinite(buyTtc) ? round3(buyTtc) : 0,
        selling_price_ttc: Number.isFinite(sellTtc) ? round3(sellTtc) : 0,
        tax_rate: Number(form.tax_rate),
        stock_quantity: Number(form.stock_quantity),
      });
      setEditing(false);
      onRefresh();
    } catch (err) {
      alert(err.response?.data?.error || 'Error saving variant');
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <tr style={{ background: 'var(--bg-hover)' }}>
        <td colSpan={7}>
          <div className="variant-edit-grid">
            <div className="form-group">
              <label className="form-label">Référence</label>
              <input className="form-input" placeholder="e.g. T1.5" value={form.reference}
                onChange={e => setForm(f => ({ ...f, reference: e.target.value }))} />
            </div>
            <div className="form-group">
              <label className="form-label">Size</label>
              <input className="form-input" type="number" step="0.01" placeholder="1.5" value={form.size_value}
                onChange={e => setForm(f => ({ ...f, size_value: e.target.value }))} />
            </div>
            <div className="form-group">
              <label className="form-label">Unit</label>
              <input className="form-input" placeholder="Lt" value={form.size_unit}
                onChange={e => setForm(f => ({ ...f, size_unit: e.target.value }))} />
            </div>
            <div className="form-group">
              <label className="form-label">Buy price TTC</label>
              <input className="form-input" type="text" value={form.purchase_price_ttc}
                onChange={e => setForm(f => ({ ...f, purchase_price_ttc: e.target.value }))} />
            </div>
            <div className="form-group">
              <label className="form-label">Sell price TTC</label>
              <input className="form-input" type="text" value={form.selling_price_ttc}
                onChange={e => setForm(f => ({ ...f, selling_price_ttc: e.target.value }))} />
            </div>
            <div className="form-group">
              <label className="form-label">TVA %</label>
              <input className="form-input" type="number" value={form.tax_rate}
                onChange={e => setForm(f => ({ ...f, tax_rate: e.target.value }))} />
            </div>
            <div className="form-group">
              <label className="form-label">Stock</label>
              <input className="form-input" type="number" value={form.stock_quantity}
                onChange={e => setForm(f => ({ ...f, stock_quantity: e.target.value }))} />
            </div>
          </div>
          <div className="flex gap-2" style={{ padding: '0 4px 8px' }}>
            <button className="btn btn-primary btn-sm" onClick={saveEdit} disabled={saving}>{saving ? 'Saving…' : '✓ Save'}</button>
            <button className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </td>
      </tr>
    );
  }

  return (
    <tr>
      <td className="text-muted">{variant.reference || '—'}</td>
      <td className="td-primary">{sizLabel}</td>
      <td>
        <div style={{ fontWeight: 600 }}>{fmt3(variant.purchase_price_ttc)}</div>
        <div className="variant-sub-ht">HT {fmt3(variant.purchase_price_ht)}</div>
      </td>
      <td>
        <div style={{ fontWeight: 600 }}>{fmt3(variant.selling_price_ttc)}</div>
        <div className="variant-sub-ht">HT {fmt3(variant.selling_price_ht)}</div>
      </td>
      <td>{parseFloat(variant.tax_rate)}%</td>
      <td>
        <span className={`badge ${variant.stock_quantity > 10 ? 'badge-success' : variant.stock_quantity > 0 ? 'badge-warning' : 'badge-danger'}`}>
          {variant.stock_quantity}
        </span>
      </td>
      <td>
        <div className="flex gap-2">
          <button className="btn btn-ghost btn-sm" onClick={startEdit}>Edit</button>
          <button className="btn btn-danger btn-sm" onClick={() => onRemove(variant.id)}>Del</button>
        </div>
      </td>
    </tr>
  );
}

export default function Products() {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [brands, setBrands] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null); // null | 'add' | { product }
  const [detail, setDetail] = useState(null);
  const [form, setForm] = useState({ name: '', category_id: '', brand_id: '', description: '' });
  const [variantForm, setVariantForm] = useState(emptyVariantForm);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const [panelWidth, setPanelWidth] = useState(() => readSavedWidth());
  const [expanded, setExpanded] = useState(false);
  const dragRef = useRef(null);

  const load = () => {
    setLoading(true);
    Promise.all([
      api.get('/products'),
      api.get('/categories'),
      api.get('/brands'),
    ]).then(([p, c, b]) => {
      setProducts(p.data.data);
      setCategories(c.data.data);
      setBrands(b.data.data);
    }).finally(() => setLoading(false));
  };

  const loadDetail = async product => {
    const r = await api.get(`/products/${product.id}`);
    setDetail(r.data.data);
  };

  useEffect(load, []);

  const persistWidth = w => {
    try {
      localStorage.setItem(PANEL_WIDTH_KEY, String(w));
    } catch {
      // ignore
    }
  };

  const onResizerPointerDown = e => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startX: e.clientX, startWidth: panelWidth };
  };

  const onResizerPointerMove = e => {
    if (!dragRef.current) return;
    const dx = dragRef.current.startX - e.clientX;
    const next = clampWidth(dragRef.current.startWidth + dx);
    setPanelWidth(next);
  };

  const onResizerPointerUp = () => {
    if (!dragRef.current) return;
    dragRef.current = null;
    persistWidth(panelWidth);
  };

  const onResizerDoubleClick = () => {
    setPanelWidth(DEFAULT_PANEL_WIDTH);
    persistWidth(DEFAULT_PANEL_WIDTH);
  };

  const openAdd = () => {
    setForm({ name: '', category_id: categories[0]?.id || '', brand_id: '', description: '' });
    setVariantForm(emptyVariantForm);
    setError('');
    setModal('add');
  };

  const openEdit = product => {
    setForm({ name: product.name, category_id: product.category_id, brand_id: product.brand_id || '', description: product.description || '' });
    setError('');
    setModal({ product });
  };

  const buildVariantPayload = vf => {
    const buyTtc = parseNum(vf.purchase_price_ttc);
    const sellTtc = parseNum(vf.selling_price_ttc);
    return {
      reference: vf.reference,
      size_value: vf.size_value,
      size_unit: vf.size_unit,
      purchase_price_ttc: Number.isFinite(buyTtc) ? round3(buyTtc) : 0,
      selling_price_ttc: Number.isFinite(sellTtc) ? round3(sellTtc) : 0,
      tax_rate: Number(vf.tax_rate),
      stock_quantity: Number(vf.stock_quantity),
    };
  };

  const save = async () => {
    if (!form.name.trim()) return setError('Name is required');
    if (!form.category_id) return setError('Category is required');
    setSaving(true);
    setError('');
    try {
      if (modal === 'add') {
        const res = await api.post('/products', form);
        const productId = res.data.data.id;
        if (
          variantForm.selling_price_ttc !== '' ||
          variantForm.purchase_price_ttc !== '' ||
          variantForm.reference !== ''
        ) {
          await api.post(`/products/${productId}/variants`, buildVariantPayload(variantForm));
        }
      } else {
        await api.put(`/products/${modal.product.id}`, form);
      }
      setModal(null);
      load();
    } catch (e) {
      setError(e.response?.data?.error || 'Error saving');
    } finally {
      setSaving(false);
    }
  };

  const remove = async product => {
    if (!confirm(`Delete "${product.name}" and all its variants?`)) return;
    try {
      await api.delete(`/products/${product.id}`);
      if (detail?.id === product.id) setDetail(null);
      load();
    } catch (e) {
      alert(e.response?.data?.error || 'Cannot delete');
    }
  };

  const addVariant = async () => {
    if (!detail) return;
    try {
      await api.post(`/products/${detail.id}/variants`, buildVariantPayload(variantForm));
      setVariantForm(emptyVariantForm);
      loadDetail(detail);
    } catch (e) {
      alert(e.response?.data?.error || 'Error');
    }
  };

  const removeVariant = async variantId => {
    if (!confirm('Delete this variant?')) return;
    try {
      await api.delete(`/products/${detail.id}/variants/${variantId}`);
      loadDetail(detail);
    } catch (e) {
      alert(e.response?.data?.error || 'Cannot delete');
    }
  };

  const detailBrand = detail ? brands.find(b => b.id === detail.brand_id) : null;

  return (
    <div>
      <div className="page-header">
        <div>
          <h2 className="page-title">Products</h2>
          <p className="page-subtitle">{products.length} products</p>
        </div>
        <button className="btn btn-primary" onClick={openAdd}>＋ Add Product</button>
      </div>

      <div className="products-layout">
        {/* Product list */}
        <div className="card products-list-pane">
          {loading ? (
            <div className="loading-wrap"><div className="spinner" /> Loading…</div>
          ) : products.length === 0 ? (
            <div className="empty-state"><div className="empty-icon">📦</div><p>No products yet</p></div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Name</th><th>Category</th><th>Brand</th><th style={{ width: 130 }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map(p => {
                    const brand = brands.find(b => b.id === p.brand_id);
                    return (
                      <tr key={p.id} style={{ cursor: 'pointer' }} onClick={() => loadDetail(p)}>
                        <td className="td-primary">{p.name}</td>
                        <td><span className="badge badge-neutral">{p.category_name}</span></td>
                        <td>
                          <div className="flex items-center gap-2">
                            {brand?.logo_path && (
                              <img
                                src={`${BACKEND}/${brand.logo_path}`}
                                alt={brand.name}
                                style={{ width: 20, height: 20, objectFit: 'contain', borderRadius: 3 }}
                              />
                            )}
                            <span className="text-muted">{p.brand_name || '—'}</span>
                          </div>
                        </td>
                        <td onClick={e => e.stopPropagation()}>
                          <div className="flex gap-2">
                            <button className="btn btn-ghost btn-sm" onClick={() => openEdit(p)}>Edit</button>
                            <button className="btn btn-danger btn-sm" onClick={() => remove(p)}>Del</button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {detail && !expanded && (
          <div
            className="panel-resizer"
            title="Drag to resize · Double-click to reset"
            onPointerDown={onResizerPointerDown}
            onPointerMove={onResizerPointerMove}
            onPointerUp={onResizerPointerUp}
            onPointerCancel={onResizerPointerUp}
            onDoubleClick={onResizerDoubleClick}
          />
        )}

        {/* Detail panel */}
        {detail && (
          <div
            className={`card product-detail-panel${expanded ? ' expanded' : ''}`}
            style={{ width: expanded ? undefined : panelWidth }}
          >
            <div className="flex items-center gap-2" style={{ marginBottom: 16 }}>
              {detailBrand?.logo_path && (
                <img
                  src={`${BACKEND}/${detailBrand.logo_path}`}
                  alt={detailBrand.name}
                  style={{ width: 36, height: 36, objectFit: 'contain', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg-surface)', padding: 3 }}
                />
              )}
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{detail.name}</div>
                <div className="text-muted">{detail.category_name} • {detail.brand_name || 'No brand'}</div>
              </div>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => setExpanded(x => !x)}
                title={expanded ? 'Restore panel' : 'Expand panel'}
              >
                {expanded ? '⤡' : '⤢'}
              </button>
              <button className="btn btn-ghost btn-sm" onClick={() => { setExpanded(false); setDetail(null); }}>✕</button>
            </div>

            {detail.description && (
              <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: 16, borderBottom: '1px solid var(--border)', paddingBottom: 12 }}>
                {detail.description}
              </p>
            )}

            <div style={{ fontWeight: 600, fontSize: '0.8rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8 }}>
              Variants ({detail.variants?.length || 0})
            </div>

            {detail.variants?.length > 0 && (
              <div className="table-wrap" style={{ marginBottom: 16, overflowX: 'auto' }}>
                <table className="variants-table">
                  <thead>
                    <tr>
                      <th>Réf</th><th>Size</th><th>Buy TTC</th><th>Sell TTC</th><th>TVA</th><th>Stock</th><th style={{ width: 120 }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.variants.map(v => (
                      <VariantRow
                        key={v.id}
                        variant={v}
                        productId={detail.id}
                        onRefresh={() => loadDetail(detail)}
                        onRemove={removeVariant}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Add variant form */}
            <div style={{ background: 'var(--bg-surface)', borderRadius: 'var(--radius-md)', padding: 14, border: '1px solid var(--border)' }}>
              <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-muted)', marginBottom: 10, textTransform: 'uppercase' }}>Add Variant</div>
              <div className="variant-edit-grid" style={{ padding: 0, marginBottom: 12 }}>
                <div className="form-group">
                  <label className="form-label">Référence</label>
                  <input className="form-input" placeholder="e.g. T1.5" value={variantForm.reference}
                    onChange={e => setVariantForm(f => ({ ...f, reference: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label">Size Value</label>
                  <input className="form-input" type="number" step="0.01" placeholder="1.5" value={variantForm.size_value}
                    onChange={e => setVariantForm(f => ({ ...f, size_value: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label">Unit</label>
                  <input className="form-input" placeholder="Lt" value={variantForm.size_unit}
                    onChange={e => setVariantForm(f => ({ ...f, size_unit: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label">Prix achat TTC</label>
                  <input className="form-input" type="text" placeholder="0.000" value={variantForm.purchase_price_ttc}
                    onChange={e => setVariantForm(f => ({ ...f, purchase_price_ttc: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label">Prix vente TTC</label>
                  <input className="form-input" type="text" placeholder="0.000" value={variantForm.selling_price_ttc}
                    onChange={e => setVariantForm(f => ({ ...f, selling_price_ttc: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label">TVA %</label>
                  <input className="form-input" type="number" value={variantForm.tax_rate}
                    onChange={e => setVariantForm(f => ({ ...f, tax_rate: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label">Initial Stock</label>
                  <input className="form-input" type="number" value={variantForm.stock_quantity}
                    onChange={e => setVariantForm(f => ({ ...f, stock_quantity: e.target.value }))} />
                </div>
              </div>
              <button className="btn btn-primary" style={{ width: '100%' }} onClick={addVariant}>＋ Add Variant</button>
            </div>
          </div>
        )}
      </div>

      {/* Add/Edit Modal */}
      {modal && (
        <div className="modal-overlay" onClick={e => e.target === e.currentTarget && setModal(null)}>
          <div className="modal modal-lg">
            <div className="modal-header">
              <span className="modal-title">{modal === 'add' ? 'New Product' : 'Edit Product'}</span>
              <button className="modal-close" onClick={() => setModal(null)}>✕</button>
            </div>
            <div className="modal-body">
              {error && <div className="alert alert-error">{error}</div>}
              <div className="form-grid">
                <div className="form-group">
                  <label className="form-label">Name *</label>
                  <input className="form-input" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="Product name" autoFocus />
                </div>
                <div className="form-grid-2">
                  <div className="form-group">
                    <label className="form-label">Category *</label>
                    <select className="form-select" value={form.category_id} onChange={e => setForm(f => ({ ...f, category_id: e.target.value }))}>
                      <option value="">Select…</option>
                      {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Brand</label>
                    <select className="form-select" value={form.brand_id} onChange={e => setForm(f => ({ ...f, brand_id: e.target.value }))}>
                      <option value="">None</option>
                      {brands.map(b => (
                        <option key={b.id} value={b.id}>{b.name}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">Description</label>
                  <textarea className="form-textarea" value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} placeholder="Optional description…" />
                </div>
                {modal === 'add' && (
                  <div style={{ borderTop: '1px solid var(--border)', paddingTop: 16 }}>
                    <div style={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: 12 }}>Initial Variant (optional)</div>
                    <div className="variant-edit-grid" style={{ padding: 0 }}>
                      <div className="form-group">
                        <label className="form-label">Référence</label>
                        <input className="form-input" placeholder="e.g. T1.5" value={variantForm.reference}
                          onChange={e => setVariantForm(f => ({ ...f, reference: e.target.value }))} />
                      </div>
                      <div className="form-group">
                        <label className="form-label">Size</label>
                        <input className="form-input" type="number" step="0.01" placeholder="1.5" value={variantForm.size_value}
                          onChange={e => setVariantForm(f => ({ ...f, size_value: e.target.value }))} />
                      </div>
                      <div className="form-group">
                        <label className="form-label">Unit</label>
                        <input className="form-input" placeholder="Lt" value={variantForm.size_unit}
                          onChange={e => setVariantForm(f => ({ ...f, size_unit: e.target.value }))} />
                      </div>
                      <div className="form-group">
                        <label className="form-label">Prix achat TTC</label>
                        <input className="form-input" type="text" placeholder="0.000" value={variantForm.purchase_price_ttc}
                          onChange={e => setVariantForm(f => ({ ...f, purchase_price_ttc: e.target.value }))} />
                      </div>
                      <div className="form-group">
                        <label className="form-label">Prix vente TTC</label>
                        <input className="form-input" type="text" placeholder="0.000" value={variantForm.selling_price_ttc}
                          onChange={e => setVariantForm(f => ({ ...f, selling_price_ttc: e.target.value }))} />
                      </div>
                      <div className="form-group">
                        <label className="form-label">Tax Rate %</label>
                        <input className="form-input" type="number" value={variantForm.tax_rate}
                          onChange={e => setVariantForm(f => ({ ...f, tax_rate: e.target.value }))} />
                      </div>
                      <div className="form-group">
                        <label className="form-label">Initial Stock</label>
                        <input className="form-input" type="number" value={variantForm.stock_quantity}
                          onChange={e => setVariantForm(f => ({ ...f, stock_quantity: e.target.value }))} />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-ghost" onClick={() => setModal(null)}>Cancel</button>
              <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
