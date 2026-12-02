import { formatRupiah, formatRupiahCompact } from "@/domain/money";
import type { DashboardData } from "@/services/dashboard";

type Card = { label: string; value: string; title?: string; hint?: string; tone?: "neg" | "warn" };

export function Cards({ kartu, year }: { kartu: DashboardData["kartu"]; year: number }) {
  const money = (n: number): Pick<Card, "value" | "title"> => ({ value: formatRupiahCompact(n), title: formatRupiah(n) });
  const cards: Card[] = [
    {
      label: `Total nilai project ${year}`,
      ...money(kartu.totalNilaiProject),
      hint:
        kartu.projectTanpaTanggal > 0
          ? `${kartu.projectTanpaTanggal} project tanpa tanggal mulai tidak dihitung`
          : undefined,
    },
    {
      label: "Project berjalan",
      value: `${kartu.projectBerjalan.berjalan} dari ${kartu.projectBerjalan.total}`,
      hint: "tidak termasuk batal",
    },
    {
      label: "Kas bersih bulan ini",
      ...money(kartu.kasBersihBulanIni),
      tone: kartu.kasBersihBulanIni < 0 ? "neg" : undefined,
    },
    {
      label: `Profit ${year} (basis kas)`,
      ...money(kartu.profitTahunBerjalan),
      tone: kartu.profitTahunBerjalan < 0 ? "neg" : undefined,
    },
    { label: "Piutang", ...money(kartu.piutang) },
    { label: "Piutang telat", ...money(kartu.piutangTelat), tone: kartu.piutangTelat > 0 ? "warn" : undefined },
    { label: "Akan ditagih", ...money(kartu.akanDitagih) },
    { label: "Pipeline (prospek)", ...money(kartu.pipeline) },
  ];
  if (kartu.saldoKas !== null) cards.push({ label: "Saldo kas", ...money(kartu.saldoKas) });

  return (
    <section aria-label="Ringkasan" className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {cards.map((c) => (
        <div key={c.label} className="min-w-0 rounded-lg border border-zinc-200 bg-white p-3">
          <div className="text-xs text-zinc-600">{c.label}</div>
          <div
            title={c.title}
            className={`mt-1 truncate text-lg font-semibold sm:text-xl ${
              c.tone === "neg" ? "text-red-700" : c.tone === "warn" ? "text-amber-700" : ""
            }`}
          >
            {c.value}
          </div>
          {c.hint && <div className="text-xs text-zinc-500">{c.hint}</div>}
        </div>
      ))}
    </section>
  );
}
