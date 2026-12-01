export const MIN_TAHUN = 2000;
export const MAX_TAHUN = 2100;

/** Parses the `?tahun=` query value; anything but a 4-digit year in 2000-2100 yields `currentYear`. */
export function parseTahun(param: string | string[] | undefined, currentYear: number): number {
  const raw = Array.isArray(param) ? param[0] : param;
  if (!raw || !/^\d{4}$/.test(raw)) return currentYear;
  const y = Number(raw);
  return y >= MIN_TAHUN && y <= MAX_TAHUN ? y : currentYear;
}
