import { z } from "zod";
import { parseDateId } from "@/domain/dates";

const role = z.enum(["viewer", "editor", "admin"], { error: "Peran tidak valid" });
const kind = z.enum(["masuk", "keluar"], { error: "Jenis kategori tidak valid" });

const email = z.string().trim().toLowerCase().max(200, "Email terlalu panjang").pipe(z.email("Email tidak valid"));
const userName = z.string().trim().min(1, "Nama wajib diisi").max(100, "Nama maksimal 100 karakter");
const categoryName = z.string().trim().min(1, "Nama wajib diisi").max(60, "Nama maksimal 60 karakter");

export const newUserSchema = z.object({ email, name: userName, role });
export const userPatchSchema = z.object({
  name: userName.optional(),
  role: role.optional(),
  active: z.boolean({ error: "Status tidak valid" }).optional(),
});

export const newCategorySchema = z.object({ kind, name: categoryName });
export const categoryPatchSchema = z.object({
  name: categoryName.optional(),
  active: z.boolean({ error: "Status tidak valid" }).optional(),
});

export const settingsPatchSchema = z.object({
  dataLengkapSejak: z
    .string()
    .refine((s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && parseDateId(s) === s, "Tanggal tidak valid")
    .optional(),
  saldoAwal: z
    .number({ error: "Saldo awal harus berupa angka" })
    .int("Saldo awal harus bilangan bulat")
    .min(Number.MIN_SAFE_INTEGER, "Saldo awal terlalu besar")
    .max(Number.MAX_SAFE_INTEGER, "Saldo awal terlalu besar")
    .nullable()
    .optional(),
  importLocked: z.boolean({ error: "Nilai tidak valid" }).optional(),
});

export type NewUserInput = z.input<typeof newUserSchema>;
export type UserPatch = z.input<typeof userPatchSchema>;
export type NewCategoryInput = z.input<typeof newCategorySchema>;
export type CategoryPatch = z.input<typeof categoryPatchSchema>;
export type SettingsPatch = z.input<typeof settingsPatchSchema>;
