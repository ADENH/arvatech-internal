import { Forbidden, pageActor } from "@/lib/page-auth";
import { listClients } from "@/services/clients";
import { ProjectForm } from "../project-form";

export default async function NewProjectPage() {
  const actor = await pageActor("editor");
  if (!actor) return <Forbidden />;
  const clients = await listClients(actor);
  return (
    <main className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Project baru</h1>
      <ProjectForm
        clients={clients.map((c) => ({ id: c.id, name: c.name }))}
        initial={{
          clientId: "",
          name: "",
          jenis: "proyek",
          status: "prospek",
          progress: "0",
          startDate: "",
          targetDate: "",
          contractValue: "0",
          paymentScheme: "termin",
          notionUrl: "",
          notes: "",
          termins: [],
        }}
      />
    </main>
  );
}
