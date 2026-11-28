// round half-up to 3 decimals, immune to float artefacts (1.0005 -> 1.001)
function round3(x) {
  const n = Number(x);
  if (!Number.isFinite(n)) return 0;
  return Number(Math.round(Number(n.toFixed(9) + 'e3')) + 'e-3');
}

const toMillimes = x => Math.round(round3(x) * 1000);
const fromMillimes = m => m / 1000;
const ttcToHt = (ttc, rate) => round3(Number(ttc) / (1 + Number(rate) / 100));
const htToTtc = (ht, rate) => round3(Number(ht) * (1 + Number(rate) / 100));

module.exports = {
  round3,
  toMillimes,
  fromMillimes,
  ttcToHt,
  htToTtc,
};
