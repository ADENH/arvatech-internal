import Link from "next/link";
import { formatRupiah } from "@/domain/money";
import { Forbidden, pageActor } from "@/lib/page-auth";
import { JENIS_OPTIONS, STATUS_OPTIONS } from "@/lib/validation/project";
import { listClients } from "@/services/clients";
import { listProjects } from "@/services/projects";
import { jenisLabel, statusLabel } from "./badges";

const pick = <T extends string>(v: string | string[] | undefined, allowed: readonly T[]): T | undefined => {
  const s = Array.isArray(v) ? v[0] : v;
  return allowed.find((a) => a === s);
};

export default async function ProjectListPage({ searchParams }: PageProps<"/project">) {
  const actor = await pageActor();
  if (!actor) return <Forbidden />;
  const sp = await searchParams;
  const clients = await listClients(actor);
  const status = pick(sp.status, STATUS_OPTIONS.map((o) => o.value));
  const jenis = pick(sp.jenis, JENIS_OPTIONS.map((o) => o.value));
  const clientId = pick(sp.klien, clients.map((c) => c.id));
  const rows = await listProjects(actor, { status, jenis, clientId });
  const canEdit = actor.role !== "viewer";
  const sel = "rounded border border-zinc-300 px-2 py-1.5 text-sm";

  return (
    <main className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Project</h1>
        {canEdit && (
          <Link href="/project/baru" className="rounded bg-zinc-900 px-4 py-2 text-sm text-white hover:bg-zinc-700">
            Project baru
          </Link>
        )}
      </div>
      <form method="get" className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs font-medium">
          Status
          <select name="status" defaultValue={status ?? ""} className={sel}>
            <option value="">Semua</option>
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          Jenis
          <select name="jenis" defaultValue={jenis ?? ""} className={sel}>
            <option value="">Semua</option>
            {JENIS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          Klien
          <select name="klien" defaultValue={clientId ?? ""} className={sel}>
            <option value="">Semua</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="rounded border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50">
          Terapkan
        </button>
        <Link href="/project" className="py-1.5 text-sm text-zinc-600 hover:underline">
          Reset
        </Link>
      </form>

      {rows.length === 0 ? (
        <p className="text-sm text-zinc-600">Belum ada project.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 text-zinc-600">
              <tr>
                <th className="py-2 pr-3">Nama</th>
                <th className="pr-3">Klien</th>
                <th className="pr-3">Jenis</th>
                <th className="pr-3">Status</th>
                <th className="pr-3 text-right">Progres</th>
                <th className="pr-3 text-right">Nilai kontrak</th>
                <th className="pr-3 text-right">Dibayar</th>
                <th className="pr-3 text-right">Sisa</th>
                <th className="text-right">Termin</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-zinc-100">
                  <td className="py-2 pr-3">
                    <Link href={`/project/${r.id}`} className="font-medium hover:underline">
                      {r.name}
                    </Link>
                  </td>
                  <td className="pr-3">{r.clientName}</td>
                  <td className="pr-3">{jenisLabel(r.jenis)}</td>
                  <td className="pr-3">{statusLabel(r.status)}</td>
                  <td className="pr-3 text-right">{r.progress}%</td>
                  <td className="pr-3 text-right">{formatRupiah(r.contractValue)}</td>
                  <td className="pr-3 text-right">{formatRupiah(r.paid)}</td>
                  <td className="pr-3 text-right">{formatRupiah(r.sisa)}</td>
                  <td className="text-right">{r.termCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
