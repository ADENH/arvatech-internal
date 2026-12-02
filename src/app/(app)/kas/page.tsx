import Link from "next/link";
import { monthKey, todayJakarta } from "@/domain/dates";
import { formatRupiah } from "@/domain/money";
import { Forbidden, pageActor } from "@/lib/page-auth";
import { listCategories } from "@/services/categories";
import { listCash, listLinkableTermins } from "@/services/cash";
import { listProjects } from "@/services/projects";
import { CashForm } from "./cash-form";
import { DeleteCashButton } from "./delete-cash-button";

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function KasPage({ searchParams }: PageProps<"/kas">) {
  const actor = await pageActor();
  if (!actor) return <Forbidden />;
  const sp = await searchParams;
  const today = todayJakarta();
  const rawMonth = one(sp.month);
  const month = rawMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(rawMonth) ? rawMonth : monthKey(today);
  const rawKind = one(sp.kind);
  const kind = rawKind === "masuk" || rawKind === "keluar" ? rawKind : undefined;

  const [categories, projects, termins] = await Promise.all([
    listCategories(actor),
    listProjects(actor),
    listLinkableTermins(actor),
  ]);
  const projectParam = one(sp.projectId);
  const projectId = projects.find((p) => p.id === projectParam)?.id;
  const categoryParam = one(sp.categoryId);
  const categoryId = categories.find((c) => c.id === categoryParam)?.id;
  const { rows, totals } = await listCash(actor, { month, kind, projectId, categoryId });
  const canEdit = actor.role !== "viewer";
  const sel = "rounded border border-zinc-300 px-2 py-1.5 text-sm";

  return (
    <main className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Kas</h1>
        {canEdit && (
          <Link href="/kas/kaitkan" className="rounded border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50">
            Kaitkan pembayaran
          </Link>
        )}
      </div>

      {canEdit && (
        <CashForm
          today={today}
          categories={categories.filter((c) => c.active)}
          projects={projects.filter((p) => p.status !== "batal").map((p) => ({ id: p.id, name: p.name }))}
          termins={termins}
          initialProjectId={projectId && projects.find((p) => p.id === projectId)?.status !== "batal" ? projectId : ""}
        />
      )}

      <form method="get" className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs font-medium">
          Bulan
          <input type="month" name="month" defaultValue={month} className={sel} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          Jenis
          <select name="kind" defaultValue={kind ?? ""} className={sel}>
            <option value="">Semua</option>
            <option value="masuk">Kas masuk</option>
            <option value="keluar">Kas keluar</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          Kategori
          <select name="categoryId" defaultValue={categoryId ?? ""} className={sel}>
            <option value="">Semua</option>
            {(["masuk", "keluar"] as const).map((k) => (
              <optgroup key={k} label={k === "masuk" ? "Kas masuk" : "Kas keluar"}>
                {categories
                  .filter((c) => c.kind === k)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.active ? c.name : `${c.name} (nonaktif)`}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          Project
          <select name="projectId" defaultValue={projectId ?? ""} className={sel}>
            <option value="">Semua</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="rounded border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50">
          Terapkan
        </button>
        <Link href="/kas" className="py-1.5 text-sm text-zinc-600 hover:underline">
          Reset
        </Link>
      </form>

      <dl className="flex gap-8 text-sm">
        <div>
          <dt className="text-zinc-600">Total masuk</dt>
          <dd className="font-semibold">{formatRupiah(totals.masuk)}</dd>
        </div>
        <div>
          <dt className="text-zinc-600">Total keluar</dt>
          <dd className="font-semibold">{formatRupiah(totals.keluar)}</dd>
        </div>
      </dl>

      {rows.length === 0 ? (
        <p className="text-sm text-zinc-600">Belum ada catatan kas pada filter ini.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 text-zinc-600">
              <tr>
                <th className="py-2 pr-3">Tanggal</th>
                <th className="pr-3">Jenis</th>
                <th className="pr-3">Kategori</th>
                <th className="pr-3">Project</th>
                <th className="pr-3">Termin</th>
                <th className="pr-3">Keterangan</th>
                <th className="pr-3 text-right">Jumlah</th>
                {canEdit && <th />}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.kind}-${r.id}`} className="border-b border-zinc-100">
                  <td className="py-2 pr-3">{r.date}</td>
                  <td className="pr-3">{r.kind === "masuk" ? "Masuk" : "Keluar"}</td>
                  <td className="pr-3">{r.categoryName}</td>
                  <td className="pr-3">{r.projectName ?? "-"}</td>
                  <td className="pr-3">{r.terminLabel ?? "-"}</td>
                  <td className="pr-3">{r.description || "-"}</td>
                  <td className={`pr-3 text-right ${r.kind === "masuk" ? "text-green-700" : "text-red-700"}`}>
                    {formatRupiah(r.amount)}
                  </td>
                  {canEdit && (
                    <td>
                      <DeleteCashButton kind={r.kind} id={r.id} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
