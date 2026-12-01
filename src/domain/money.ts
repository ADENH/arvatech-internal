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

function oneDecimal(v: number): string {
  return (Math.round(v * 10) / 10).toString().replace('.', ',');
}

export function formatRupiahCompact(n: number): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1e9) return `${sign}Rp ${oneDecimal(abs / 1e9)} M`;
  if (abs >= 1e6) return `${sign}Rp ${oneDecimal(abs / 1e6)} jt`;
  if (abs >= 1e3) return `${sign}Rp ${oneDecimal(abs / 1e3)} rb`;
  return `${sign}Rp ${Math.round(abs)}`;
}
