"use client";

import { useActionState } from "react";
import { callAction } from "@/lib/call-action";
import { verifyTotpAction, type VerifyState } from "./actions";

export function TotpForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<VerifyState, FormData>(async (prev, formData) => {
    const res = await callAction(() => verifyTotpAction(prev, formData));
    return "ok" in res ? { error: res.error } : res;
  }, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="next" value={next} />
      <label htmlFor="code" className="text-sm font-medium">
        Kode
      </label>
      <input
        id="code"
        name="code"
        required
        autoFocus
        autoComplete="one-time-code"
        className="rounded border border-zinc-300 px-3 py-2 font-mono tracking-widest"
      />
      {state.error && (
        <p role="alert" className="text-sm text-red-700">
          {state.error}
        </p>
      )}
      <button type="submit" disabled={pending} className="rounded bg-zinc-900 px-4 py-2 text-white hover:bg-zinc-700 disabled:opacity-50">
        Verifikasi
      </button>
    </form>
  );
}
