import { redirect } from "next/navigation";
import { requireSignedIn } from "@/lib/auth/pending";
import { safeNext } from "@/lib/safe-next";
import { EnrollForm } from "./enroll-form";

export default async function KeamananTotpPage({ searchParams }: PageProps<"/keamanan/totp">) {
  const sp = await searchParams;
  const next = safeNext(typeof sp.next === "string" ? sp.next : undefined);
  const actor = await requireSignedIn();
  if (actor.totpEnrolled) redirect(actor.mfaVerified ? next : `/masuk/totp?next=${encodeURIComponent(next)}`);
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-4 py-16">
      <h1 className="text-2xl font-semibold">Pasang verifikasi dua langkah</h1>
      <p className="text-sm text-zinc-700">Verifikasi dua langkah wajib untuk semua pengguna. Anda butuh aplikasi authenticator di ponsel.</p>
      <EnrollForm next={next} />
    </main>
  );
}
