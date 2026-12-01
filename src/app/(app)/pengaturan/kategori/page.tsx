import { Forbidden, pageActor } from "@/lib/page-auth";
import { listCategories } from "@/services/categories";
import { CategoryRow, NewCategoryForm } from "./category-manager";

export default async function KategoriPage() {
  const actor = await pageActor("admin");
  if (!actor) return <Forbidden />;
  const rows = await listCategories(actor);
  return (
    <main className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Kategori</h1>
      <NewCategoryForm />
      <div className="grid max-w-4xl gap-6 sm:grid-cols-2">
        {(["masuk", "keluar"] as const).map((kind) => (
          <section key={kind}>
            <h2 className="mb-1 text-lg font-semibold">{kind === "masuk" ? "Kas masuk" : "Kas keluar"}</h2>
            <ul className="flex flex-col divide-y divide-zinc-100">
              {rows.filter((r) => r.kind === kind).map((r) => (
                <CategoryRow key={r.id} row={r} />
              ))}
            </ul>
          </section>
        ))}
      </div>
      <p className="max-w-xl text-sm text-zinc-600">
        Kategori tidak bisa dihapus. Nonaktifkan kategori agar tidak muncul di formulir baru; data lama tetap utuh.
      </p>
    </main>
  );
}
