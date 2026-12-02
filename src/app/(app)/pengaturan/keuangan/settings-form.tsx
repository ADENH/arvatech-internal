"use client";

import { useState, useTransition } from "react";
import { callAction } from "@/lib/call-action";
import { parseSaldoAwalInput, SALDO_FORMAT_ERROR } from "@/lib/validation/settings";
import { updateSettingsAction } from "../actions";

type Initial = { dataLengkapSejak: string; saldoAwal: number | null; importLocked: boolean };
const input = "rounded border border-zinc-300 px-3 py-2 text-sm";

export function SettingsForm({ initial }: { initial: Initial }) {
  const [since, setSince] = useState(initial.dataLengkapSejak);
  const [saldo, setSaldo] = useState(initial.saldoAwal === null ? "" : String(initial.saldoAwal));
  const [locked, setLocked] = useState(initial.importLocked);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();

  return (
    <form
      className="flex max-w-xl flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        setFields({});
        setSaved(false);
        if (parseSaldoAwalInput(saldo) === "invalid") {
          setFields({ saldoAwal: SALDO_FORMAT_ERROR });
          return;
        }
        start(async () => {
          const res = await callAction(() =>
            updateSettingsAction({
              dataLengkapSejak: since,
              saldoAwal: saldo,
              importLocked: locked,
            }),
          );
          if (res.ok) setSaved(true);
          else {
            setError(res.error);
            setFields(res.fields ?? {});
          }
        });
      }}
    >
      <label className="flex flex-col gap-1 text-sm font-medium">
        Data lengkap sejak
        <input type="date" className={input} value={since} onChange={(e) => setSince(e.target.value)} required />
        <span className="text-xs font-normal text-zinc-600">Dasbor hanya menghitung data mulai tanggal ini.</span>
        {fields.dataLengkapSejak && <span className="text-xs text-red-700">{fields.dataLengkapSejak}</span>}
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Saldo awal (Rp)
        <input inputMode="numeric" className={input} value={saldo} onChange={(e) => setSaldo(e.target.value)} placeholder="Kosongkan jika belum diketahui" />
        {fields.saldoAwal && <span className="text-xs text-red-700">{fields.saldoAwal}</span>}
      </label>
      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          checked={locked}
          disabled={initial.importLocked}
          onChange={(e) => {
            if (e.target.checked && !window.confirm("Kunci import? Setelah dikunci, import tidak bisa dibuka kembali.")) return;
            setLocked(e.target.checked);
          }}
        />
        Mulai dipakai (kunci import)
      </label>
      {initial.importLocked && <p className="text-xs text-zinc-600">Import sudah dikunci dan tidak bisa dibuka kembali.</p>}
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
      {saved && <p role="status" className="text-xs text-green-700">Tersimpan.</p>}
      <button type="submit" disabled={pending} className="self-start rounded bg-zinc-900 px-4 py-2 text-sm text-white hover:bg-zinc-700 disabled:opacity-50">
        Simpan
      </button>
    </form>
  );
}
