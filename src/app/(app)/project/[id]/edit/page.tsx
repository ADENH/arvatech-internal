import { notFound } from "next/navigation";
import { Forbidden, pageActor } from "@/lib/page-auth";
import { DomainError } from "@/services/errors";
import { listClients } from "@/services/clients";
import { getProject } from "@/services/projects";
import { ProjectForm } from "../../project-form";

const dots = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

export default async function EditProjectPage({ params }: PageProps<"/project/[id]/edit">) {
  const actor = await pageActor("editor");
  if (!actor) return <Forbidden />;
  const { id } = await params;
  const detail = await getProject(actor, id).catch((e) => {
    if (e instanceof DomainError && e.code === "not_found") notFound();
    throw e;
  });
  const clients = await listClients(actor);
  const p = detail.project;
  return (
    <main className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Ubah project</h1>
      <ProjectForm
        clients={clients.map((c) => ({ id: c.id, name: c.name }))}
        initial={{
          id: p.id,
          clientId: p.clientId,
          name: p.name,
          jenis: p.jenis,
          status: p.status,
          progress: String(p.progress),
          startDate: p.startDate ?? "",
          targetDate: p.targetDate ?? "",
          contractValue: dots(p.contractValue),
          paymentScheme: p.paymentScheme,
          notionUrl: p.notionUrl ?? "",
          notes: p.notes,
          termins: detail.termins.map((t) => ({ id: t.id, label: t.label, amount: dots(t.amount), dueDate: t.dueDate })),
        }}
      />
    </main>
  );
}
