// round half-up to 3 decimals, immune to float artefacts (1.0005 -> 1.001)
export function round3(x) {
  const n = Number(x);
  if (!Number.isFinite(n)) return 0;
  return Number(Math.round(Number(n.toFixed(9) + 'e3')) + 'e-3');
}

export const toMillimes = x => Math.round(round3(x) * 1000);
export const fromMillimes = m => m / 1000;
export const ttcToHt = (ttc, rate) => round3(Number(ttc) / (1 + Number(rate) / 100));
export const htToTtc = (ht, rate) => round3(Number(ht) * (1 + Number(rate) / 100));

export function fmt3(n) {
  const val = round3(n);
  return new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  })
    .format(val)
    .replace(/[\u202f\u00a0]/g, ' ');
}

export function fmtDT(n) {
  return `${fmt3(n)} DT`;
}

export function parseNum(str) {
  if (typeof str === 'number') return Number.isFinite(str) ? str : NaN;
  if (str === null || str === undefined) return NaN;
  const cleaned = String(str).trim().replace(/[\s\u202f\u00a0]+/g, '').replace(',', '.');
  if (cleaned === '') return NaN;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
}
