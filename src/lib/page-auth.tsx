import { redirect } from "next/navigation";
import { AuthError, requireActor, type Actor } from "@/lib/auth/actor";
import type { Role } from "@/db/schema";

/**
 * Per-page authorization (the layout gate is not relied on). Unauthenticated/MFA-pending → login;
 * below `min` → null, so the page renders its own 403 message.
 */
export async function pageActor(min: Role = "viewer"): Promise<Actor | null> {
  try {
    return await requireActor({ min });
  } catch (err) {
    if (!(err instanceof AuthError)) throw err;
    if (err.code === "forbidden") return null;
    redirect("/masuk");
  }
}

export function Forbidden() {
  return (
    <main className="flex max-w-md flex-col gap-3">
      <h1 className="text-2xl font-semibold">403</h1>
      <p>Anda tidak punya izin untuk membuka halaman ini.</p>
    </main>
  );
}
