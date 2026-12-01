import { Forbidden, pageActor } from "@/lib/page-auth";
import { getSettings } from "@/services/settings";
import { SettingsForm } from "./settings-form";

export default async function KeuanganPage() {
  const actor = await pageActor("admin");
  if (!actor) return <Forbidden />;
  const s = await getSettings(actor);
  return (
    <main className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Keuangan</h1>
      <SettingsForm initial={s} />
    </main>
  );
}
