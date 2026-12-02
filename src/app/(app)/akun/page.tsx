import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { account } from "@/db/schema";
import { Forbidden, pageActor } from "@/lib/page-auth";
import { LinkGoogleButton } from "./link-google-button";

export default async function AkunPage() {
  const actor = await pageActor();
  if (!actor) return <Forbidden />;
  const [google] = await db
    .select({ email: account.email })
    .from(account)
    .where(and(eq(account.userId, actor.id), eq(account.providerId, "google")));
  return (
    <main className="flex max-w-md flex-col gap-6">
      <h1 className="text-2xl font-semibold">Akun</h1>
      <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm [&>dd]:min-w-0 [&>dd]:break-words">
        <dt className="text-zinc-600">Nama</dt>
        <dd>{actor.name}</dd>
        <dt className="text-zinc-600">Email</dt>
        <dd>{actor.email}</dd>
        <dt className="text-zinc-600">Peran</dt>
        <dd>{actor.role}</dd>
        <dt className="text-zinc-600">Verifikasi 2 langkah</dt>
        <dd>{actor.totpEnrolled ? "Aktif" : "Belum aktif"}</dd>
        <dt className="text-zinc-600">Google</dt>
        <dd>{google ? `Terhubung${google.email ? ` (${google.email})` : ""}` : "Belum terhubung"}</dd>
      </dl>
      {!google && <LinkGoogleButton />}
    </main>
  );
}
