import Link from "next/link";
import { Forbidden, pageActor } from "@/lib/page-auth";
import { listCash, listLinkableTermins } from "@/services/cash";
import { LinkTable } from "./link-table";

export default async function KaitkanPage() {
  const actor = await pageActor("editor");
  if (!actor) return <Forbidden />;
  const [termins, unlinked] = await Promise.all([
    listLinkableTermins(actor),
    listCash(actor, { unlinkedOnly: true, allMonths: true }),
  ]);
  const rows = unlinked.rows.map((r) => ({
    id: r.id, date: r.date, amount: r.amount, description: r.description, projectId: r.projectId,
  }));

  return (
    <main className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Kaitkan pembayaran</h1>
        <Link href="/kas" className="text-sm text-zinc-600 hover:underline">
          Kembali ke Kas
        </Link>
      </div>
      <p className="text-sm text-zinc-600">Pembayaran masuk yang belum dikaitkan ke termin. Pilih termin lalu simpan.</p>
      {rows.length === 0 ? (
        <p className="text-sm text-zinc-600">Semua pembayaran sudah dikaitkan.</p>
      ) : (
        <LinkTable rows={rows} termins={termins} />
      )}
    </main>
  );
}
