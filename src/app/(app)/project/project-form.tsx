"use client";

import { useState, useTransition } from "react";
import { callAction } from "@/lib/call-action";
import { toInputs, type ProjectPayload } from "@/lib/validation/project-form";
import { JENIS_OPTIONS, SCHEME_OPTIONS, STATUS_OPTIONS, schemeWarning } from "@/lib/validation/project";
import { saveProjectAction } from "./actions";

type Props = {
  clients: { id: string; name: string }[];
  initial: ProjectPayload;
};

const input = "w-full rounded border border-zinc-300 px-3 py-2 text-sm";

export function ProjectForm({ clients, initial }: Props) {
  const [v, setV] = useState<ProjectPayload>(initial);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [pending, startTransition] = useTransition();

  const set = <K extends keyof ProjectPayload>(k: K, val: ProjectPayload[K]) => setV((p) => ({ ...p, [k]: val }));
  const setTermin = (i: number, k: "label" | "amount" | "dueDate", val: string) =>
    setV((p) => ({ ...p, termins: p.termins.map((t, j) => (j === i ? { ...t, [k]: val } : t)) }));

  const parsed = toInputs(v);
  const warning = Number.isNaN(parsed.input.contractValue) ? null : schemeWarning(parsed.input, parsed.termins);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFields({});
    startTransition(async () => {
      const res = await callAction(() => saveProjectAction(v));
      // On success the action redirects, so a returned value is always a failure.
      if (res && !res.ok) {
        setError(res.error);
        setFields(res.fields ?? {});
      }
    });
  }

  const err = (k: string) => fields[k] && <p className="mt-1 text-xs text-red-700">{fields[k]}</p>;

  return (
    <form onSubmit={submit} className="flex max-w-3xl flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-2">
          Nama
          <input className={input} value={v.name} onChange={(e) => set("name", e.target.value)} maxLength={200} required />
          {err("name")}
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Klien
          <select className={input} value={v.clientId} onChange={(e) => set("clientId", e.target.value)} required>
            <option value="">Pilih klien</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {err("clientId")}
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Jenis
          <select className={input} value={v.jenis} onChange={(e) => set("jenis", e.target.value as ProjectPayload["jenis"])}>
            {JENIS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          {err("jenis")}
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Status
          <select className={input} value={v.status} onChange={(e) => set("status", e.target.value as ProjectPayload["status"])}>
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          {err("status")}
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Progres (0-100)
          <input className={input} inputMode="numeric" value={v.progress} onChange={(e) => set("progress", e.target.value)} />
          {err("progress")}
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Tanggal mulai
          <input className={input} type="date" value={v.startDate} onChange={(e) => set("startDate", e.target.value)} />
          {err("startDate")}
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Target selesai
          <input className={input} type="date" value={v.targetDate} onChange={(e) => set("targetDate", e.target.value)} />
          {err("targetDate")}
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Nilai kontrak (Rp)
          <input className={input} inputMode="numeric" value={v.contractValue} onChange={(e) => set("contractValue", e.target.value)} placeholder="1.500.000" />
          {err("contractValue")}
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Skema pembayaran
          <select
            className={input}
            value={v.paymentScheme}
            onChange={(e) => set("paymentScheme", e.target.value as ProjectPayload["paymentScheme"])}
          >
            {SCHEME_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          {err("paymentScheme")}
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-2">
          Tautan Notion
          <input className={input} value={v.notionUrl} onChange={(e) => set("notionUrl", e.target.value)} placeholder="https://www.notion.so/..." />
          {err("notionUrl")}
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-2">
          Catatan
          <textarea className={input} rows={3} value={v.notes} onChange={(e) => set("notes", e.target.value)} />
          {err("notes")}
        </label>
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="text-sm font-semibold">Termin</legend>
        {v.termins.length === 0 && <p className="text-sm text-zinc-600">Belum ada termin.</p>}
        {v.termins.map((t, i) => (
          <div key={i} className="grid grid-cols-2 items-start gap-2 sm:grid-cols-[1fr_9rem_9rem_auto]">
            <div className="col-span-2 min-w-0 sm:col-span-1">
              <input
                aria-label={`Label termin ${i + 1}`}
                className={input}
                value={t.label}
                onChange={(e) => setTermin(i, "label", e.target.value)}
                placeholder="Label"
              />
              {err(`termins.${i}.label`)}
            </div>
            <div className="min-w-0">
              <input
                aria-label={`Jumlah termin ${i + 1}`}
                className={input}
                inputMode="numeric"
                value={t.amount}
                onChange={(e) => setTermin(i, "amount", e.target.value)}
                placeholder="Jumlah"
              />
              {err(`termins.${i}.amount`)}
            </div>
            <div className="min-w-0">
              <input
                aria-label={`Jatuh tempo termin ${i + 1}`}
                className={input}
                type="date"
                value={t.dueDate}
                onChange={(e) => setTermin(i, "dueDate", e.target.value)}
              />
              {err(`termins.${i}.dueDate`)}
            </div>
            <button
              type="button"
              className="justify-self-start rounded border border-zinc-300 px-3 py-2 text-sm hover:bg-zinc-50"
              onClick={() => setV((p) => ({ ...p, termins: p.termins.filter((_, j) => j !== i) }))}
            >
              Hapus
            </button>
          </div>
        ))}
        {err("termins._")}
        <button
          type="button"
          className="self-start rounded border border-zinc-300 px-3 py-2 text-sm hover:bg-zinc-50"
          onClick={() => setV((p) => ({ ...p, termins: [...p.termins, { label: `Termin ${p.termins.length + 1}`, amount: "", dueDate: "" }] }))}
        >
          Tambah termin
        </button>
      </fieldset>

      {warning && (
        <p role="status" className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {warning} Tetap bisa disimpan.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className="self-start rounded bg-zinc-900 px-4 py-2 text-white hover:bg-zinc-700 disabled:opacity-50">
        {pending ? "Menyimpan..." : "Simpan"}
      </button>
    </form>
  );
}
