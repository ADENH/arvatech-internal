import { z } from "zod";
import { parseDateId } from "@/domain/dates";
import { parseRupiah } from "@/domain/money";

export type CashInInput = {
  date: string;
  amount: number;
  categoryId: string;
  description: string;
  projectId: string | null;
  terminId: string | null;
};
export type CashOutInput = Omit<CashInInput, "terminId">;

const dateStr = z
  .string()
  .refine((s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && parseDateId(s) === s, "Tanggal tidak valid");

const base = {
  date: dateStr,
  amount: z
    .number({ error: "Jumlah harus berupa angka" })
    .int("Jumlah harus bilangan bulat")
    .positive("Jumlah harus lebih dari 0")
    .max(Number.MAX_SAFE_INTEGER, "Jumlah terlalu besar"),
  categoryId: z.string().min(1, "Kategori wajib dipilih"),
  description: z.string().max(500, "Keterangan maksimal 500 karakter"),
  projectId: z.string().min(1).nullable(),
};

export const cashInSchema = z.object({ ...base, terminId: z.string().min(1).nullable() });
export const cashOutSchema = z.object(base);
export const linksSchema = z
  .array(z.object({ cashInId: z.string().min(1), terminId: z.string().min(1).nullable() }))
  .max(500, "Terlalu banyak baris");

/** Raw strings as typed in the quick-add form. */
export type CashFormPayload = {
  kind: "masuk" | "keluar";
  date: string;
  amount: string;
  categoryId: string;
  description: string;
  projectId: string;
  terminId: string;
};

export function toCashInput(p: CashFormPayload): CashInInput {
  return {
    date: parseDateId(p.date) ?? p.date.trim(),
    amount: parseRupiah(p.amount) ?? NaN,
    categoryId: p.categoryId,
    description: p.description.trim(),
    projectId: p.projectId || null,
    terminId: p.kind === "masuk" ? p.terminId || null : null,
  };
}
