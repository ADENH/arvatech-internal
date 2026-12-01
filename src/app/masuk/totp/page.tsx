import { redirect } from "next/navigation";
import { requireSignedIn } from "@/lib/auth/pending";
import { safeNext } from "@/lib/safe-next";
import { TotpForm } from "./totp-form";

export default async function MasukTotpPage({ searchParams }: PageProps<"/masuk/totp">) {
  const sp = await searchParams;
  const next = safeNext(typeof sp.next === "string" ? sp.next : undefined);
  const actor = await requireSignedIn();
  if (actor.mfaVerified) redirect(next);
  if (!actor.totpEnrolled) redirect(`/keamanan/totp?next=${encodeURIComponent(next)}`);
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-4 py-16">
      <h1 className="text-2xl font-semibold">Verifikasi dua langkah</h1>
      <p className="text-sm text-zinc-700">Masukkan kode 6 digit dari aplikasi authenticator, atau satu kode cadangan.</p>
      <TotpForm next={next} />
    </main>
  );
}
