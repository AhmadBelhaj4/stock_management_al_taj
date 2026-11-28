import { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../api';
import { computeInvoice } from '../utils/invoiceCalc';
import { fmtDT, parseNum, round3, toMillimes, fromMillimes } from '../utils/money';

const STATUS_COLORS = { paid: 'badge-success', unpaid: 'badge-danger', partial: 'badge-warning' };

const emptyLine = () => ({ variant_id: '', quantity: 1, unit_price_ttc: '' });

function variantLabel(v) {
  const size = v.size_value ? ` ${parseFloat(v.size_value)} ${v.size_unit || ''}`.trimEnd() : '';
  const refPrefix = v.reference ? `${v.reference} · ` : '';
  return `${refPrefix}${v.product_name}${size}`;
}

export default function Inventaire() {
  const [entries, setEntries] = useState([]);
  const [fournisseurs, setFournisseurs] = useState([]);
  const [variants, setVariants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState(null);
  const [modal, setModal] = useState(null); // null | 'add' | { entry }
  const [form, setForm] = useState({ fournisseur_id: '', payment_status: 'unpaid', amount_paid: 0, tva_active: true });
  const [lines, setLines] = useState([emptyLine()]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const loadStatic = useCallback(async () => {
    const [fo, pr] = await Promise.all([
      api.get('/fournisseurs?active=true'),
      api.get('/products'),
    ]);
    setFournisseurs(fo.data.data);
    const allVariants = [];
    for (const p of pr.data.data) {
      const r = await api.get(`/products/${p.id}`);
      for (const v of r.data.data.variants || []) {
        allVariants.push({ ...v, product_name: p.name });
      }
    }
    setVariants(allVariants);
  }, []);

  const loadEntries = useCallback(async () => {
    const r = await api.get('/factures-achat');
    setEntries(r.data.data);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadStatic().catch(() => {});
    loadEntries().catch(() => setLoading(false));
  }, [loadStatic, loadEntries]);

  const calcPreview = useMemo(() => {
    const rawLines = [];
    for (const line of lines) {
      const v = variants.find(x => String(x.id) === String(line.variant_id));
      const qty = Number(line.quantity);
      if (!v || !Number.isFinite(qty) || qty <= 0) continue;
      const override = parseNum(line.unit_price_ttc);
      const unitTtc = Number.isFinite(override) ? override : Number(v.purchase_price_ttc);
      rawLines.push({
        quantity: qty,
        unit_price_ttc: unitTtc,
        tax_rate: Number(v.tax_rate),
      });
    }
    return computeInvoice(rawLines, { tvaActive: form.tva_active, timbre: 0 });
  }, [lines, variants, form.tva_active]);

  const openAdd = () => {
    setForm({
      fournisseur_id: fournisseurs[0]?.id ? String(fournisseurs[0].id) : '',
      payment_status: 'unpaid',
      amount_paid: 0,
      tva_active: true,
    });
    setLines([emptyLine()]);
    setError('');
    setModal('add');
  };

  const openEdit = async f => {
    const r = await api.get(`/factures-achat/${f.id}`);
    const inv = r.data.data;
    setForm({
      fournisseur_id: String(inv.fournisseur_id),
      payment_status: inv.payment_status,
      amount_paid: inv.amount_paid,
      tva_active: inv.tva_active !== 0 && inv.tva_active !== false,
    });
    setLines(
      inv.lines.map(l => ({
        variant_id: String(l.variant_id),
        quantity: l.quantity,
        unit_price_ttc: l.unit_price_ttc !== undefined ? String(round3(l.unit_price_ttc)) : '',
      }))
    );
    setError('');
    setModal({ entry: inv });
  };

  const openDetail = async f => {
    const r = await api.get(`/factures-achat/${f.id}`);
    setDetail(r.data.data);
  };

  const handleStatusChange = val => {
    if (val === 'paid') {
      setForm(f => ({ ...f, payment_status: val, amount_paid: calcPreview.total_ttc.toFixed(3) }));
    } else if (val === 'unpaid') {
      setForm(f => ({ ...f, payment_status: val, amount_paid: 0 }));
    } else {
      setForm(f => ({ ...f, payment_status: val }));
    }
  };

  const save = async () => {
    if (!form.fournisseur_id) return setError('Fournisseur is required');
    const validLines = lines.filter(l => l.variant_id && Number(l.quantity) > 0);
    if (!validLines.length) return setError('At least one line required');
    setSaving(true);
    setError('');
    try {
      const payload = {
        fournisseur_id: Number(form.fournisseur_id),
        payment_status: form.payment_status,
        amount_paid: form.payment_status === 'paid' ? calcPreview.total_ttc : parseNum(form.amount_paid) || 0,
        tva_active: form.tva_active,
        lines: validLines.map(l => {
          const override = parseNum(l.unit_price_ttc);
          return {
            variant_id: Number(l.variant_id),
            quantity: Number(l.quantity),
            ...(Number.isFinite(override) ? { unit_price_ttc: round3(override) } : {}),
          };
        }),
      };
      if (modal === 'add') {
        await api.post('/factures-achat', payload);
      } else {
        await api.put(`/factures-achat/${modal.entry.id}`, payload);
      }
      setModal(null);
      await Promise.all([loadEntries(), loadStatic()]);
      if (modal !== 'add' && detail?.id === modal.entry.id) {
        const r = await api.get(`/factures-achat/${modal.entry.id}`);
        setDetail(r.data.data);
      }
    } catch (e) {
      setError(e.response?.data?.error || 'Error');
    } finally {
      setSaving(false);
    }
  };

  const remove = async f => {
    if (!confirm(`Delete inventaire #${f.id}? Stock will be reversed.`)) return;
    try {
      await api.delete(`/factures-achat/${f.id}`);
      if (detail?.id === f.id) setDetail(null);
      await Promise.all([loadEntries(), loadStatic()]);
    } catch (e) {
      alert(e.response?.data?.error || 'Cannot delete');
    }
  };

  const markAsPaid = async () => {
    if (!detail) return;
    try {
      await api.put(`/factures-achat/${detail.id}`, {
        fournisseur_id: detail.fournisseur_id,
        payment_status: 'paid',
      });
      const r = await api.get(`/factures-achat/${detail.id}`);
      setDetail(r.data.data);
      await loadEntries();
    } catch (e) {
      alert(e.response?.data?.error || 'Error');
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h2 className="page-title">Inventaire</h2>
          <p className="page-subtitle">{entries.length} inventaire entries</p>
        </div>
        <button className="btn btn-primary" onClick={openAdd}>＋ New Inventaire</button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: detail ? '1fr 440px' : '1fr', gap: 20 }}>
        <div className="card">
          {loading ? (
            <div className="loading-wrap"><div className="spinner" /> Loading…</div>
          ) : entries.length === 0 ? (
            <div className="empty-state"><div className="empty-icon">📋</div><p>No inventaire entries yet</p></div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Fournisseur</th>
                    <th>Date</th>
                    <th>HT</th>
                    <th>TTC</th>
                    <th>Status</th>
                    <th style={{ width: 130 }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map(f => (
                    <tr key={f.id} style={{ cursor: 'pointer' }} onClick={() => openDetail(f)}>
                      <td className="text-muted">#{f.id}</td>
                      <td className="td-primary">{f.fournisseur_name}</td>
                      <td className="text-muted">{new Date(f.date).toLocaleDateString()}</td>
                      <td>{fmtDT(f.total_ht)}</td>
                      <td style={{ fontWeight: 600 }}>{fmtDT(f.total_ttc)}</td>
                      <td><span className={`badge ${STATUS_COLORS[f.payment_status]}`}>{f.payment_status}</span></td>
                      <td onClick={e => e.stopPropagation()}>
                        <div className="flex gap-2">
                          <button className="btn btn-ghost btn-sm" onClick={() => openEdit(f)}>Edit</button>
                          <button className="btn btn-danger btn-sm" onClick={() => remove(f)}>Del</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {detail && (
          <div className="card" style={{ padding: 20, alignSelf: 'start' }}>
            <div className="flex items-center gap-2" style={{ marginBottom: 16 }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700 }}>Inventaire #{detail.id}</div>
                <div className="text-muted">{detail.fournisseur_name} · {new Date(detail.date).toLocaleDateString()}</div>
              </div>
              <span className={`badge ${STATUS_COLORS[detail.payment_status]}`}>{detail.payment_status}</span>
              <button className="btn btn-ghost btn-sm" onClick={() => setDetail(null)}>✕</button>
            </div>
            <table style={{ marginBottom: 12 }}>
              <thead><tr><th>Product</th><th>Qty</th><th>Unit HT</th><th>Total TTC</th></tr></thead>
              <tbody>
                {detail.lines?.map(l => (
                  <tr key={l.id}>
                    <td className="td-primary">
                      {l.reference ? `${l.reference} · ` : ''}
                      {l.product_name}{l.size_value ? ` ${parseFloat(l.size_value)} ${l.size_unit || ''}` : ''}
                    </td>
                    <td>{l.quantity}</td>
                    <td>{fmtDT(l.unit_price_ht)}</td>
                    <td style={{ fontWeight: 600 }}>{fmtDT(l.line_total_ttc)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="totals-box">
              <div className="totals-row"><span>Total HT</span><span>{fmtDT(detail.total_ht)}</span></div>
              <div className="totals-row"><span>TVA</span><span>{fmtDT(detail.total_tax)}</span></div>
              <div className="totals-row total-ttc"><span>Total TTC</span><span>{fmtDT(detail.total_ttc)}</span></div>
              {detail.payment_status !== 'paid' && (
                <div className="totals-row" style={{ color: 'var(--danger)', marginTop: 4 }}>
                  <span>Remaining</span>
                  <span>{fmtDT(fromMillimes(Math.max(0, toMillimes(detail.total_ttc) - toMillimes(detail.amount_paid))))}</span>
                </div>
              )}
            </div>
            {detail.payment_status !== 'paid' && (
              <button
                className="btn btn-primary"
                style={{ width: '100%', marginTop: 12, background: 'var(--success)' }}
                onClick={markAsPaid}
              >
                ✓ Mark as Paid
              </button>
            )}
          </div>
        )}
      </div>

      {modal && (
        <div className="modal-overlay" onClick={e => e.target === e.currentTarget && setModal(null)}>
          <div className="modal modal-xl">
            <div className="modal-header">
              <span className="modal-title">{modal === 'add' ? 'New Inventaire entry' : `Edit Inventaire #${modal.entry.id}`}</span>
              <button className="modal-close" onClick={() => setModal(null)}>✕</button>
            </div>
            <div className="modal-body">
              {error && <div className="alert alert-error">{error}</div>}
              <div className="form-grid-2" style={{ marginBottom: 16 }}>
                <div className="form-group">
                  <label className="form-label">Fournisseur *</label>
                  <select className="form-select" value={form.fournisseur_id} onChange={e => setForm(f => ({ ...f, fournisseur_id: e.target.value }))}>
                    <option value="">Select fournisseur…</option>
                    {fournisseurs.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Payment Status</label>
                  <select className="form-select" value={form.payment_status} onChange={e => handleStatusChange(e.target.value)}>
                    <option value="unpaid">Unpaid</option>
                    <option value="partial">Partial</option>
                    <option value="paid">Paid</option>
                  </select>
                </div>
                {form.payment_status === 'partial' && (
                  <div className="form-group">
                    <label className="form-label">Amount Paid (DT)</label>
                    <input className="form-input" type="number" step="0.001" value={form.amount_paid} onChange={e => setForm(f => ({ ...f, amount_paid: e.target.value }))} />
                  </div>
                )}
                {form.payment_status === 'paid' && (
                  <div className="form-group">
                    <label className="form-label">Amount Paid (DT)</label>
                    <input className="form-input" type="number" value={calcPreview.total_ttc.toFixed(3)} readOnly style={{ opacity: 0.6 }} />
                    <span className="form-hint">Auto-set to total TTC</span>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2" style={{ marginBottom: 16 }}>
                <label className="switch">
                  <input type="checkbox" checked={form.tva_active} onChange={e => setForm(f => ({ ...f, tva_active: e.target.checked }))} />
                  <span className="slider round"></span>
                </label>
                <span style={{ fontWeight: 600, fontSize: 14 }}>Apply TVA (Tax)</span>
              </div>

              <div style={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: 10 }}>Line Items</div>
              {lines.map((line, i) => {
                const selectedVar = variants.find(x => String(x.id) === String(line.variant_id));
                const ph = selectedVar ? `TTC: ${round3(selectedVar.purchase_price_ttc).toFixed(3)}` : 'Price TTC (opt)';
                return (
                  <div key={i} className="line-row">
                    <div className="form-group">
                      <select className="form-select" value={line.variant_id} onChange={e => setLines(ls => ls.map((l, j) => j === i ? { ...l, variant_id: e.target.value } : l))}>
                        <option value="">Select variant…</option>
                        {variants.map(v => <option key={v.id} value={v.id}>{variantLabel(v)} (stock: {v.stock_quantity})</option>)}
                      </select>
                    </div>
                    <div className="form-group">
                      <input
                        className="form-input"
                        type="number"
                        min="1"
                        placeholder="Qty"
                        value={line.quantity}
                        onChange={e => setLines(ls => ls.map((l, j) => j === i ? { ...l, quantity: e.target.value } : l))}
                      />
                    </div>
                    <div className="form-group">
                      <input
                        className="form-input"
                        type="text"
                        placeholder={ph}
                        value={line.unit_price_ttc}
                        onChange={e => setLines(ls => ls.map((l, j) => j === i ? { ...l, unit_price_ttc: e.target.value } : l))}
                      />
                    </div>
                    <button className="btn btn-danger btn-icon" onClick={() => setLines(ls => ls.filter((_, j) => j !== i))} disabled={lines.length === 1}>✕</button>
                  </div>
                );
              })}
              <button className="add-line-btn" onClick={() => setLines(ls => [...ls, emptyLine()])}>＋ Add Line</button>

              <div className="totals-box">
                <div className="totals-row"><span>Total HT</span><span>{fmtDT(calcPreview.total_ht)}</span></div>
                <div className="totals-row"><span>TVA</span><span>{fmtDT(calcPreview.total_tax)}</span></div>
                <div className="totals-row total-ttc"><span>Total TTC</span><span>{fmtDT(calcPreview.total_ttc)}</span></div>
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-ghost" onClick={() => setModal(null)}>Cancel</button>
              <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : modal === 'add' ? 'Create Inventaire' : 'Save Changes'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
