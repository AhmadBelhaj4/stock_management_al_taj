import { useEffect, useState } from 'react';
import api from '../api';
import { fmtDT, toMillimes, fromMillimes } from '../utils/money';

const STATUS_COLORS = { paid: 'badge-success', unpaid: 'badge-danger', partial: 'badge-warning' };

function formatDateLocal(raw) {
  if (!raw) return '';
  if (typeof raw === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw.trim());
    if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  }
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? String(raw) : d.toLocaleDateString('fr-FR');
}

const emptyForm = { name: '', phone: '', address: '', matricule_fiscal: '' };

function Modal({ title, onClose, onSave, saving, children }) {
  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal modal-lg">
        <div className="modal-header">
          <span className="modal-title">{title}</span>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">{children}</div>
        <div className="modal-footer">
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={onSave} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </div>
  );
}

export default function Clients() {
  const [items, setItems] = useState([]);
  const [showInactive, setShowInactive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Client invoices modal
  const [invModal, setInvModal] = useState(null); // null | client
  const [invRows, setInvRows] = useState([]);
  const [invSummary, setInvSummary] = useState({ count: 0, net_a_payer: 0, total_paid: 0, total_remaining: 0 });
  const [invLoading, setInvLoading] = useState(false);
  const [invFrom, setInvFrom] = useState('');
  const [invTo, setInvTo] = useState('');

  const loadClientInvoices = async (client, from = invFrom, to = invTo) => {
    setInvLoading(true);
    try {
      const params = new URLSearchParams({ client_id: String(client.id) });
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      const r = await api.get(`/factures-vente?${params.toString()}`);
      setInvRows(r.data.data || []);
      if (r.data.summary) setInvSummary(r.data.summary);
    } finally {
      setInvLoading(false);
    }
  };

  const openInvoices = item => {
    setInvFrom('');
    setInvTo('');
    setInvModal(item);
    loadClientInvoices(item, '', '');
  };

  const load = () => {
    setLoading(true);
    api.get('/clients').then(r => setItems(r.data.data)).finally(() => setLoading(false));
  };

  useEffect(load, []);

  const visible = showInactive ? items : items.filter(i => i.is_active);

  const openAdd = () => { setForm(emptyForm); setError(''); setModal({ mode: 'add' }); };
  const openEdit = item => { setForm({ name: item.name, phone: item.phone || '', address: item.address || '', matricule_fiscal: item.matricule_fiscal || '' }); setError(''); setModal({ mode: 'edit', item }); };

  const save = async () => {
    if (!form.name.trim()) return setError('Name is required');
    setSaving(true); setError('');
    try {
      if (modal.mode === 'add') await api.post('/clients', form);
      else await api.put(`/clients/${modal.item.id}`, form);
      setModal(null); load();
    } catch (e) { setError(e.response?.data?.error || 'Error'); } finally { setSaving(false); }
  };

  const toggleActive = async item => {
    if (item.is_active) {
      if (!confirm(`Deactivate "${item.name}"?`)) return;
      await api.delete(`/clients/${item.id}`);
    } else {
      // Reactivate: send full data with is_active: true
      await api.put(`/clients/${item.id}`, {
        name: item.name,
        phone: item.phone || '',
        address: item.address || '',
        matricule_fiscal: item.matricule_fiscal || '',
        is_active: true,
      });
    }
    load();
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h2 className="page-title">Clients</h2>
          <p className="page-subtitle">{items.filter(i => i.is_active).length} active · {items.filter(i => !i.is_active).length} inactive</p>
        </div>
        <div className="flex gap-2">
          <button className={`btn btn-ghost`} onClick={() => setShowInactive(x => !x)}>
            {showInactive ? 'Hide Inactive' : 'Show Inactive'}
          </button>
          <button className="btn btn-primary" onClick={openAdd}>＋ Add Client</button>
        </div>
      </div>

      <div className="card">
        {loading ? <div className="loading-wrap"><div className="spinner" /> Loading…</div> :
        visible.length === 0 ? <div className="empty-state"><div className="empty-icon">👥</div><p>No clients found</p></div> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Name</th><th>Phone</th><th>Address</th><th>Matricule</th><th>Status</th><th style={{width:210}}>Actions</th></tr></thead>
              <tbody>
                {visible.map(item => (
                  <tr key={item.id}>
                    <td className="td-primary">{item.name}</td>
                    <td className="text-muted">{item.phone || '—'}</td>
                    <td className="text-muted" style={{ maxWidth: 180, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.address || '—'}</td>
                    <td className="text-muted">{item.matricule_fiscal || '—'}</td>
                    <td><span className={`badge ${item.is_active ? 'badge-success' : 'badge-neutral'}`}>{item.is_active ? 'Active' : 'Inactive'}</span></td>
                    <td>
                      <div className="flex gap-2">
                        <button className="btn btn-ghost btn-sm" onClick={() => openInvoices(item)}>Factures</button>
                        <button className="btn btn-ghost btn-sm" onClick={() => openEdit(item)}>Edit</button>
                        <button className={`btn btn-sm ${item.is_active ? 'btn-danger' : 'btn-ghost'}`} onClick={() => toggleActive(item)}>
                          {item.is_active ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modal && (
        <Modal title={modal.mode === 'add' ? 'New Client' : 'Edit Client'} onClose={() => setModal(null)} onSave={save} saving={saving}>
          {error && <div className="alert alert-error">{error}</div>}
          <div className="form-grid">
            <div className="form-group">
              <label className="form-label">Name *</label>
              <input className="form-input" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} autoFocus placeholder="Client name" />
            </div>
            <div className="form-grid-2">
              <div className="form-group">
                <label className="form-label">Phone</label>
                <input className="form-input" value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} placeholder="55 xxx xxx" />
              </div>
              <div className="form-group">
                <label className="form-label">Matricule Fiscal</label>
                <input className="form-input" value={form.matricule_fiscal} onChange={e => setForm(f => ({ ...f, matricule_fiscal: e.target.value }))} placeholder="Optional" />
              </div>
            </div>
            <div className="form-group">
              <label className="form-label">Address</label>
              <textarea className="form-textarea" value={form.address} onChange={e => setForm(f => ({ ...f, address: e.target.value }))} placeholder="Optional" />
            </div>
          </div>
        </Modal>
      )}

      {invModal && (
        <div className="modal-overlay" onClick={e => e.target === e.currentTarget && setInvModal(null)}>
          <div className="modal modal-xl">
            <div className="modal-header">
              <span className="modal-title">Factures — {invModal.name}</span>
              <button className="modal-close" onClick={() => setInvModal(null)}>✕</button>
            </div>
            <div className="modal-body">
              <div className="flex items-center gap-2" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
                <input
                  className="form-input"
                  style={{ width: 155 }}
                  type="date"
                  value={invFrom}
                  onChange={e => {
                    const v = e.target.value;
                    setInvFrom(v);
                    const nextTo = invTo && v > invTo ? v : invTo;
                    if (nextTo !== invTo) setInvTo(nextTo);
                    loadClientInvoices(invModal, v, nextTo);
                  }}
                />
                <span className="text-muted">→</span>
                <input
                  className="form-input"
                  style={{ width: 155 }}
                  type="date"
                  min={invFrom || undefined}
                  value={invTo}
                  onChange={e => {
                    const v = e.target.value;
                    setInvTo(v);
                    loadClientInvoices(invModal, invFrom, v);
                  }}
                />
                {(invFrom || invTo) && (
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setInvFrom('');
                      setInvTo('');
                      loadClientInvoices(invModal, '', '');
                    }}
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className="stats-grid" style={{ marginBottom: 16 }}>
                <div className="stat-card">
                  <div className="stat-label">Invoices</div>
                  <div className="stat-value">{invSummary.count}</div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">Total Purchased (Net)</div>
                  <div className="stat-value" style={{ fontSize: '1.25rem', color: 'var(--accent)' }}>{fmtDT(invSummary.net_a_payer)}</div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">Total Paid</div>
                  <div className="stat-value" style={{ fontSize: '1.25rem', color: 'var(--success)' }}>{fmtDT(invSummary.total_paid)}</div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">Remaining</div>
                  <div className="stat-value" style={{ fontSize: '1.25rem', color: invSummary.total_remaining > 0 ? 'var(--danger)' : undefined }}>
                    {fmtDT(invSummary.total_remaining)}
                  </div>
                </div>
              </div>

              {invLoading ? (
                <div className="loading-wrap"><div className="spinner" /> Loading…</div>
              ) : invRows.length === 0 ? (
                <div className="empty-state"><div className="empty-icon">🧾</div><p>No invoices for this client</p></div>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>N°</th>
                        <th>Date</th>
                        <th>HT</th>
                        <th>Net à payer</th>
                        <th>Status</th>
                        <th>Paid</th>
                        <th>Remaining</th>
                      </tr>
                    </thead>
                    <tbody>
                      {invRows.map(r => {
                        const net = r.net_a_payer !== undefined ? r.net_a_payer : r.total_ttc;
                        const rem = fromMillimes(Math.max(0, toMillimes(net) - toMillimes(r.amount_paid)));
                        return (
                          <tr key={r.id}>
                            <td style={{ fontWeight: 600 }}>{r.numero || `#${r.id}`}</td>
                            <td className="text-muted">{formatDateLocal(r.date)}</td>
                            <td>{fmtDT(r.total_ht)}</td>
                            <td style={{ fontWeight: 600 }}>{fmtDT(net)}</td>
                            <td><span className={`badge ${STATUS_COLORS[r.payment_status]}`}>{r.payment_status}</span></td>
                            <td>{fmtDT(r.amount_paid)}</td>
                            <td style={{ color: rem > 0 ? 'var(--danger)' : undefined }}>{fmtDT(rem)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
