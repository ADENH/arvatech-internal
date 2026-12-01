import { Forbidden, pageActor } from "@/lib/page-auth";
import { listCategories } from "@/services/categories";
import { getSettings } from "@/services/settings";
import { ImportForm } from "./import-form";

export default async function ImporPage() {
  const actor = await pageActor("admin");
  if (!actor) return <Forbidden />;
  const [settings, cats] = await Promise.all([getSettings(actor), listCategories(actor)]);
  const categories = cats.filter((c) => c.active).map((c) => ({ id: c.id, kind: c.kind, name: c.name }));
  return (
    <main className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Impor awal</h1>
      <p className="max-w-2xl text-sm text-zinc-600">
        Unggah ekspor CSV dari Google Sheets (kas) atau Notion (project), pilih kolomnya, lihat pratinjau, lalu impor.
        Impor baru menggantikan impor sebelumnya dengan jenis yang sama.
      </p>
      <ImportForm locked={settings.importLocked} categories={categories} />
    </main>
  );
}
