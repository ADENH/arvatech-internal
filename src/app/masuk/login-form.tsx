"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth/client";

export function LoginForm({ next }: { next: string }) {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const errorCallbackURL = "/masuk?error=1";

  async function google() {
    await authClient.signIn.social({ provider: "google", callbackURL: next, errorCallbackURL });
  }

  async function sendLink(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await authClient.signIn.magicLink({ email, callbackURL: next, errorCallbackURL });
    } catch {
      // Same answer whatever happened: no account enumeration.
    }
    setBusy(false);
    setSent(true);
  }

  return (
    <div className="flex flex-col gap-6">
      <button type="button" onClick={google} className="rounded bg-zinc-900 px-4 py-2 text-white hover:bg-zinc-700">
        Masuk dengan Google
      </button>
      <form onSubmit={sendLink} className="flex flex-col gap-3">
        <label htmlFor="email" className="text-sm font-medium">
          Email
        </label>
        <input
          id="email"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="rounded border border-zinc-300 px-3 py-2"
        />
        <button type="submit" disabled={busy} className="rounded border border-zinc-900 px-4 py-2 hover:bg-zinc-100 disabled:opacity-50">
          Kirim link masuk
        </button>
        {sent && (
          <p role="status" className="text-sm text-zinc-700">
            Jika email terdaftar, link sudah dikirim.
          </p>
        )}
      </form>
    </div>
  );
}
