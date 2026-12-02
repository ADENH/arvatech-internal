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
      {/* Phones: brand, name and Keluar on the first row; the nav gets its own full-width row and scrolls
          sideways instead of widening the page. From sm up everything sits on one row. */}
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-zinc-200 bg-white px-4 py-3 sm:gap-x-6">
        <Link href="/" className="shrink-0 font-semibold">
          Arvatech Internal
        </Link>
        <nav className="order-last -mx-4 flex w-[calc(100%+2rem)] gap-4 overflow-x-auto whitespace-nowrap px-4 text-sm sm:order-none sm:mx-0 sm:w-auto sm:flex-1 sm:px-0">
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
        <span
          title={`${actor.name} (${actor.role})`}
          className="ml-auto min-w-0 max-w-[8rem] truncate text-sm text-zinc-600 sm:ml-0 sm:max-w-xs"
        >
          {actor.name} ({actor.role})
        </span>
        <SignOutButton />
      </header>
      <div className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">{children}</div>
    </>
  );
}
