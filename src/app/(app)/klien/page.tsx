import { Forbidden, pageActor } from "@/lib/page-auth";
import { listClients } from "@/services/clients";
import { ClientRow, NewClientForm } from "./client-manager";

export default async function KlienPage() {
  const actor = await pageActor();
  if (!actor) return <Forbidden />;
  const rows = await listClients(actor);
  const canEdit = actor.role !== "viewer";
  return (
    <main className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Klien</h1>
      {canEdit && <NewClientForm />}
      <ul className="flex max-w-3xl flex-col divide-y divide-zinc-100">
        {rows.map((r) => (
          <ClientRow key={r.id} row={r} canEdit={canEdit} />
        ))}
      </ul>
    </main>
  );
}
