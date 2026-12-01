const HHMM = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** "Terlalu banyak percobaan. Coba lagi setelah HH:MM WIB." for a lockout ending at `lockedUntil`. */
export function lockMessage(lockedUntil: Date | undefined): string {
  if (!lockedUntil) return "Terlalu banyak percobaan. Coba lagi nanti.";
  return `Terlalu banyak percobaan. Coba lagi setelah ${HHMM.format(lockedUntil)} WIB.`;
}
