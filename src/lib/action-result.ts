import { AuthError } from "@/lib/auth/actor";
import { DomainError } from "@/services/errors";

export type ActionResult = { ok: true } | { ok: false; error: string; fields?: Record<string, string> };

const DOMAIN_MESSAGES: Record<string, string> = {
  invalid_input: "Periksa kembali isian yang ditandai.",
  not_found: "Data tidak ditemukan. Mungkin sudah dihapus.",
  termin_has_payments: "Termin yang sudah punya pembayaran tidak bisa dihapus.",
  has_payments: "Project ini sudah punya catatan kas, jadi tidak bisa dihapus.",
  client_in_use: "Klien ini masih dipakai project, jadi tidak bisa dihapus.",
  termin_project_mismatch: "Termin itu milik project lain. Pilih termin dari project yang sama.",
  last_admin: "Harus ada minimal satu admin aktif. Perubahan ini dibatalkan.",
  email_taken: "Email itu sudah terdaftar.",
  category_exists: "Kategori dengan nama itu sudah ada.",
  import_locked: "Import sudah dikunci dan tidak bisa dibuka kembali.",
  client_internal: "Klien internal tidak bisa dihapus atau diganti namanya.",
};

/** Turn a thrown error into a safe, user-facing Indonesian message (no stack traces, no internals). */
export function toActionError(err: unknown): ActionResult & { ok: false } {
  if (err instanceof DomainError) {
    return {
      ok: false,
      error: DOMAIN_MESSAGES[err.code] ?? "Permintaan tidak dapat diproses.",
      fields: err.fields,
    };
  }
  if (err instanceof AuthError) {
    if (err.code === "forbidden") return { ok: false, error: "Anda tidak punya izin untuk tindakan ini." };
    return { ok: false, error: "Sesi Anda berakhir. Muat ulang halaman dan masuk kembali." };
  }
  console.error("action failed", err);
  return { ok: false, error: "Terjadi kesalahan. Coba lagi." };
}
