import { todayJakarta } from "@/domain/dates";
import { Forbidden, pageActor } from "@/lib/page-auth";
import { getDashboard } from "@/services/dashboard";
import { Cards } from "@/components/dashboard/Cards";
import { CashflowChart, ProfitChart } from "@/components/dashboard/Charts";
import { ProjectTable } from "@/components/dashboard/ProjectTable";
import { StatusChips } from "@/components/dashboard/StatusChips";
import { TerminList } from "@/components/dashboard/TerminList";

const panel = "min-w-0 rounded-lg border border-zinc-200 bg-white p-3";

export default async function DashboardPage({ searchParams }: PageProps<"/">) {
  const actor = await pageActor();
  if (!actor) return <Forbidden />;
  const sp = await searchParams;
  const raw = Array.isArray(sp.tahun) ? sp.tahun[0] : sp.tahun;
  const today = todayJakarta();
  const currentYear = Number(today.slice(0, 4));
  const parsed = raw && /^\d{4}$/.test(raw) ? Number(raw) : currentYear;
  // A year without data (or an invalid one) falls back to the current year.
  const first = await getDashboard(actor, parsed, today);
  const d = first.years.includes(parsed) ? first : await getDashboard(actor, currentYear, today);

  return (
    <main className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold">Dasbor</h1>
        <form method="get" className="flex items-end gap-2">
          <label className="flex flex-col gap-1 text-xs font-medium">
            Tahun
            <select name="tahun" defaultValue={d.year} className="rounded border border-zinc-300 px-2 py-1.5 text-sm">
              {d.years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="rounded bg-zinc-900 px-3 py-1.5 text-sm text-white hover:bg-zinc-700">
            Tampilkan
          </button>
        </form>
      </div>

      <Cards kartu={d.kartu} year={d.year} />
      <p className="text-xs text-zinc-500">
        Total nilai project, arus kas, dan profit mengikuti tahun terpilih; piutang, akan ditagih, pipeline, dan kas bersih
        bulan ini dihitung per hari ini.
      </p>

      <section className={panel}>
        <h2 className="mb-2 text-sm font-semibold">Kas masuk vs kas keluar {d.year}</h2>
        <CashflowChart data={d.cashflow} incompleteBefore={d.incompleteBefore} />
      </section>
      <section className={panel}>
        <h2 className="mb-2 text-sm font-semibold">Profit (basis kas)</h2>
        <ProfitChart data={d.cashflow} incompleteBefore={d.incompleteBefore} />
      </section>

      <StatusChips counts={d.statusCount} />

      <section className={panel}>
        <h2 className="mb-2 text-sm font-semibold">Termin perlu perhatian</h2>
        <TerminList items={d.terminPerhatian} />
      </section>
      <section className={panel}>
        <h2 className="mb-2 text-sm font-semibold">Project</h2>
        <ProjectTable projects={d.projects} />
      </section>
    </main>
  );
}
