import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../api';
import { computeInvoice } from '../utils/invoiceCalc';
import { buildInvoiceHTML, printHTML } from '../utils/invoicePrint';
import { fmtDT, parseNum, round3, toMillimes, fromMillimes } from '../utils/money';

const STATUS_COLORS = { paid: 'badge-success', unpaid: 'badge-danger', partial: 'badge-warning' };

const emptyLine = () => ({ variant_id: '', quantity: 1, unit_price_ttc: '' });

function todayYmd() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toYmd(raw) {
  if (!raw) return todayYmd();
  if (typeof raw === 'string') {
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(raw.trim());
    if (m) return m[1];
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return todayYmd();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatDateLocal(raw) {
  const ymd = toYmd(raw);
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

function variantLabel(v) {
  const size = v.size_value ? ` ${parseFloat(v.size_value)} ${v.size_unit || ''}`.trimEnd() : '';
  const refPrefix = v.reference ? `${v.reference} · ` : '';
  return `${refPrefix}${v.product_name}${size}`;
}

function buildListPrintHTML(rows, summary, filterLabel) {
  const trs = rows
    .map(r => {
      const net = r.net_a_payer !== undefined ? r.net_a_payer : r.total_ttc;
      return `<tr>
        <td>${r.numero || `#${r.id}`}</td>
        <td>${formatDateLocal(r.date)}</td>
        <td>${r.client_name || ''}</td>
        <td class="num">${fmtDT(r.total_ht)}</td>
        <td class="num">${fmtDT(r.total_tax)}</td>
        <td class="num">${fmtDT(r.total_ttc)}</td>
        <td class="num">${fmtDT(r.timbre_fiscal || 0)}</td>
        <td class="num"><b>${fmtDT(net)}</b></td>
        <td>${r.payment_status}</td>
      </tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <title>Liste des factures</title>
  <style>
    @page { size: A4 landscape; margin: 12mm; }
    body { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: 11px; }
    h1 { font-size: 18px; margin: 0 0 4px 0; }
    .sub { color: #555; margin-bottom: 12px; font-size: 12px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border-bottom: 1px solid #ddd; padding: 6px 8px; text-align: left; }
    th { background: #F6F2DF; border-top: 2px solid #B5A11E; font-weight: 700; }
    th.num, td.num { text-align: right; }
    tr.totals td { font-weight: 700; background: #FBF9F0; border-top: 2px solid #B5A11E; }
  </style>
</head>
<body>
  <h1>Factures Vente — Récapitulatif</h1>
  <div class="sub">${filterLabel} (${summary.count} facture(s))</div>
  <table>
    <thead>
      <tr>
        <th>N°</th><th>Date</th><th>Client</th>
        <th class="num">HT</th><th class="num">TVA</th><th class="num">TTC</th>
        <th class="num">Timbre</th><th class="num">Net à payer</th><th>Statut</th>
      </tr>
    </thead>
    <tbody>
      ${trs}
      <tr class="totals">
        <td colspan="3">TOTAL (${summary.count})</td>
        <td class="num">${fmtDT(summary.total_ht)}</td>
        <td class="num">${fmtDT(summary.total_tax)}</td>
        <td class="num">${fmtDT(summary.total_ttc)}</td>
        <td class="num">${fmtDT(summary.total_timbre)}</td>
        <td class="num">${fmtDT(summary.net_a_payer)}</td>
        <td></td>
      </tr>
    </tbody>
  </table>
</body>
</html>`;
}

export default function FacturesVente() {
  const [factures, setFactures] = useState([]);
  const [summary, setSummary] = useState({
    count: 0,
    total_ht: 0,
    total_tax: 0,
    total_ttc: 0,
    total_timbre: 0,
    net_a_payer: 0,
    total_paid: 0,
    total_remaining: 0,
  });
  const [clients, setClients] = useState([]);
  const [variants, setVariants] = useState([]);
  const [settings, setSettings] = useState({
    timbre_fiscal_default: 1,
    numbering: { year: new Date().getFullYear(), prefix: 'FAC', last_number: 0, next_number: 1, next_numero: `FAC-${new Date().getFullYear()}-000001` },
  });
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState(null);
  const [modal, setModal] = useState(null); // null | 'add' | { facture }
  const [settingsModal, setSettingsModal] = useState(false);
  const [settingsForm, setSettingsForm] = useState({ next_number: 1, timbre_fiscal_default: '1.000' });
  const [settingsError, setSettingsError] = useState('');
  const [settingsSaving, setSettingsSaving] = useState(false);

  // Filters (initialized from URL query if present)
  const [searchParams] = useSearchParams();
  const initFrom = searchParams.get('from') || '';
  const initTo = searchParams.get('to') || '';
  const initClientId = searchParams.get('client_id') || '';
  const initStatus = searchParams.get('payment_status') || '';

  const [dateMode, setDateMode] = useState(() => (initFrom && initTo && initFrom === initTo ? 'day' : initFrom || initTo ? 'range' : 'all'));
  const [dayDate, setDayDate] = useState(() => (initFrom && initFrom === initTo ? initFrom : todayYmd()));
  const [fromDate, setFromDate] = useState(() => initFrom || todayYmd());
  const [toDate, setToDate] = useState(() => initTo || todayYmd());
  const [clientIdFilter, setClientIdFilter] = useState(initClientId);
  const [clientSearch, setClientSearch] = useState('');
  const [debouncedClient, setDebouncedClient] = useState('');
  const [statusFilter, setStatusFilter] = useState(initStatus);

  // Form
  const [form, setForm] = useState({
    client_id: '',
    date: todayYmd(),
    bl_reference: '',
    payment_status: 'unpaid',
    amount_paid: 0,
    tva_active: true,
    timbre_fiscal: '1.000',
  });
  const [lines, setLines] = useState([emptyLine()]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [createdToast, setCreatedToast] = useState(null); // newly created invoice for quick print

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedClient(clientSearch.trim()), 300);
    return () => clearTimeout(timer);
  }, [clientSearch]);

  const refreshSettings = useCallback(async () => {
    const r = await api.get('/settings');
    setSettings(r.data.data);
    return r.data.data;
  }, []);

  const loadStatic = useCallback(async () => {
    const [cl, vr, st] = await Promise.all([
      api.get('/clients?active=true'),
      api.get('/variants'),
      api.get('/settings'),
    ]);
    setClients(cl.data.data);
    setVariants(vr.data.data || []);
    setSettings(st.data.data);
  }, []);

  const buildFilterParams = useCallback(() => {
    const params = new URLSearchParams();
    if (dateMode === 'day' && dayDate) {
      params.set('from', dayDate);
      params.set('to', dayDate);
    } else if (dateMode === 'range') {
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
    }
    if (clientIdFilter) params.set('client_id', clientIdFilter);
    if (debouncedClient) params.set('client', debouncedClient);
    if (statusFilter) params.set('payment_status', statusFilter);
    return params.toString();
  }, [dateMode, dayDate, fromDate, toDate, clientIdFilter, debouncedClient, statusFilter]);

  const loadFactures = useCallback(async () => {
    const qs = buildFilterParams();
    const url = qs ? `/factures-vente?${qs}` : '/factures-vente';
    const r = await api.get(url);
    setFactures(r.data.data);
    if (r.data.summary) setSummary(r.data.summary);
    setLoading(false);
  }, [buildFilterParams]);

  useEffect(() => {
    loadStatic().catch(() => {});
  }, [loadStatic]);

  useEffect(() => {
    loadFactures().catch(() => setLoading(false));
  }, [loadFactures]);

  const calcPreview = useMemo(() => {
    const rawLines = [];
    for (const line of lines) {
      const v = variants.find(x => String(x.id) === String(line.variant_id));
      const qty = Number(line.quantity);
      if (!v || !Number.isFinite(qty) || qty <= 0) continue;
      const override = parseNum(line.unit_price_ttc);
      const unitTtc = Number.isFinite(override) ? override : Number(v.selling_price_ttc);
      rawLines.push({
        quantity: qty,
        unit_price_ttc: unitTtc,
        tax_rate: Number(v.tax_rate),
      });
    }
    const timbreVal = parseNum(form.timbre_fiscal);
    return computeInvoice(rawLines, {
      tvaActive: form.tva_active,
      timbre: Number.isFinite(timbreVal) && timbreVal >= 0 ? timbreVal : 0,
    });
  }, [lines, variants, form.tva_active, form.timbre_fiscal]);

  const linePreviewList = useMemo(() => {
    return lines.map(line => {
      const v = variants.find(x => String(x.id) === String(line.variant_id));
      const qty = Number(line.quantity);
      if (!v || !Number.isFinite(qty) || qty <= 0) return null;
      const override = parseNum(line.unit_price_ttc);
      const unitTtc = Number.isFinite(override) ? override : Number(v.selling_price_ttc);
      const res = computeInvoice(
        [{ quantity: qty, unit_price_ttc: unitTtc, tax_rate: Number(v.tax_rate) }],
        { tvaActive: form.tva_active, timbre: 0 }
      );
      return res.lines[0];
    });
  }, [lines, variants, form.tva_active]);

  const openAdd = () => {
    const defaultTimbre = round3(settings.timbre_fiscal_default ?? 1).toFixed(3);
    setForm({
      client_id: clients[0]?.id ? String(clients[0].id) : '',
      date: todayYmd(),
      bl_reference: '',
      payment_status: 'unpaid',
      amount_paid: 0,
      tva_active: true,
      timbre_fiscal: defaultTimbre,
    });
    setLines([emptyLine()]);
    setError('');
    setModal('add');
  };

  const openEdit = async f => {
    const r = await api.get(`/factures-vente/${f.id}`);
    const inv = r.data.data;
    setForm({
      client_id: String(inv.client_id),
      date: toYmd(inv.date),
      bl_reference: inv.bl_reference || '',
      payment_status: inv.payment_status,
      amount_paid: inv.amount_paid,
      tva_active: inv.tva_active !== 0 && inv.tva_active !== false,
      timbre_fiscal: round3(inv.timbre_fiscal || 0).toFixed(3),
    });
    setLines(
      inv.lines.map(l => ({
        variant_id: String(l.variant_id),
        quantity: l.quantity,
        unit_price_ttc: l.unit_price_ttc !== undefined ? String(round3(l.unit_price_ttc)) : '',
      }))
    );
    setError('');
    setModal({ facture: inv });
  };

  const openDetail = async f => {
    const r = await api.get(`/factures-vente/${f.id}`);
    setDetail(r.data.data);
  };

  const handleStatusChange = val => {
    if (val === 'paid') {
      setForm(f => ({ ...f, payment_status: val, amount_paid: calcPreview.net_a_payer.toFixed(3) }));
    } else if (val === 'unpaid') {
      setForm(f => ({ ...f, payment_status: val, amount_paid: 0 }));
    } else {
      setForm(f => ({ ...f, payment_status: val }));
    }
  };

  const save = async () => {
    if (saving) return;
    if (!form.client_id) return setError('Client is required');
    const validLines = lines.filter(l => l.variant_id && Number(l.quantity) > 0);
    if (!validLines.length) return setError('At least one line required');

    for (const l of validLines) {
      const v = variants.find(x => String(x.id) === String(l.variant_id));
      const qty = Number(l.quantity);
      if (!Number.isInteger(qty) || qty <= 0) {
        return setError('Quantity must be a positive integer');
      }
      if (modal === 'add' && v && qty > Number(v.stock_quantity)) {
        return setError(`Insufficient stock for ${variantLabel(v)} (requested ${qty}, available ${v.stock_quantity})`);
      }
    }

    const timbreVal = parseNum(form.timbre_fiscal);
    if (!Number.isFinite(timbreVal) || timbreVal < 0) {
      return setError('Timbre fiscal must be >= 0');
    }

    setSaving(true);
    setError('');
    try {
      const payload = {
        client_id: Number(form.client_id),
        date: form.date || undefined,
        ...(form.bl_reference.trim() ? { bl_reference: form.bl_reference.trim() } : {}),
        payment_status: form.payment_status,
        amount_paid: form.payment_status === 'paid' ? calcPreview.net_a_payer : parseNum(form.amount_paid) || 0,
        tva_active: form.tva_active,
        timbre_fiscal: round3(timbreVal),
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
        const res = await api.post('/factures-vente', payload);
        setCreatedToast(res.data.data);
      } else {
        await api.put(`/factures-vente/${modal.facture.id}`, payload);
      }
      setModal(null);
      await Promise.all([loadFactures(), refreshSettings()]);
      if (modal !== 'add' && detail?.id === modal.facture.id) {
        const r = await api.get(`/factures-vente/${modal.facture.id}`);
        setDetail(r.data.data);
      }
    } catch (e) {
      setError(e.response?.data?.error || e.message || 'Error');
    } finally {
      setSaving(false);
    }
  };

  const remove = async f => {
    if (!confirm(`Delete invoice ${f.numero || `#${f.id}`}? Stock will be restored.`)) return;
    try {
      await api.delete(`/factures-vente/${f.id}`);
      if (detail?.id === f.id) setDetail(null);
      await loadFactures();
    } catch (e) {
      alert(e.response?.data?.error || 'Cannot delete');
    }
  };

  const markAsPaid = async () => {
    if (!detail) return;
    try {
      await api.put(`/factures-vente/${detail.id}`, {
        client_id: detail.client_id,
        payment_status: 'paid',
      });
      const r = await api.get(`/factures-vente/${detail.id}`);
      setDetail(r.data.data);
      await loadFactures();
    } catch (e) {
      alert(e.response?.data?.error || 'Error');
    }
  };

  const printInvoiceObj = inv => {
    if (!inv) return;
    const logoUrl = `${window.location.origin}/logo.jpg`;
    const html = buildInvoiceHTML(inv, { logoUrl });
    printHTML(html, inv.numero || `FAC-${inv.id}`);
  };

  const printRow = async f => {
    const r = await api.get(`/factures-vente/${f.id}`);
    printInvoiceObj(r.data.data);
  };

  const openSettingsModal = async () => {
    const s = await refreshSettings();
    setSettingsForm({
      next_number: s.numbering.next_number,
      timbre_fiscal_default: round3(s.timbre_fiscal_default).toFixed(3),
    });
    setSettingsError('');
    setSettingsModal(true);
  };

  const saveSettings = async () => {
    setSettingsSaving(true);
    setSettingsError('');
    try {
      const nextNum = Number(settingsForm.next_number);
      const timbre = parseNum(settingsForm.timbre_fiscal_default);
      if (!Number.isInteger(nextNum) || nextNum < 1) {
        setSettingsError('Next number must be a positive integer');
        setSettingsSaving(false);
        return;
      }
      if (!Number.isFinite(timbre) || timbre < 0) {
        setSettingsError('Default timbre fiscal must be >= 0');
        setSettingsSaving(false);
        return;
      }
      await api.put('/settings/numbering', { next_number: nextNum });
      await api.put('/settings', { timbre_fiscal_default: round3(timbre) });
      await refreshSettings();
      setSettingsModal(false);
    } catch (e) {
      setSettingsError(e.response?.data?.error || 'Error saving settings');
    } finally {
      setSettingsSaving(false);
    }
  };

  const clearFilters = () => {
    setDateMode('all');
    setClientIdFilter('');
    setClientSearch('');
    setDebouncedClient('');
    setStatusFilter('');
  };

  const filterLabel =
    dateMode === 'day'
      ? `Day ${formatDateLocal(dayDate)}`
      : dateMode === 'range'
      ? `${formatDateLocal(fromDate)} → ${formatDateLocal(toDate)}`
      : 'All invoices';

  return (
    <div>
      <div className="page-header">
        <div>
          <h2 className="page-title">Factures Vente</h2>
          <p className="page-subtitle">{summary.count} sales invoice(s)</p>
        </div>
        <div className="flex gap-2">
          <button className="btn btn-ghost" onClick={openSettingsModal}>⚙ Numérotation</button>
          <button className="btn btn-primary" onClick={openAdd}>＋ New Invoice</button>
        </div>
      </div>

      {createdToast && (
        <div className="alert alert-success flex items-center" style={{ justifyContent: 'space-between', gap: 12 }}>
          <span>Facture <b>{createdToast.numero}</b> créée ({fmtDT(createdToast.net_a_payer)})</span>
          <div className="flex gap-2">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => printInvoiceObj(createdToast)}>
              🖨 Print / Save as PDF
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCreatedToast(null)}>✕</button>
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: detail ? '1fr 440px' : '1fr', gap: 20 }}>
        <div className="card">
          <div className="filter-bar">
            <div className="filter-tabs">
              <button type="button" className={`filter-tab ${dateMode === 'all' ? 'active' : ''}`} onClick={() => setDateMode('all')}>All</button>
              <button type="button" className={`filter-tab ${dateMode === 'day' ? 'active' : ''}`} onClick={() => setDateMode('day')}>Day</button>
              <button type="button" className={`filter-tab ${dateMode === 'range' ? 'active' : ''}`} onClick={() => setDateMode('range')}>Range</button>
            </div>

            {dateMode === 'day' && (
              <input className="form-input" style={{ width: 155 }} type="date" value={dayDate} onChange={e => setDayDate(e.target.value)} />
            )}
            {dateMode === 'range' && (
              <>
                <input
                  className="form-input"
                  style={{ width: 155 }}
                  type="date"
                  value={fromDate}
                  onChange={e => {
                    const v = e.target.value;
                    setFromDate(v);
                    if (toDate && v > toDate) setToDate(v);
                  }}
                />
                <span className="text-muted">→</span>
                <input
                  className="form-input"
                  style={{ width: 155 }}
                  type="date"
                  min={fromDate}
                  value={toDate}
                  onChange={e => setToDate(e.target.value)}
                />
              </>
            )}

            <input
              className="form-input"
              style={{ width: 200 }}
              placeholder="Search client…"
              value={clientSearch}
              onChange={e => setClientSearch(e.target.value)}
            />

            <select className="form-select" style={{ width: 135 }} value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
              <option value="">All statuses</option>
              <option value="paid">Paid</option>
              <option value="unpaid">Unpaid</option>
              <option value="partial">Partial</option>
            </select>

            <button className="btn btn-ghost btn-sm" onClick={clearFilters}>Clear</button>
          </div>

          <div className="summary-strip">
            <div className="summary-items">
              <div className="summary-item">
                <span className="s-label">{filterLabel}</span>
                <span className="s-val">{summary.count} factures</span>
              </div>
              <div className="summary-item">
                <span className="s-label">Total HT</span>
                <span className="s-val">{fmtDT(summary.total_ht)}</span>
              </div>
              <div className="summary-item">
                <span className="s-label">TVA</span>
                <span className="s-val">{fmtDT(summary.total_tax)}</span>
              </div>
              <div className="summary-item">
                <span className="s-label">TTC</span>
                <span className="s-val">{fmtDT(summary.total_ttc)}</span>
              </div>
              <div className="summary-item">
                <span className="s-label">Timbre</span>
                <span className="s-val">{fmtDT(summary.total_timbre)}</span>
              </div>
              <div className="summary-item highlight">
                <span className="s-label">Net à payer</span>
                <span className="s-val">{fmtDT(summary.net_a_payer)}</span>
              </div>
              <div className="summary-item">
                <span className="s-label">Paid</span>
                <span className="s-val">{fmtDT(summary.total_paid)}</span>
              </div>
              <div className="summary-item">
                <span className="s-label">Remaining</span>
                <span className="s-val" style={{ color: summary.total_remaining > 0 ? 'var(--danger)' : undefined }}>{fmtDT(summary.total_remaining)}</span>
              </div>
            </div>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => printHTML(buildListPrintHTML(factures, summary, filterLabel), 'Factures-Vente')}
              disabled={factures.length === 0}
            >
              🖨 Print list
            </button>
          </div>

          {loading ? (
            <div className="loading-wrap"><div className="spinner" /> Loading…</div>
          ) : factures.length === 0 ? (
            <div className="empty-state"><div className="empty-icon">🧾</div><p>No sales invoices found</p></div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>N°</th>
                    <th>Client</th>
                    <th>Date</th>
                    <th>HT</th>
                    <th>Net à payer</th>
                    <th>Status</th>
                    <th style={{ width: 160 }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {factures.map(f => {
                    const netVal = f.net_a_payer !== undefined ? f.net_a_payer : f.total_ttc;
                    return (
                      <tr key={f.id} style={{ cursor: 'pointer' }} onClick={() => openDetail(f)}>
                        <td className="text-muted" style={{ fontWeight: 600 }}>{f.numero || `#${f.id}`}</td>
                        <td className="td-primary">{f.client_name}</td>
                        <td className="text-muted">{formatDateLocal(f.date)}</td>
                        <td>{fmtDT(f.total_ht)}</td>
                        <td style={{ fontWeight: 600 }}>{fmtDT(netVal)}</td>
                        <td><span className={`badge ${STATUS_COLORS[f.payment_status]}`}>{f.payment_status}</span></td>
                        <td onClick={e => e.stopPropagation()}>
                          <div className="flex gap-2">
                            <button className="btn btn-ghost btn-sm" onClick={() => openEdit(f)}>Edit</button>
                            <button className="btn btn-danger btn-sm" onClick={() => remove(f)}>Del</button>
                            <button className="btn btn-ghost btn-sm" onClick={() => printRow(f)} title="Print / Save as PDF">🖨 Print / Save as PDF</button>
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

        {detail && (
          <div className="card" style={{ padding: 20, alignSelf: 'start' }}>
            <div className="flex items-center gap-2" style={{ marginBottom: 16 }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700 }}>{detail.numero || `Invoice #${detail.id}`}</div>
                <div className="text-muted">{detail.client_name} · {formatDateLocal(detail.date)}</div>
                {detail.bl_reference && <div className="text-muted" style={{ fontSize: '0.78rem' }}>BL: {detail.bl_reference}</div>}
              </div>
              <span className={`badge ${STATUS_COLORS[detail.payment_status]}`}>{detail.payment_status}</span>
              <button className="btn btn-ghost btn-sm" onClick={() => printInvoiceObj(detail)} title="Print / Save as PDF">🖨 Print / Save as PDF</button>
              <button className="btn btn-ghost btn-sm" onClick={() => setDetail(null)}>✕</button>
            </div>
            <table style={{ marginBottom: 12 }}>
              <thead><tr><th>Product</th><th>Qty</th><th>Unit HT</th><th>Total HT</th></tr></thead>
              <tbody>
                {detail.lines?.map(l => (
                  <tr key={l.id}>
                    <td className="td-primary">
                      {l.reference ? `${l.reference} · ` : ''}
                      {l.product_name}{l.size_value ? ` ${parseFloat(l.size_value)} ${l.size_unit || ''}` : ''}
                    </td>
                    <td>{l.quantity}</td>
                    <td>{fmtDT(l.unit_price_ht)}</td>
                    <td style={{ fontWeight: 600 }}>{fmtDT(l.line_total_ht)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="totals-box">
              <div className="totals-row"><span>Total HT</span><span>{fmtDT(detail.total_ht)}</span></div>
              <div className="totals-row"><span>TVA</span><span>{fmtDT(detail.total_tax)}</span></div>
              <div className="totals-row"><span>Total TTC</span><span>{fmtDT(detail.total_ttc)}</span></div>
              <div className="totals-row"><span>Timbre fiscal</span><span>{fmtDT(detail.timbre_fiscal || 0)}</span></div>
              <div className="totals-row total-ttc"><span>Net à payer</span><span>{fmtDT(detail.net_a_payer ?? detail.total_ttc)}</span></div>
              {detail.payment_status !== 'paid' && (
                <div className="totals-row" style={{ color: 'var(--danger)', marginTop: 4 }}>
                  <span>Remaining</span>
                  <span>{fmtDT(fromMillimes(Math.max(0, toMillimes(detail.net_a_payer ?? detail.total_ttc) - toMillimes(detail.amount_paid))))}</span>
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
              <span className="modal-title">{modal === 'add' ? 'New Sales Invoice' : `Edit Invoice ${modal.facture.numero || `#${modal.facture.id}`}`}</span>
              <button className="modal-close" onClick={() => setModal(null)}>✕</button>
            </div>
            <div className="modal-body">
              {error && <div className="alert alert-error">{error}</div>}

              <div className="numero-banner">
                {modal === 'add'
                  ? `Numéro : automatique — prochain : ${settings.numbering.next_numero}`
                  : `Numéro : ${modal.facture.numero || `#${modal.facture.id}`}`}
              </div>

              <div className="form-grid-2" style={{ marginBottom: 16 }}>
                <div className="form-group">
                  <label className="form-label">Client *</label>
                  <select className="form-select" value={form.client_id} onChange={e => setForm(f => ({ ...f, client_id: e.target.value }))}>
                    <option value="">Select client…</option>
                    {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Date</label>
                  <input className="form-input" type="date" value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label">BL Reference (optional)</label>
                  <input className="form-input" placeholder="e.g. BL-2026-000031" value={form.bl_reference} onChange={e => setForm(f => ({ ...f, bl_reference: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label">Timbre fiscal (DT)</label>
                  <input className="form-input" type="number" step="0.001" min="0" value={form.timbre_fiscal} onChange={e => setForm(f => ({ ...f, timbre_fiscal: e.target.value }))} />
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
                    <input className="form-input" type="number" value={calcPreview.net_a_payer.toFixed(3)} readOnly style={{ opacity: 0.6 }} />
                    <span className="form-hint">Auto-set to Net à payer</span>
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
                const lp = linePreviewList[i];
                const ph = selectedVar ? `TTC: ${round3(selectedVar.selling_price_ttc).toFixed(3)}` : 'Price TTC (opt)';
                return (
                  <div key={i} className="line-row" style={{ alignItems: 'center' }}>
                    <div className="form-group">
                      <select
                        className="form-select"
                        value={line.variant_id}
                        onChange={e => setLines(ls => ls.map((l, j) => j === i ? { ...l, variant_id: e.target.value } : l))}
                      >
                        <option value="">Select variant…</option>
                        {variants.map(v => (
                          <option key={v.id} value={v.id}>{variantLabel(v)} (stock: {v.stock_quantity})</option>
                        ))}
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
                      {lp && <span className="form-hint">Line HT: {fmtDT(lp.line_total_ht)}</span>}
                    </div>
                    <button
                      className="btn btn-danger btn-icon"
                      onClick={() => setLines(ls => ls.filter((_, j) => j !== i))}
                      disabled={lines.length === 1}
                    >
                      ✕
                    </button>
                  </div>
                );
              })}
              <button className="add-line-btn" onClick={() => setLines(ls => [...ls, emptyLine()])}>＋ Add Line</button>

              <div className="totals-box">
                <div className="totals-row"><span>Total HT</span><span>{fmtDT(calcPreview.total_ht)}</span></div>
                <div className="totals-row"><span>TVA</span><span>{fmtDT(calcPreview.total_tax)}</span></div>
                <div className="totals-row"><span>Total TTC</span><span>{fmtDT(calcPreview.total_ttc)}</span></div>
                <div className="totals-row"><span>Timbre fiscal</span><span>{fmtDT(calcPreview.timbre_fiscal)}</span></div>
                <div className="totals-row total-ttc"><span>Net à payer</span><span>{fmtDT(calcPreview.net_a_payer)}</span></div>
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-ghost" onClick={() => setModal(null)}>Cancel</button>
              <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : modal === 'add' ? 'Create Invoice' : 'Save Changes'}</button>
            </div>
          </div>
        </div>
      )}

      {settingsModal && (
        <div className="modal-overlay" onClick={e => e.target === e.currentTarget && setSettingsModal(false)}>
          <div className="modal">
            <div className="modal-header">
              <span className="modal-title">⚙ Numérotation &amp; Timbre</span>
              <button className="modal-close" onClick={() => setSettingsModal(false)}>✕</button>
            </div>
            <div className="modal-body">
              {settingsError && <div className="alert alert-error">{settingsError}</div>}
              <div className="numero-banner" style={{ marginBottom: 14 }}>
                Year: {settings.numbering.year} · Last used: {settings.numbering.last_number} · Next: {settings.numbering.next_numero}
              </div>
              <div className="form-group" style={{ marginBottom: 14 }}>
                <label className="form-label">Start numbering at (next number)</label>
                <input
                  className="form-input"
                  type="number"
                  min="1"
                  max="999999"
                  value={settingsForm.next_number}
                  onChange={e => setSettingsForm(f => ({ ...f, next_number: e.target.value }))}
                />
              </div>
              <div className="form-group">
                <label className="form-label">Default timbre fiscal (DT)</label>
                <input
                  className="form-input"
                  type="number"
                  step="0.001"
                  min="0"
                  value={settingsForm.timbre_fiscal_default}
                  onChange={e => setSettingsForm(f => ({ ...f, timbre_fiscal_default: e.target.value }))}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-ghost" onClick={() => setSettingsModal(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={saveSettings} disabled={settingsSaving}>{settingsSaving ? 'Saving…' : 'Save Settings'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
