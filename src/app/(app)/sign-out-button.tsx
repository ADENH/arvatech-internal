"use client";

import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth/client";

export function SignOutButton() {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={() => authClient.signOut({ fetchOptions: { onSuccess: () => router.replace("/masuk") } })}
      className="rounded border border-zinc-300 px-3 py-1 text-sm hover:bg-zinc-100"
    >
      Keluar
    </button>
  );
}
