const jakartaFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function todayJakarta(now: Date = new Date()): string {
  return jakartaFmt.format(now);
}

export function monthKey(date: string): string {
  return date.slice(0, 7);
}

function build(y: number, m: number, d: number): string | null {
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function parseDateId(input: string): string | null {
  const s = input.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return build(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (m) return build(Number(m[3]), Number(m[2]), Number(m[1]));
  return null;
}

/**
 * True when a numeric date is only valid read as month/day (US order): first part 1-12, second part 13-31,
 * e.g. "1/15/2026". One such value means the whole column is M/D and every D/M reading of it is suspect.
 */
export function looksMonthFirst(input: string): boolean {
  const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(input.trim());
  if (!m) return false;
  const first = Number(m[1]);
  const second = Number(m[2]);
  return first >= 1 && first <= 12 && second > 12 && second <= 31;
}

// English and Indonesian month names, full and abbreviated (lowercase, without a trailing dot).
const MONTHS: Record<string, number> = {
  january: 1, januari: 1, jan: 1,
  february: 2, februari: 2, feb: 2, peb: 2,
  march: 3, maret: 3, mar: 3,
  april: 4, apr: 4,
  may: 5, mei: 5,
  june: 6, juni: 6, jun: 6,
  july: 7, juli: 7, jul: 7,
  august: 8, agustus: 8, aug: 8, agu: 8, agt: 8, ags: 8,
  september: 9, sept: 9, sep: 9,
  october: 10, oktober: 10, oct: 10, okt: 10,
  november: 11, nov: 11, nop: 11,
  december: 12, desember: 12, dec: 12, des: 12,
};

function monthNumber(name: string): number | null {
  return MONTHS[name.toLowerCase().replace(/\.$/, '')] ?? null;
}

/**
 * CSV import only (manual forms keep the strict parseDateId): the strict formats plus unambiguous month-name
 * dates as exported by Notion or typed in Indonesian, e.g. "January 15, 2026", "Jan 15, 2026",
 * "15 Januari 2026", "15 Agu 2026". Null for anything else.
 */
export function parseDateLoose(input: string): string | null {
  const strict = parseDateId(input);
  if (strict !== null) return strict;
  const s = input.trim().replace(/\s+/g, ' ');
  let m = /^([A-Za-z]+\.?) (\d{1,2}),? (\d{4})$/.exec(s); // Month D, YYYY
  if (m) {
    const month = monthNumber(m[1]);
    return month === null ? null : build(Number(m[3]), month, Number(m[2]));
  }
  m = /^(\d{1,2}) ([A-Za-z]+\.?),? (\d{4})$/.exec(s); // D Month YYYY
  if (m) {
    const month = monthNumber(m[2]);
    return month === null ? null : build(Number(m[3]), month, Number(m[1]));
  }
  return null;
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
