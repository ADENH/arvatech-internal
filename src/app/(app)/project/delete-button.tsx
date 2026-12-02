"use client";

import { useState, useTransition } from "react";
import { callAction } from "@/lib/call-action";
import { deleteProjectAction } from "./actions";

export function DeleteProjectButton({ id }: { id: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <span className="inline-flex flex-col gap-1">
      <button
        type="button"
        disabled={pending}
        className="rounded border border-red-300 px-3 py-1.5 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50"
        onClick={() => {
          if (!window.confirm("Hapus project ini beserta termin-nya? Tindakan ini tidak bisa dibatalkan.")) return;
          setError(null);
          startTransition(async () => {
            const res = await callAction(() => deleteProjectAction(id));
            if (res && !res.ok) setError(res.error);
          });
        }}
      >
        Hapus
      </button>
      {error && (
        <span role="alert" className="text-xs text-red-700">
          {error}
        </span>
      )}
    </span>
  );
}
