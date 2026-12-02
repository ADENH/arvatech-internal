"use client";

import { useState, useTransition } from "react";
import { callAction } from "@/lib/call-action";
import { formatRupiah } from "@/domain/money";
import { createCashAction } from "./actions";

type Cat = { id: string; kind: "masuk" | "keluar"; name: string };
type Props = {
  today: string;
  categories: Cat[];
  projects: { id: string; name: string }[];
  termins: { id: string; projectId: string; projectName: string; label: string; sisa: number }[];
  initialProjectId?: string;
};

const input = "w-full rounded border border-zinc-300 px-3 py-2 text-sm";

export function CashForm({ today, categories, projects, termins, initialProjectId = "" }: Props) {
  const [kind, setKind] = useState<"masuk" | "keluar">("masuk");
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [projectId, setProjectId] = useState(initialProjectId);
  const [terminId, setTerminId] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();

  const cats = categories.filter((c) => c.kind === kind);
  const tms = projectId ? termins.filter((t) => t.projectId === projectId) : termins;
  const err = (k: string) => fields[k] && <p className="mt-1 text-xs text-red-700">{fields[k]}</p>;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFields({});
    setDone(false);
    startTransition(async () => {
      const res = await callAction(() => createCashAction({ kind, date, amount, categoryId, description, projectId, terminId }));
      if (res.ok) {
        setAmount("");
        setDescription("");
        setTerminId("");
        setDone(true);
      } else {
        setError(res.error);
        setFields(res.fields ?? {});
      }
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded border border-zinc-200 p-4">
      <h2 className="text-lg font-semibold">Catat kas</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Jenis
          <select
            className={input}
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as "masuk" | "keluar");
              setCategoryId("");
              setTerminId("");
            }}
          >
            <option value="masuk">Kas masuk</option>
            <option value="keluar">Kas keluar</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Tanggal
          <input type="date" className={input} value={date} onChange={(e) => setDate(e.target.value)} required />
          {err("date")}
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Jumlah (Rp)
          <input
            className={input}
            inputMode="numeric"
            placeholder="1.500.000"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
          />
          {err("amount")}
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Kategori
          <select className={input} value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required>
            <option value="">Pilih kategori</option>
            {cats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {err("categoryId")}
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Project (opsional)
          <select
            className={input}
            value={projectId}
            onChange={(e) => {
              setProjectId(e.target.value);
              setTerminId("");
            }}
          >
            <option value="">Tanpa project</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {err("projectId")}
        </label>
        {kind === "masuk" && (
          <label className="flex flex-col gap-1 text-sm font-medium">
            Termin (opsional)
            <select className={input} value={terminId} onChange={(e) => setTerminId(e.target.value)}>
              <option value="">Belum dikaitkan</option>
              {tms.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.projectName} — {t.label} (sisa {formatRupiah(t.sisa)})
                </option>
              ))}
            </select>
            {err("terminId")}
          </label>
        )}
        <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-3">
          Keterangan
          <input className={input} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} />
          {err("description")}
        </label>
      </div>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className="rounded bg-zinc-900 px-4 py-2 text-sm text-white hover:bg-zinc-700 disabled:opacity-50">
          {pending ? "Menyimpan..." : "Simpan"}
        </button>
        {done && <span className="text-sm text-green-700">Tersimpan.</span>}
        {error && (
          <span role="alert" className="text-sm text-red-700">
            {error}
          </span>
        )}
      </div>
    </form>
  );
}
