import Link from "next/link";
import { notFound } from "next/navigation";
import { formatRupiah } from "@/domain/money";
import { Forbidden, pageActor } from "@/lib/page-auth";
import { DomainError } from "@/services/errors";
import { getProject } from "@/services/projects";
import { jenisLabel, schemeLabel, statusLabel, TerminBadge } from "../badges";
import { DeleteProjectButton } from "../delete-button";

export default async function ProjectDetailPage({ params }: PageProps<"/project/[id]">) {
  const actor = await pageActor();
  if (!actor) return <Forbidden />;
  const { id } = await params;
  const d = await getProject(actor, id).catch((e) => {
    if (e instanceof DomainError && e.code === "not_found") notFound();
    throw e;
  });
  const p = d.project;
  const canEdit = actor.role !== "viewer";
  const totalPaid = d.termins.reduce((s, t) => s + t.paid, 0);

  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{p.name}</h1>
          <p className="text-sm text-zinc-600">{d.clientName}</p>
        </div>
        {canEdit && (
          <div className="flex items-start gap-2">
            <Link href={`/project/${p.id}/edit`} className="rounded border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50">
              Ubah
            </Link>
            <DeleteProjectButton id={p.id} />
          </div>
        )}
      </div>

      <dl className="grid max-w-2xl grid-cols-[10rem_1fr] gap-y-2 text-sm [&>dd]:min-w-0 [&>dd]:break-words">
        <dt className="text-zinc-600">Jenis</dt>
        <dd>{jenisLabel(p.jenis)}</dd>
        <dt className="text-zinc-600">Status</dt>
        <dd>{statusLabel(p.status)}</dd>
        <dt className="text-zinc-600">Progres</dt>
        <dd>{p.progress}%</dd>
        <dt className="text-zinc-600">Mulai</dt>
        <dd>{p.startDate ?? "-"}</dd>
        <dt className="text-zinc-600">Target</dt>
        <dd>{p.targetDate ?? "-"}</dd>
        <dt className="text-zinc-600">Nilai kontrak</dt>
        <dd>{formatRupiah(p.contractValue)}</dd>
        <dt className="text-zinc-600">Skema pembayaran</dt>
        <dd>{schemeLabel(p.paymentScheme)}</dd>
        <dt className="text-zinc-600">Dibayar</dt>
        <dd>{formatRupiah(totalPaid)}</dd>
        <dt className="text-zinc-600">Notion</dt>
        <dd>
          {p.notionUrl ? (
            <a href={p.notionUrl} target="_blank" rel="noopener noreferrer" className="text-blue-700 hover:underline">
              Buka di Notion
            </a>
          ) : (
            "-"
          )}
        </dd>
        <dt className="text-zinc-600">Catatan</dt>
        <dd className="whitespace-pre-wrap">{p.notes || "-"}</dd>
      </dl>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Termin</h2>
        {d.termins.length === 0 ? (
          <p className="text-sm text-zinc-600">Belum ada termin.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 text-zinc-600">
                <tr>
                  <th className="py-2 pr-3">Label</th>
                  <th className="pr-3 text-right">Jumlah</th>
                  <th className="pr-3">Jatuh tempo</th>
                  <th className="pr-3 text-right">Dibayar</th>
                  <th className="pr-3 text-right">Sisa</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {d.termins.map((t) => (
                  <tr key={t.id} className="border-b border-zinc-100">
                    <td className="py-2 pr-3">{t.label}</td>
                    <td className="pr-3 text-right">{formatRupiah(t.amount)}</td>
                    <td className="pr-3">{t.dueDate}</td>
                    <td className="pr-3 text-right">{formatRupiah(t.paid)}</td>
                    <td className="pr-3 text-right">{formatRupiah(t.sisa)}</td>
                    <td>
                      <TerminBadge status={t.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Riwayat kas masuk</h2>
          {canEdit && (
            <Link href={`/kas?projectId=${p.id}`} className="text-sm text-blue-700 hover:underline">
              Catat pembayaran
            </Link>
          )}
        </div>
        {d.cashIns.length === 0 ? (
          <p className="text-sm text-zinc-600">Belum ada pembayaran.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-zinc-100 text-sm">
            {d.cashIns.map((c) => (
              <li key={c.id} className="flex gap-4 py-2">
                <span className="w-28 shrink-0 text-zinc-600">{c.date}</span>
                <span className="w-36 shrink-0 text-right">{formatRupiah(c.amount)}</span>
                <span className="min-w-0 break-words">{c.description || "-"}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
