import Link from "next/link";
import { Forbidden, pageActor } from "@/lib/page-auth";

const SECTIONS = [
  { href: "/pengaturan/pengguna", title: "Pengguna & peran", desc: "Tambah pengguna, ubah peran, nonaktifkan, reset TOTP." },
  { href: "/pengaturan/kategori", title: "Kategori", desc: "Kategori kas masuk dan keluar." },
  { href: "/pengaturan/keuangan", title: "Keuangan", desc: "Data lengkap sejak, saldo awal, kunci import." },
  { href: "/pengaturan/impor", title: "Impor awal", desc: "Impor kas dari Google Sheets dan project dari Notion (CSV)." },
  { href: "/pengaturan/audit", title: "Log audit", desc: "Riwayat perubahan data." },
];

export default async function PengaturanPage() {
  const actor = await pageActor("admin");
  if (!actor) return <Forbidden />;
  return (
    <main className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Pengaturan</h1>
      <ul className="grid max-w-3xl gap-3 sm:grid-cols-2">
        {SECTIONS.map((s) => (
          <li key={s.href}>
            <Link href={s.href} className="block rounded border border-zinc-200 p-4 hover:bg-zinc-50">
              <span className="font-medium">{s.title}</span>
              <span className="mt-1 block text-sm text-zinc-600">{s.desc}</span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
