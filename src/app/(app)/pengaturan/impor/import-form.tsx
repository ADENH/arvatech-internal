"use client";

import { useMemo, useState, useTransition } from "react";
import { callAction } from "@/lib/call-action";
import { useRouter } from "next/navigation";
import type { CategoryKind, ProjectStatus } from "@/db/schema/enums";
import { formatRupiah } from "@/domain/money";
import { MAX_CSV_BYTES, parseCsv, type KasMapping, type KasValue, type ProjectMapping, type ProjectValue } from "@/lib/import-preview";
import { STATUS_OPTIONS } from "@/lib/validation/project";
import type { PreviewSummary } from "@/services/import";
import { updateSettingsAction } from "../actions";
import { commitImportAction, previewImportAction } from "./actions";

type Cat = { id: string; kind: CategoryKind; name: string };
const field = "rounded border border-zinc-300 px-3 py-2 text-sm";
const btn = "rounded bg-zinc-900 px-4 py-2 text-sm text-white hover:bg-zinc-700 disabled:opacity-50";
const NONE = "";

function ColumnSelect({
  label, value, onChange, headers, optional = false,
}: { label: string; value: string; onChange: (v: string) => void; headers: string[]; optional?: boolean }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {label}
      <select className={field} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value={NONE}>{optional ? "(tidak dipakai)" : "Pilih kolom"}</option>
        {headers.map((h) => (
          <option key={h} value={h}>{h}</option>
        ))}
      </select>
    </label>
  );
}

export function ImportForm({ locked, categories }: { locked: boolean; categories: Cat[] }) {
  const router = useRouter();
  const [csv, setCsv] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [kind, setKind] = useState<"kas" | "project">("kas");
  const [m, setM] = useState({
    date: "", amount: "", description: "", category: "", kindColumn: "", kindMasuk: "", kindKeluar: "",
    defaultKind: "masuk" as CategoryKind, defaultMasuk: "", defaultKeluar: "",
    name: "", client: "", status: "", startDate: "", notionUrl: "",
  });
  const [statusMap, setStatusMap] = useState<Record<string, ProjectStatus | "">>({});
  const [preview, setPreview] = useState<PreviewSummary | null>(null);
  const [skipInvalid, setSkipInvalid] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();

  // Only the header names and the distinct status values are read in the browser; all validation is on the server.
  const table = useMemo(() => {
    if (csv === null) return null;
    try {
      return parseCsv(csv);
    } catch {
      return null;
    }
  }, [csv]);
  const headers = table?.headers ?? [];
  const statusValues = useMemo(() => {
    if (!table || !m.status) return [];
    return [...new Set(table.records.map((r) => r.cells[m.status]).filter((v) => v !== undefined && v !== ""))].slice(0, 50);
  }, [table, m.status]);

  const set = <K extends keyof typeof m>(k: K, v: (typeof m)[K]) => {
    setM((p) => ({ ...p, [k]: v }));
    setPreview(null);
    setDone(null);
  };
  const masukCats = categories.filter((c) => c.kind === "masuk");
  const keluarCats = categories.filter((c) => c.kind === "keluar");

  function mapping(): KasMapping | ProjectMapping {
    if (kind === "kas") {
      return {
        date: m.date, amount: m.amount, description: m.description,
        category: m.category || undefined,
        kindColumn: m.kindColumn || undefined,
        kindValues: m.kindColumn ? { masuk: m.kindMasuk, keluar: m.kindKeluar } : undefined,
        defaultKind: m.defaultKind,
        defaultCategoryId: m.defaultMasuk,
        defaultKeluarCategoryId: m.defaultKeluar || undefined,
      };
    }
    const sv: Record<string, ProjectStatus> = {};
    for (const [k, v] of Object.entries(statusMap)) if (v) sv[k] = v;
    return {
      name: m.name, client: m.client || undefined, status: m.status || undefined,
      statusValues: m.status ? sv : undefined, startDate: m.startDate || undefined, notionUrl: m.notionUrl || undefined,
    };
  }

  function reset() {
    setPreview(null);
    setError(null);
    setFields({});
    setDone(null);
  }

  async function onFile(file: File | undefined) {
    reset();
    setCsv(null);
    if (!file) return;
    if (file.size > MAX_CSV_BYTES) {
      setError("File terlalu besar. Maksimal 2 MB dan 5000 baris.");
      return;
    }
    const text = await file.text();
    try {
      parseCsv(text);
    } catch {
      setError("File CSV tidak bisa dibaca atau lebih dari 5000 baris.");
      return;
    }
    setFileName(file.name);
    setCsv(text);
  }

  const ready = csv !== null && (kind === "kas" ? m.date && m.amount && m.description && m.defaultMasuk : m.name);

  return (
    <div className="flex max-w-4xl flex-col gap-5">
      {locked && (
        <p role="status" className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Impor dikunci — aplikasi sudah mulai dipakai.
        </p>
      )}

      <label className="flex flex-col gap-1 text-sm font-medium">
        1. File CSV
        <input type="file" accept=".csv,text/csv" className="text-sm" onChange={(e) => void onFile(e.target.files?.[0])} />
        {fileName && csv !== null && <span className="text-xs font-normal text-zinc-600">{fileName}: {headers.length} kolom, {table?.records.length ?? 0} baris</span>}
      </label>

      <fieldset className="flex flex-col gap-1 text-sm">
        <legend className="font-medium">2. Jenis data</legend>
        <div className="flex gap-4">
          {(["kas", "project"] as const).map((k) => (
            <label key={k} className="flex items-center gap-2">
              <input type="radio" name="kind" checked={kind === k} onChange={() => { setKind(k); reset(); }} />
              {k === "kas" ? "Kas (Google Sheets)" : "Project (Notion)"}
            </label>
          ))}
        </div>
      </fieldset>

      {csv !== null && (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-medium">3. Pilih kolom</h2>
          {kind === "kas" ? (
            <div className="grid gap-3 sm:grid-cols-3">
              <ColumnSelect label="Tanggal" value={m.date} onChange={(v) => set("date", v)} headers={headers} />
              <ColumnSelect label="Jumlah" value={m.amount} onChange={(v) => set("amount", v)} headers={headers} />
              <ColumnSelect label="Keterangan" value={m.description} onChange={(v) => set("description", v)} headers={headers} />
              <ColumnSelect label="Kategori" value={m.category} onChange={(v) => set("category", v)} headers={headers} optional />
              <ColumnSelect label="Jenis (masuk/keluar)" value={m.kindColumn} onChange={(v) => set("kindColumn", v)} headers={headers} optional />
              {m.kindColumn && (
                <>
                  <label className="flex flex-col gap-1 text-sm font-medium">
                    Nilai untuk masuk
                    <input className={field} value={m.kindMasuk} onChange={(e) => set("kindMasuk", e.target.value)} />
                  </label>
                  <label className="flex flex-col gap-1 text-sm font-medium">
                    Nilai untuk keluar
                    <input className={field} value={m.kindKeluar} onChange={(e) => set("kindKeluar", e.target.value)} />
                  </label>
                </>
              )}
              {!m.kindColumn && (
                <label className="flex flex-col gap-1 text-sm font-medium">
                  Jumlah positif dianggap
                  <select className={field} value={m.defaultKind} onChange={(e) => set("defaultKind", e.target.value as CategoryKind)}>
                    <option value="masuk">Kas masuk (negatif = keluar)</option>
                    <option value="keluar">Kas keluar (negatif = masuk)</option>
                  </select>
                </label>
              )}
              <label className="flex flex-col gap-1 text-sm font-medium">
                Kategori masuk default
                <select className={field} value={m.defaultMasuk} onChange={(e) => set("defaultMasuk", e.target.value)}>
                  <option value="">Pilih kategori</option>
                  {masukCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Kategori keluar default
                <select className={field} value={m.defaultKeluar} onChange={(e) => set("defaultKeluar", e.target.value)}>
                  <option value="">Pilih kategori</option>
                  {keluarCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
            </div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <ColumnSelect label="Nama project" value={m.name} onChange={(v) => set("name", v)} headers={headers} />
                <ColumnSelect label="Klien" value={m.client} onChange={(v) => set("client", v)} headers={headers} optional />
                <ColumnSelect label="Status" value={m.status} onChange={(v) => set("status", v)} headers={headers} optional />
                <ColumnSelect label="Tanggal mulai" value={m.startDate} onChange={(v) => set("startDate", v)} headers={headers} optional />
                <ColumnSelect label="Tautan Notion" value={m.notionUrl} onChange={(v) => set("notionUrl", v)} headers={headers} optional />
              </div>
              {statusValues.length > 0 && (
                <div className="flex flex-col gap-2">
                  <h3 className="text-sm font-medium">Petakan status (yang tidak dipetakan menjadi Berjalan)</h3>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {statusValues.map((v) => (
                      <label key={v} className="flex items-center justify-between gap-2 text-sm">
                        <span>{v}</span>
                        <select
                          className={field}
                          value={statusMap[v] ?? ""}
                          onChange={(e) => { setStatusMap((p) => ({ ...p, [v]: e.target.value as ProjectStatus | "" })); setPreview(null); }}
                        >
                          <option value="">(Berjalan)</option>
                          {STATUS_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                        </select>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
          {Object.entries(fields).map(([k, v]) => (
            <p key={k} className="text-xs text-red-700">{v}</p>
          ))}
          <button
            type="button"
            className={`${btn} self-start`}
            disabled={pending || !ready}
            onClick={() =>
              start(async () => {
                reset();
                const res = await callAction(() => previewImportAction(kind, csv, mapping()));
                if (res.ok) setPreview(res.preview);
                else {
                  setError(res.error);
                  setFields(res.fields ?? {});
                }
              })
            }
          >
            Pratinjau
          </button>
        </section>
      )}

      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {done && <p role="status" className="text-sm text-green-700">{done}</p>}

      {preview && (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-medium">4. Pratinjau</h2>
          <p className="text-sm">
            {preview.total} baris: {preview.okCount} siap diimpor, {preview.errorCount} error
            {preview.warningCount > 0 && `, ${preview.warningCount} dengan peringatan`}.
          </p>
          {preview.monthly.length > 0 && (
            <table className="w-full max-w-md text-sm">
              <caption className="pb-1 text-left font-medium">Total per bulan</caption>
              <thead><tr className="text-left text-xs text-zinc-600"><th>Bulan</th><th className="text-right">Masuk</th><th className="text-right">Keluar</th></tr></thead>
              <tbody>
                {preview.monthly.map((r) => (
                  <tr key={r.month} className="border-t border-zinc-100">
                    <td>{r.month}</td>
                    <td className="text-right tabular-nums">{formatRupiah(r.masuk)}</td>
                    <td className="text-right tabular-nums">{formatRupiah(r.keluar)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {preview.errorCount > 0 && (
            <div className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              <p className="font-medium">Baris error{preview.errorCount > preview.errors.length && ` (menampilkan ${preview.errors.length} pertama)`}</p>
              <ul className="mt-1 list-disc pl-5">
                {preview.errors.map((r) => !r.ok && <li key={r.row}>Baris {r.row}: {r.error}</li>)}
              </ul>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="pb-1 text-left text-xs text-zinc-600">{preview.rows.length} baris pertama</caption>
              <thead>
                <tr className="text-left text-xs text-zinc-600">
                  <th className="pr-3">Baris</th>
                  {preview.kind === "kas" ? <><th className="pr-3">Tanggal</th><th className="pr-3">Jenis</th><th className="pr-3 text-right">Jumlah</th><th>Keterangan</th></> : <><th className="pr-3">Nama</th><th className="pr-3">Klien</th><th className="pr-3">Status</th><th>Mulai</th></>}
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r) =>
                  !r.ok ? (
                    <tr key={r.row} className="border-t border-red-200 bg-red-50 text-red-800">
                      <td className="pr-3">{r.row}</td>
                      <td colSpan={4}>{r.error}</td>
                    </tr>
                  ) : preview.kind === "kas" ? (
                    <tr key={r.row} className="border-t border-zinc-100">
                      <td className="pr-3">{r.row}</td>
                      <td className="pr-3">{(r.value as KasValue).date}</td>
                      <td className="pr-3">{(r.value as KasValue).kind}</td>
                      <td className="pr-3 text-right tabular-nums">{formatRupiah((r.value as KasValue).amount)}</td>
                      <td>{(r.value as KasValue).description}{r.warning && <span className="block text-xs text-amber-700">{r.warning}</span>}</td>
                    </tr>
                  ) : (
                    <tr key={r.row} className="border-t border-zinc-100">
                      <td className="pr-3">{r.row}</td>
                      <td className="pr-3">{(r.value as ProjectValue).name}</td>
                      <td className="pr-3">{(r.value as ProjectValue).clientName}</td>
                      <td className="pr-3">{(r.value as ProjectValue).status}</td>
                      <td>{(r.value as ProjectValue).startDate ?? "-"}{r.warning && <span className="block text-xs text-amber-700">{r.warning}</span>}</td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
          {preview.errorCount > 0 && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={skipInvalid} onChange={(e) => setSkipInvalid(e.target.checked)} />
              Lewati baris yang error
            </label>
          )}
          <p className="text-xs text-zinc-600">Impor akan menggantikan impor {kind === "kas" ? "kas" : "project"} sebelumnya.</p>
          <button
            type="button"
            className={`${btn} self-start`}
            disabled={pending || locked || preview.okCount === 0 || (preview.errorCount > 0 && !skipInvalid)}
            onClick={() =>
              start(async () => {
                if (csv === null) return;
                setError(null);
                const res = await callAction(() => commitImportAction(kind, csv, mapping(), skipInvalid));
                if (res.ok) {
                  setDone(`${res.inserted} baris berhasil diimpor.`);
                  setPreview(null);
                } else setError(res.error);
              })
            }
          >
            Impor
          </button>
        </section>
      )}

      {!locked && (
        <section className="flex flex-col gap-1 border-t border-zinc-200 pt-4">
          <button
            type="button"
            className="self-start rounded border border-zinc-300 px-4 py-2 text-sm hover:bg-zinc-50 disabled:opacity-50"
            disabled={pending}
            onClick={() => {
              if (!window.confirm("Kunci impor? Setelah dikunci, impor tidak bisa dibuka kembali.")) return;
              start(async () => {
                const res = await callAction(() => updateSettingsAction({ importLocked: true }));
                if (res.ok) router.refresh();
                else setError(res.error);
              });
            }}
          >
            Mulai pakai (kunci impor)
          </button>
          <span className="text-xs text-zinc-600">Lakukan setelah impor selesai dan data sudah benar.</span>
        </section>
      )}
    </div>
  );
}
