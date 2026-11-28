import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeInvoice } from '../src/utils/invoiceCalc.js';
import { buildInvoiceHTML } from '../src/utils/invoicePrint.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(__dirname, '..');

const calc = computeInvoice(
  [
    { quantity: 30, unit_price_ttc: 3.7, tax_rate: 19 },
    { quantity: 8, unit_price_ttc: 3.65, tax_rate: 19 },
  ],
  { tvaActive: true, timbre: 1 }
);

const sampleInvoice = {
  id: 32,
  numero: 'FAC-2026-000032',
  date: '2026-07-17',
  bl_reference: 'BL-2026-000031',
  tva_active: true,
  client_name: 'DOYIELD Tunisie',
  client_address: 'ROUTE EL AIN KM 2 RES.PRESTIGE MERKEZ CHAKER\n3072 Sfax Est Tunisie',
  client_matricule_fiscal: '1942605x',
  total_ht: calc.total_ht,
  total_tax: calc.total_tax,
  total_ttc: calc.total_ttc,
  timbre_fiscal: calc.timbre_fiscal,
  net_a_payer: calc.net_a_payer,
  tva_summary: calc.tva_summary,
  lines: [
    {
      reference: 'T1.5',
      product_name: 'TIJANE',
      size_value: 1.5,
      size_unit: 'Lt',
      quantity: 30,
      ...calc.lines[0],
    },
    {
      reference: 'Sab1.5',
      product_name: 'Sabrine',
      size_value: 1.5,
      size_unit: 'Lt',
      quantity: 8,
      ...calc.lines[1],
    },
  ],
};

const html = buildInvoiceHTML(sampleInvoice, { logoUrl: './public/logo.jpg' });
const outPath = path.join(webDir, 'sample-output.html');
fs.writeFileSync(outPath, html, 'utf8');
console.log('Wrote:', outPath);
