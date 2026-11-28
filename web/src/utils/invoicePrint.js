import { COMPANY } from '../config/company.js';
import { fmtDT, round3, toMillimes, fromMillimes } from './money.js';
import { amountToFrenchWords } from './numberToFrench.js';

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDateDdMmYyyy(raw) {
  if (!raw) return '';
  if (typeof raw === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw.trim());
    if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

function formatRate(rate) {
  const n = Number(rate);
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? String(n) : String(n).replace('.', ',');
}

function formatDescription(line) {
  const name = line.product_name || '';
  if (line.size_value !== null && line.size_value !== undefined && line.size_value !== '') {
    const sizeNum = parseFloat(line.size_value);
    const sizeStr = Number.isFinite(sizeNum) ? String(sizeNum) : String(line.size_value);
    const unit = line.size_unit ? ` ${line.size_unit}` : '';
    return `${name} ${sizeStr}${unit}`.trim();
  }
  return name;
}

export function buildInvoiceHTML(invoice, { logoUrl = '/logo.jpg', stampUrl = '' } = {}) {
  const numero = invoice.numero || `FAC-${invoice.id || ''}`;
  const dateStr = formatDateDdMmYyyy(invoice.date);
  const isTvaActive = invoice.tva_active !== false && invoice.tva_active !== 0;
  const tvaSummary = Array.isArray(invoice.tva_summary) ? invoice.tva_summary : [];
  const lines = Array.isArray(invoice.lines) ? invoice.lines : [];

  let baseTvaMillimes = 0;
  for (const s of tvaSummary) {
    if (Number(s.rate) > 0) baseTvaMillimes += toMillimes(s.base);
  }
  const baseTva = fromMillimes(baseTvaMillimes);
  const totalHt = round3(invoice.total_ht);
  const totalTax = isTvaActive ? round3(invoice.total_tax) : 0;
  const timbre = round3(invoice.timbre_fiscal || 0);
  const netAPayer =
    invoice.net_a_payer !== undefined && invoice.net_a_payer !== null
      ? round3(invoice.net_a_payer)
      : fromMillimes(toMillimes(invoice.total_ttc) + toMillimes(timbre));

  const words = amountToFrenchWords(netAPayer);

  const blRowHtml =
    invoice.bl_reference && String(invoice.bl_reference).trim() !== ''
      ? `<tr class="bl-row"><td colspan="8">${escapeHtml(invoice.bl_reference)}</td></tr>`
      : '';

  const linesHtml = lines
    .map((line, idx) => {
      const ref = line.reference ? escapeHtml(line.reference) : '';
      const desc = escapeHtml(formatDescription(line));
      const qty = line.quantity;
      const puHt = fmtDT(line.unit_price_ht);
      const tva = `${formatRate(line.tax_rate)} %`;
      const totHt = fmtDT(line.line_total_ht);
      return `
        <tr>
          <td class="col-num">${idx + 1}</td>
          <td>${ref}</td>
          <td>${desc}</td>
          <td class="num">${qty}</td>
          <td class="center">pcs</td>
          <td class="num">${puHt}</td>
          <td class="num">${tva}</td>
          <td class="num">${totHt}</td>
        </tr>`;
    })
    .join('');

  const tvaLeftHtml =
    isTvaActive && tvaSummary.length > 0
      ? `
      <table class="tva-table">
        <thead>
          <tr>
            <th>TVA</th>
            <th class="num">Base</th>
            <th class="num">Montant</th>
          </tr>
        </thead>
        <tbody>
          ${tvaSummary
            .map(
              s => `
            <tr>
              <td>${formatRate(s.rate)} %</td>
              <td class="num">${fmtDT(s.base)}</td>
              <td class="num">${fmtDT(s.amount)}</td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>`
      : '<div class="tva-spacer"></div>';

  const stampHtml = stampUrl
    ? `<img src="${escapeHtml(stampUrl)}" alt="Cachet" class="stamp-img" />`
    : `<div class="stamp-box">
        <div lang="ar" dir="rtl" class="stamp-ar-title">شركة التاج للتجارة بالجملة</div>
        <div lang="ar" dir="rtl" class="stamp-ar-sub">تجارة المواد الغذائية و المياه المعدنية و الغازية بالجملة</div>
        <div lang="ar" dir="rtl" class="stamp-ar-sub">طريق منزل شاكر كلم 3.5 صفاقس</div>
        <div class="stamp-lat">MF : 1936236D/N/M/000</div>
        <div class="stamp-lat">GSM: 20 952 859 - 44 181 088</div>
      </div>`;

  const clientMfHtml =
    invoice.client_matricule_fiscal && String(invoice.client_matricule_fiscal).trim() !== ''
      ? `<div class="info-line"><span class="gold-label">M/F</span> ${escapeHtml(invoice.client_matricule_fiscal)}</div>`
      : '';

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(numero)}</title>
  <style>
    @page { size: A4; margin: 0; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      font-family: Arial, Helvetica, sans-serif;
      color: #111;
      background: #fff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
      font-size: 12px;
      line-height: 1.4;
    }
    .page {
      width: 210mm;
      min-height: 297mm;
      padding: 14mm 12mm;
      margin: 0 auto;
      background: #fff;
    }
    .header-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      margin-bottom: 18px;
    }
    .header-logo {
      width: 90px;
      height: auto;
      object-fit: contain;
    }
    .header-meta {
      text-align: right;
    }
    .doc-title {
      font-size: 30px;
      font-weight: 700;
      color: #B5A11E;
      letter-spacing: 0.5px;
      line-height: 1.1;
    }
    .doc-numero {
      font-size: 17px;
      font-weight: 700;
      color: #111;
      margin-top: 4px;
    }
    .doc-date {
      font-size: 12px;
      color: #111;
      margin-top: 3px;
    }
    .info-row {
      display: flex;
      justify-content: space-between;
      gap: 16px;
      margin-bottom: 20px;
    }
    .info-box {
      width: 41%;
      border: 1px solid #E3E0D0;
      border-top: 3px solid #B5A11E;
      padding: 14px;
      min-height: 150px;
    }
    .info-heading {
      font-size: 17px;
      font-weight: 700;
      margin: 0 0 8px 0;
      color: #111;
    }
    .info-line {
      margin-bottom: 3px;
      font-size: 12px;
    }
    .info-address {
      white-space: pre-line;
      margin-bottom: 4px;
    }
    .gold-label {
      color: #B5A11E;
      font-weight: 600;
    }
    table.lines-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 18px;
    }
    table.lines-table thead {
      display: table-header-group;
    }
    table.lines-table thead th {
      background: #F6F2DF;
      border-top: 3px solid #B5A11E;
      border-bottom: 1px solid #E3E0D0;
      padding: 8px 6px;
      text-align: left;
      font-weight: 700;
      font-size: 12px;
      color: #111;
    }
    table.lines-table thead th.num,
    table.lines-table tbody td.num {
      text-align: right;
    }
    table.lines-table tbody td.center {
      text-align: center;
    }
    table.lines-table tbody tr {
      page-break-inside: avoid;
    }
    table.lines-table tbody td {
      padding: 7px 6px;
      border-bottom: 1px solid #E3E0D0;
      font-size: 12px;
      vertical-align: top;
    }
    table.lines-table tbody tr.bl-row td {
      font-size: 14px;
      font-weight: 500;
      padding: 8px 6px;
      border-bottom: 1px solid #E3E0D0;
    }
    table.lines-table tbody tr.subtotal-row td {
      border-bottom: none;
      padding-top: 10px;
      text-align: right;
      font-size: 15px;
      font-weight: 700;
    }
    .bottom-block {
      page-break-inside: avoid;
    }
    .totals-area {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      margin-top: 10px;
    }
    .tva-table {
      width: 31%;
      margin-left: 23%;
      border-collapse: collapse;
    }
    .tva-spacer {
      width: 31%;
      margin-left: 23%;
    }
    .tva-table th {
      background: #F6F2DF;
      border-top: 2px solid #B5A11E;
      border-bottom: 1px solid #E3E0D0;
      padding: 6px 8px;
      text-align: left;
      font-weight: 700;
      font-size: 11px;
    }
    .tva-table th.num,
    .tva-table td.num {
      text-align: right;
    }
    .tva-table td {
      padding: 6px 8px;
      border-bottom: 1px solid #E3E0D0;
      font-size: 11px;
    }
    .right-totals-wrap {
      width: 40%;
      margin-left: auto;
    }
    .totals-table {
      width: 100%;
      border-collapse: collapse;
      border-top: 3px solid #B5A11E;
    }
    .totals-table tr:nth-child(odd) {
      background: #fff;
    }
    .totals-table tr:nth-child(even) {
      background: #FBF9F0;
    }
    .totals-table td {
      padding: 6px 8px;
      border-bottom: 1px solid #E3E0D0;
      font-size: 12px;
    }
    .totals-table td.val {
      text-align: right;
      font-weight: 600;
    }
    .net-box {
      margin-top: 40px;
      border-top: 3px solid #B5A11E;
      background: #F6F2DF;
      padding: 10px 10px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-weight: 700;
    }
    .net-box .net-val {
      font-size: 15px;
    }
    .words-block {
      margin-top: 24px;
      font-size: 12px;
    }
    .words-line {
      font-weight: 600;
      margin-top: 3px;
    }
    .stamp-wrap {
      margin-top: 60px;
    }
    .stamp-img {
      max-width: 220px;
      max-height: 80px;
    }
    .stamp-box {
      width: 220px;
      min-height: 60px;
      border: 3px double #2b2a6b;
      padding: 5px 8px;
      text-align: center;
      color: #2b2a6b;
      font-family: Arial, Tahoma, 'Segoe UI', sans-serif;
      font-weight: 700;
      font-size: 9px;
      line-height: 1.3;
    }
    .stamp-ar-title {
      font-size: 10px;
    }
    .stamp-ar-sub {
      font-size: 8.5px;
    }
    .stamp-lat {
      font-size: 9px;
    }
  </style>
</head>
<body>
  <div class="page">
    <div class="header-row">
      <img src="${escapeHtml(logoUrl)}" alt="Logo" class="header-logo" />
      <div class="header-meta">
        <div class="doc-title">FACTURE</div>
        <div class="doc-numero">${escapeHtml(numero)}</div>
        <div class="doc-date">Date. <b>${escapeHtml(dateStr)}</b></div>
      </div>
    </div>

    <div class="info-row">
      <div class="info-box">
        <div class="info-heading">Informations vendeur</div>
        <div class="info-line"><b>${escapeHtml(COMPANY.name)}</b></div>
        <div class="info-line">${escapeHtml(COMPANY.shortName)}</div>
        <div class="info-line">${escapeHtml(COMPANY.address)}</div>
        <div class="info-line"><span class="gold-label">Numéro fiscal :</span> ${escapeHtml(COMPANY.matriculeFiscal)}</div>
        <div class="info-line"><span class="gold-label">responsable:</span> ${escapeHtml(COMPANY.responsable)}</div>
        ${COMPANY.mobiles
          .map(m => `<div class="info-line"><span class="gold-label">Mobile :</span> ${escapeHtml(m)}</div>`)
          .join('')}
        <div class="info-line"><span class="gold-label">Email :</span> ${escapeHtml(COMPANY.email)}</div>
      </div>

      <div class="info-box">
        <div class="info-heading">Informations client</div>
        <div class="info-line"><b>${escapeHtml(invoice.client_name || '')}</b></div>
        ${
          invoice.client_address
            ? `<div class="info-line info-address">${escapeHtml(invoice.client_address)}</div>`
            : ''
        }
        ${clientMfHtml}
      </div>
    </div>

    <table class="lines-table">
      <thead>
        <tr>
          <th style="width:28px">#</th>
          <th>Référence</th>
          <th>Description</th>
          <th class="num">Quantité</th>
          <th style="text-align:center">Unité</th>
          <th class="num">PU HT</th>
          <th class="num">TVA</th>
          <th class="num">Total HT</th>
        </tr>
      </thead>
      <tbody>
        ${blRowHtml}
        ${linesHtml}
        <tr class="subtotal-row">
          <td colspan="8">SOUS-TOTAL HT : ${fmtDT(totalHt)}</td>
        </tr>
      </tbody>
    </table>

    <div class="bottom-block">
      <div class="totals-area">
        ${tvaLeftHtml}
        <div class="right-totals-wrap">
          <table class="totals-table">
            <tbody>
              <tr>
                <td>TOTAL HT</td>
                <td class="val">${fmtDT(totalHt)}</td>
              </tr>
              <tr>
                <td>BASE TVA</td>
                <td class="val">${fmtDT(baseTva)}</td>
              </tr>
              <tr>
                <td>TOTAL TVA</td>
                <td class="val">${fmtDT(totalTax)}</td>
              </tr>
              <tr>
                <td>Timbre fiscal</td>
                <td class="val">${fmtDT(timbre)}</td>
              </tr>
            </tbody>
          </table>

          <div class="net-box">
            <span>NET À PAYER</span>
            <span class="net-val">${fmtDT(netAPayer)}</span>
          </div>
        </div>
      </div>

      <div class="words-block">
        <div>Arrêtée la présente facture à la somme de :</div>
        <div class="words-line">${escapeHtml(words)}</div>
      </div>

      <div class="stamp-wrap">
        ${stampHtml}
      </div>
    </div>
  </div>
</body>
</html>`;
}

export function printHTML(html, title) {
  const win = window.open('', '_blank');
  if (!win) {
    // Fallback: hidden iframe print
    try {
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      document.body.appendChild(iframe);

      const prevTitle = document.title;
      if (title) document.title = title;

      const doc = iframe.contentWindow?.document;
      if (!doc) throw new Error('Iframe unavailable');
      doc.open();
      doc.write(html);
      doc.close();

      const cleanup = () => {
        document.title = prevTitle;
        setTimeout(() => iframe.remove(), 500);
      };
      window.addEventListener('afterprint', cleanup, { once: true });
      setTimeout(() => {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
        setTimeout(cleanup, 2000);
      }, 300);
      return;
    } catch {
      alert('Please allow popups to print / save as PDF');
      return;
    }
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
  if (title) {
    win.document.title = title;
  }

  let printed = false;
  const doPrint = () => {
    if (printed) return;
    printed = true;
    win.focus();
    win.print();
  };

  const imgs = Array.from(win.document.images || []);
  if (imgs.length === 0) {
    setTimeout(doPrint, 100);
    return;
  }

  let pending = imgs.length;
  const onDone = () => {
    pending -= 1;
    if (pending <= 0) doPrint();
  };

  for (const img of imgs) {
    if (img.complete) {
      pending -= 1;
    } else {
      img.addEventListener('load', onDone, { once: true });
      img.addEventListener('error', onDone, { once: true });
    }
  }
  if (pending <= 0) {
    setTimeout(doPrint, 100);
  } else {
    setTimeout(doPrint, 2000);
  }
}
