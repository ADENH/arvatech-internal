export function parseRupiah(input: string): number | null {
  let s = input.trim();
  if (!s) return null;

  let negative = false;
  if (s.startsWith('(') && s.endsWith(')')) {
    negative = true;
    s = s.slice(1, -1).trim();
  }
  if (s.startsWith('-')) {
    negative = true;
    s = s.slice(1).trim();
  }
  s = s.replace(/^rp\.?\s*/i, '');
  if (!/^\d[\d.,]*$/.test(s)) return null;

  const lastSep = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  if (lastSep !== -1) {
    const tail = s.slice(lastSep + 1);
    if (tail.length === 2) {
      if (tail !== '00') return null;
      s = s.slice(0, lastSep);
    } else if (tail.length !== 3) {
      return null;
    }
  }
  if (!/^(\d+|\d{1,3}([.,])\d{3}(\2\d{3})*)$/.test(s)) return null;

  const n = Number(s.replace(/[.,]/g, ''));
  if (!Number.isSafeInteger(n)) return null;
  return negative && n !== 0 ? -n : n;
}

function group(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function formatRupiah(n: number): string {
  const r = Math.round(Math.abs(n));
  return `${n < 0 && r !== 0 ? '-' : ''}Rp ${group(r)}`;
}

const TIERS: [number, string][] = [
  [1e3, 'rb'],
  [1e6, 'jt'],
  [1e9, 'M'],
];

export function formatRupiahCompact(n: number): string {
  const abs = Math.round(Math.abs(n));
  const sign = n < 0 && abs !== 0 ? '-' : '';
  let idx = -1;
  TIERS.forEach(([div], i) => {
    if (abs >= div) idx = i;
  });
  while (idx >= 0) {
    const [div, unit] = TIERS[idx];
    const v = Math.round((abs / div) * 10) / 10;
    // Rounding can reach 1000 of this unit (999_950 -> "1000 rb"): promote to the next tier.
    if (v >= 1000 && idx < TIERS.length - 1) {
      idx++;
      continue;
    }
    return `${sign}Rp ${v.toString().replace('.', ',')} ${unit}`;
  }
  return `${sign}Rp ${abs}`;
}
