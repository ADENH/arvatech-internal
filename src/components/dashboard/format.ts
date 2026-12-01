const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

/** 'YYYY-MM-DD' -> 'dd MMM yyyy' (Bahasa Indonesia month abbreviations). */
export function tanggalPendek(date: string): string {
  const [y, m, d] = date.split("-");
  return `${d} ${BULAN[Number(m) - 1]} ${y}`;
}

/** 'YYYY-MM' -> 'MMM'. */
export function namaBulan(month: string): string {
  return BULAN[Number(month.slice(5, 7)) - 1];
}
