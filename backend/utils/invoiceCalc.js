const { round3, toMillimes, fromMillimes, ttcToHt } = require('./money');

function buildTvaSummaryFromLines(lines, tvaActive) {
  if (!tvaActive) return [];
  const groups = new Map();
  for (const line of lines) {
    const rate = Number(line.tax_rate);
    if (!Number.isFinite(rate) || rate <= 0) continue;
    const prev = groups.get(rate) || 0;
    groups.set(rate, prev + toMillimes(line.line_total_ht));
  }
  const summary = [];
  for (const rate of Array.from(groups.keys()).sort((a, b) => a - b)) {
    const base = fromMillimes(groups.get(rate));
    const amount = round3((base * rate) / 100);
    summary.push({ rate, base, amount });
  }
  return summary;
}

function computeInvoice(lines, { tvaActive = true, timbre = 0 } = {}) {
  const computedLines = lines.map(line => {
    const qty = Number(line.quantity);
    const unit_price_ttc = round3(line.unit_price_ttc);
    const variantRate = Number(line.tax_rate);
    const unit_price_ht = ttcToHt(unit_price_ttc, variantRate);
    const appliedRate = tvaActive ? variantRate : 0;
    const line_total_ht = round3(qty * unit_price_ht);
    const line_total_ttc = round3(line_total_ht * (1 + appliedRate / 100));
    return {
      unit_price_ttc,
      unit_price_ht,
      tax_rate: appliedRate,
      line_total_ht,
      line_total_ttc,
    };
  });

  const tva_summary = buildTvaSummaryFromLines(computedLines, tvaActive);

  let totalHtMillimes = 0;
  for (const l of computedLines) {
    totalHtMillimes += toMillimes(l.line_total_ht);
  }
  let totalTaxMillimes = 0;
  for (const s of tva_summary) {
    totalTaxMillimes += toMillimes(s.amount);
  }

  const total_ht = fromMillimes(totalHtMillimes);
  const total_tax = fromMillimes(totalTaxMillimes);
  const total_ttc = fromMillimes(totalHtMillimes + totalTaxMillimes);
  const timbre_fiscal = round3(timbre || 0);
  const net_a_payer = fromMillimes(totalHtMillimes + totalTaxMillimes + toMillimes(timbre_fiscal));

  return {
    lines: computedLines,
    tva_summary,
    total_ht,
    total_tax,
    total_ttc,
    timbre_fiscal,
    net_a_payer,
  };
}

module.exports = {
  computeInvoice,
  buildTvaSummaryFromLines,
};
