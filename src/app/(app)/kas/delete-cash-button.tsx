"use client";

import { useState, useTransition } from "react";
import { callAction } from "@/lib/call-action";
import { deleteCashAction } from "./actions";

export function DeleteCashButton({ kind, id }: { kind: "masuk" | "keluar"; id: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <span className="inline-flex flex-col gap-1">
      <button
        type="button"
        disabled={pending}
        className="text-xs text-red-700 hover:underline disabled:opacity-50"
        onClick={() => {
          if (!window.confirm("Hapus catatan kas ini? Tindakan ini tidak bisa dibatalkan.")) return;
          setError(null);
          startTransition(async () => {
            const res = await callAction(() => deleteCashAction(kind, id));
            if (!res.ok) setError(res.error);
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
