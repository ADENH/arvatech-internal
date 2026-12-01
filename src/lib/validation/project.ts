import { z } from "zod";
import { parseDateId } from "@/domain/dates";
import { formatRupiah } from "@/domain/money";
import type { PaymentScheme, ProjectJenis, ProjectStatus } from "@/db/schema/enums";

export const STATUS_OPTIONS: { value: ProjectStatus; label: string }[] = [
  { value: "prospek", label: "Prospek" },
  { value: "berjalan", label: "Berjalan" },
  { value: "tertunda", label: "Tertunda" },
  { value: "selesai", label: "Selesai" },
  { value: "batal", label: "Batal" },
];
export const JENIS_OPTIONS: { value: ProjectJenis; label: string }[] = [
  { value: "proyek", label: "Proyek" },
  { value: "maintenance", label: "Maintenance" },
];
export const SCHEME_OPTIONS: { value: PaymentScheme; label: string }[] = [
  { value: "lunas_awal", label: "Lunas di awal" },
  { value: "dp_pelunasan", label: "DP + pelunasan" },
  { value: "termin", label: "Termin" },
];

export type ProjectInput = {
  clientId: string;
  name: string;
  jenis: ProjectJenis;
  status: ProjectStatus;
  progress: number;
  startDate: string | null;
  targetDate: string | null;
  contractValue: number;
  paymentScheme: PaymentScheme;
  notionUrl: string | null;
  notes: string;
};
/** `id` is the existing termin's id when editing a project; absent for new rows. */
export type TerminInput = { id?: string; label: string; amount: number; dueDate: string };

const dateStr = z
  .string()
  .refine((s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && parseDateId(s) === s, "Tanggal tidak valid");

export const projectInputSchema = z
  .object({
    clientId: z.string().min(1, "Klien wajib dipilih"),
    name: z.string().trim().min(1, "Nama wajib diisi").max(200, "Nama maksimal 200 karakter"),
    jenis: z.enum(["proyek", "maintenance"], { error: "Jenis tidak valid" }),
    status: z.enum(["prospek", "berjalan", "tertunda", "selesai", "batal"], { error: "Status tidak valid" }),
    progress: z
      .number({ error: "Progres harus berupa angka" })
      .int("Progres harus bilangan bulat")
      .min(0, "Progres minimal 0")
      .max(100, "Progres maksimal 100"),
    startDate: dateStr.nullable(),
    targetDate: dateStr.nullable(),
    contractValue: z
      .number({ error: "Nilai kontrak harus berupa angka" })
      .int("Nilai kontrak harus bilangan bulat")
      .min(0, "Nilai kontrak tidak boleh negatif")
      .max(Number.MAX_SAFE_INTEGER, "Nilai kontrak terlalu besar"),
    paymentScheme: z.enum(["lunas_awal", "dp_pelunasan", "termin"], { error: "Skema tidak valid" }),
    notionUrl: z
      .string()
      .max(2000, "Tautan terlalu panjang")
      .refine(
        (s) => s.startsWith("https://www.notion.so/") || s.startsWith("https://notion.so/"),
        "Tautan harus diawali https://www.notion.so/ atau https://notion.so/",
      )
      .nullable(),
    notes: z.string().max(5000, "Catatan maksimal 5000 karakter"),
  })
  .superRefine((v, ctx) => {
    if (v.startDate && v.targetDate && v.targetDate < v.startDate) {
      ctx.addIssue({ code: "custom", path: ["targetDate"], message: "Target tidak boleh sebelum tanggal mulai" });
    }
  });

export const terminInputSchema = z.object({
  id: z.string().min(1).optional(),
  label: z.string().trim().min(1, "Label wajib diisi").max(200, "Label maksimal 200 karakter"),
  amount: z
    .number({ error: "Jumlah harus berupa angka" })
    .int("Jumlah harus bilangan bulat")
    .positive("Jumlah harus lebih dari 0")
    .max(Number.MAX_SAFE_INTEGER, "Jumlah terlalu besar"),
  dueDate: dateStr,
});
export const terminsSchema = z.array(terminInputSchema).max(60, "Terlalu banyak termin");

export const clientInputSchema = z.object({
  name: z.string().trim().min(1, "Nama wajib diisi").max(200, "Nama maksimal 200 karakter"),
  notes: z.string().max(5000, "Catatan maksimal 5000 karakter"),
});

/** Flatten zod issues to `{ "termins.0.amount": "message" }` (first message per path). */
export function fieldErrors(err: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of err.issues) {
    const key = i.path.join(".") || "_";
    if (!(key in out)) out[key] = i.message;
  }
  return out;
}

const SCHEME_EXPECTED: Partial<Record<PaymentScheme, { n: number; label: string }>> = {
  lunas_awal: { n: 1, label: "Lunas di awal" },
  dp_pelunasan: { n: 2, label: "DP + pelunasan" },
};

/** Non-blocking hints about the termin plan; null when nothing looks off. */
export function schemeWarning(input: ProjectInput, termins: TerminInput[]): string | null {
  const parts: string[] = [];
  const exp = SCHEME_EXPECTED[input.paymentScheme];
  if (exp && termins.length !== exp.n) parts.push(`Skema ${exp.label} biasanya ${exp.n} termin.`);
  const total = termins.reduce((s, t) => s + (Number.isFinite(t.amount) ? t.amount : 0), 0);
  if (total !== input.contractValue) {
    parts.push(
      `Total termin ${formatRupiah(total)} berbeda ${formatRupiah(Math.abs(total - input.contractValue))} dari nilai kontrak.`,
    );
  }
  return parts.length ? parts.join(" ") : null;
}
