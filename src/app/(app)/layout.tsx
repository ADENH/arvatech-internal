import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AuthError, getActor, requireActor, type Actor } from "@/lib/auth/actor";
import { safeNext } from "@/lib/safe-next";
import { SignOutButton } from "./sign-out-button";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  let actor: Actor | null = null;
  let failure: AuthError | null = null;
  try {
    actor = await requireActor();
  } catch (err) {
    if (!(err instanceof AuthError)) throw err;
    failure = err;
  }

  if (failure?.code === "unauthenticated") redirect("/masuk");
  if (failure?.code === "mfa_required") {
    // mfa_required carries no actor, so ask whether TOTP is already set up to choose the right page.
    const h = await headers();
    const pending = await getActor(h);
    const next = encodeURIComponent(safeNext(h.get("x-pathname") ?? "/"));
    redirect(pending && !pending.totpEnrolled ? `/keamanan/totp?next=${next}` : `/masuk/totp?next=${next}`);
  }
  if (failure || !actor) {
    return (
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-3 px-4 py-16">
        <h1 className="text-2xl font-semibold">403</h1>
        <p>Anda tidak punya izin untuk membuka halaman ini.</p>
      </main>
    );
  }

  return (
    <>
      <header className="flex items-center gap-6 border-b border-zinc-200 bg-white px-4 py-3">
        <Link href="/" className="font-semibold">
          Arvatech Internal
        </Link>
        <nav className="flex flex-1 gap-4 text-sm">
          <Link href="/" className="hover:underline">
            Dasbor
          </Link>
          <Link href="/project" className="hover:underline">
            Project
          </Link>
          <Link href="/kas" className="hover:underline">
            Kas
          </Link>
          <Link href="/klien" className="hover:underline">
            Klien
          </Link>
          <Link href="/akun" className="hover:underline">
            Akun
          </Link>
          {actor.role === "admin" && (
            <Link href="/pengaturan" className="hover:underline">
              Pengaturan
            </Link>
          )}
        </nav>
        <span className="text-sm text-zinc-600">
          {actor.name} ({actor.role})
        </span>
        <SignOutButton />
      </header>
      <div className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">{children}</div>
    </>
  );
}
