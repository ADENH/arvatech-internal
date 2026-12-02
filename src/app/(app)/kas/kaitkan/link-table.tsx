"use client";

import { useState, useTransition } from "react";
import { callAction } from "@/lib/call-action";
import { formatRupiah } from "@/domain/money";
import { linkPaymentsAction } from "../actions";

type Row = { id: string; date: string; amount: number; description: string; projectId: string | null };
type Termin = { id: string; projectId: string; projectName: string; label: string; sisa: number };

export function LinkTable({ rows, termins }: { rows: Row[]; termins: Termin[] }) {
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function save() {
    const links = Object.entries(choice)
      .filter(([, t]) => t !== "")
      .map(([cashInId, terminId]) => ({ cashInId, terminId }));
    setError(null);
    setMsg(null);
    if (!links.length) {
      setMsg("Belum ada termin yang dipilih.");
      return;
    }
    startTransition(async () => {
      const res = await callAction(() => linkPaymentsAction(links));
      if (res.ok) {
        setChoice({});
        setMsg(`${res.updated ?? 0} pembayaran dikaitkan.`);
      } else {
        setError(res.error);
      }
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-zinc-200 text-zinc-600">
            <tr>
              <th className="py-2 pr-3">Tanggal</th>
              <th className="pr-3 text-right">Jumlah</th>
              <th className="pr-3">Keterangan</th>
              <th>Termin</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              // A row already tagged with a project can only go to that project's termins.
              const options = r.projectId ? termins.filter((t) => t.projectId === r.projectId) : termins;
              return (
                <tr key={r.id} className="border-b border-zinc-100">
                  <td className="py-2 pr-3">{r.date}</td>
                  <td className="pr-3 text-right">{formatRupiah(r.amount)}</td>
                  <td className="pr-3">{r.description || "-"}</td>
                  <td>
                    <select
                      aria-label={`Termin untuk pembayaran ${r.date}`}
                      className="w-full rounded border border-zinc-300 px-2 py-1.5 text-sm"
                      value={choice[r.id] ?? ""}
                      onChange={(e) => setChoice((c) => ({ ...c, [r.id]: e.target.value }))}
                    >
                      <option value="">Belum dikaitkan</option>
                      {options.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.projectName} — {t.label} (sisa {formatRupiah(t.sisa)})
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex items-center gap-3">
        <button type="button" disabled={pending} onClick={save} className="rounded bg-zinc-900 px-4 py-2 text-sm text-white hover:bg-zinc-700 disabled:opacity-50">
          {pending ? "Menyimpan..." : "Simpan"}
        </button>
        {msg && <span className="text-sm text-green-700">{msg}</span>}
        {error && (
          <span role="alert" className="text-sm text-red-700">
            {error}
          </span>
        )}
      </div>
    </div>
  );
}
