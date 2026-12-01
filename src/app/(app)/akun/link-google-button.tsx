"use client";

import { authClient } from "@/lib/auth/client";

export function LinkGoogleButton() {
  return (
    <button
      type="button"
      onClick={() => authClient.linkSocial({ provider: "google", callbackURL: "/akun" })}
      className="self-start rounded border border-zinc-900 px-4 py-2 hover:bg-zinc-100"
    >
      Hubungkan Google
    </button>
  );
}
