import { parseRupiah } from "@/domain/money";

/** Raw "Saldo awal" text → number; empty clears (null); anything parseRupiah rejects is 'invalid'. */
export function parseSaldoAwalInput(raw: string): number | null | "invalid" {
  if (raw.trim() === "") return null;
  const n = parseRupiah(raw);
  return n === null ? "invalid" : n;
}

export const SALDO_FORMAT_ERROR = "Format angka tidak valid";
