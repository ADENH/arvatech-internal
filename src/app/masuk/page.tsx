import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getActor } from "@/lib/auth/actor";
import { safeNext } from "@/lib/safe-next";
import { LoginForm } from "./login-form";

export default async function MasukPage({ searchParams }: PageProps<"/masuk">) {
  const sp = await searchParams;
  const next = safeNext(typeof sp.next === "string" ? sp.next : undefined);
  // Already signed in: (app)/layout sends them on to TOTP when still needed.
  if (await getActor(await headers())) redirect(next);
  const failed = typeof sp.error === "string";
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-4 py-16">
      <h1 className="text-2xl font-semibold">Arvatech Internal</h1>
      {failed && (
        <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-800">
          Gagal masuk. Pastikan Anda memakai akun yang terdaftar, atau minta link baru.
        </p>
      )}
      <LoginForm next={next} />
    </main>
  );
}
