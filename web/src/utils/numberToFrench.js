import { toMillimes } from './money.js';

const UNITS = [
  'zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf',
  'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf',
];

const TENS = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante', 'quatre-vingt', 'quatre-vingt'];

function under100(n, isFinal = true) {
  if (n < 20) return UNITS[n];
  const t = Math.floor(n / 10);
  const u = n % 10;
  if (t === 7 || t === 9) {
    const base = TENS[t];
    const rem = 10 + u;
    if (t === 7 && u === 1) return `${base} et onze`;
    return `${base}-${UNITS[rem]}`;
  }
  if (t === 8) {
    if (u === 0) return isFinal ? 'quatre-vingts' : 'quatre-vingt';
    return `quatre-vingt-${UNITS[u]}`;
  }
  if (u === 0) return TENS[t];
  if (u === 1) return `${TENS[t]} et un`;
  return `${TENS[t]}-${UNITS[u]}`;
}

function under1000(n, isFinal) {
  const h = Math.floor(n / 100);
  const rem = n % 100;
  const parts = [];
  if (h === 1) {
    parts.push('cent');
  } else if (h > 1) {
    parts.push(rem === 0 && isFinal ? `${UNITS[h]} cents` : `${UNITS[h]} cent`);
  }
  if (rem > 0) {
    parts.push(under100(rem, isFinal));
  }
  return parts.join(' ');
}

function integerToFrench(n) {
  if (n === 0) return 'zéro';
  const millions = Math.floor(n / 1000000);
  const thousands = Math.floor((n % 1000000) / 1000);
  const rest = n % 1000;

  const parts = [];
  if (millions > 0) {
    const mWords = under1000(millions, false);
    parts.push(millions === 1 ? 'un million' : `${mWords} millions`);
  }
  if (thousands > 0) {
    if (thousands === 1) {
      parts.push('mille');
    } else {
      parts.push(`${under1000(thousands, false)} mille`);
    }
  }
  if (rest > 0) {
    parts.push(under1000(rest, true));
  } else if (millions > 0 && thousands === 0) {
    return `${parts.join(' ')} de`;
  }
  return parts.join(' ');
}

export function amountToFrenchWords(netAPayer) {
  const totalMillimes = Math.max(0, toMillimes(netAPayer));
  const dinars = Math.floor(totalMillimes / 1000);
  const millimes = totalMillimes % 1000;

  const parts = [];
  if (dinars > 0) {
    const dWords = integerToFrench(dinars);
    parts.push(`${dWords} ${dinars === 1 ? 'dinar' : 'dinars'}`);
  }
  if (millimes > 0) {
    const mWords = integerToFrench(millimes);
    parts.push(`${mWords} ${millimes === 1 ? 'millime' : 'millimes'}`);
  }
  if (parts.length === 0) {
    return 'zéro dinar';
  }
  return parts.join(' ');
}
