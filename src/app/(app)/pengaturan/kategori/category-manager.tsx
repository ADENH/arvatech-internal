"use client";

import { useState, useTransition } from "react";
import { callAction } from "@/lib/call-action";
import { createCategoryAction, updateCategoryAction } from "../actions";

type Row = { id: string; kind: "masuk" | "keluar"; name: string; active: boolean };
const input = "rounded border border-zinc-300 px-3 py-2 text-sm";

export function NewCategoryForm() {
  const [kind, setKind] = useState<"masuk" | "keluar">("keluar");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  return (
    <form
      className="flex max-w-xl flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        setFields({});
        start(async () => {
          const res = await callAction(() => createCategoryAction({ kind, name }));
          if (res.ok) setName("");
          else {
            setError(res.error);
            setFields(res.fields ?? {});
          }
        });
      }}
    >
      <h2 className="text-lg font-semibold">Kategori baru</h2>
      <div className="flex gap-2">
        <select aria-label="Jenis" className={input} value={kind} onChange={(e) => setKind(e.target.value as "masuk" | "keluar")}>
          <option value="masuk">Kas masuk</option>
          <option value="keluar">Kas keluar</option>
        </select>
        <input aria-label="Nama kategori" className={`${input} flex-1`} value={name} onChange={(e) => setName(e.target.value)} placeholder="Nama kategori" maxLength={60} required />
      </div>
      {fields.name && <p className="text-xs text-red-700">{fields.name}</p>}
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className="self-start rounded bg-zinc-900 px-4 py-2 text-sm text-white hover:bg-zinc-700 disabled:opacity-50">
        Tambah
      </button>
    </form>
  );
}

export function CategoryRow({ row }: { row: Row }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(row.name);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (patch: { name?: string; active?: boolean }, after?: () => void) =>
    start(async () => {
      setError(null);
      const res = await callAction(() => updateCategoryAction(row.id, patch));
      if (res.ok) after?.();
      else setError(res.fields?.name ?? res.error);
    });

  return (
    <li className="flex flex-col gap-1 py-2">
      <div className="flex items-center gap-2">
        {editing ? (
          <>
            <input aria-label="Nama kategori" className={`${input} flex-1`} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
            <button type="button" disabled={pending} className="rounded bg-zinc-900 px-3 py-1.5 text-sm text-white disabled:opacity-50" onClick={() => run({ name }, () => setEditing(false))}>
              Simpan
            </button>
            <button type="button" className="rounded border border-zinc-300 px-3 py-1.5 text-sm" onClick={() => { setEditing(false); setName(row.name); setError(null); }}>
              Batal
            </button>
          </>
        ) : (
          <>
            <span className={row.active ? "" : "text-zinc-500 line-through"}>{row.name}</span>
            {!row.active && <span className="rounded bg-zinc-100 px-2 py-0.5 text-xs text-zinc-700">Nonaktif</span>}
            <span className="ml-auto flex gap-2">
              <button type="button" className="rounded border border-zinc-300 px-3 py-1 text-sm hover:bg-zinc-50" onClick={() => setEditing(true)}>
                Ubah
              </button>
              <button type="button" disabled={pending} className="rounded border border-zinc-300 px-3 py-1 text-sm hover:bg-zinc-50 disabled:opacity-50" onClick={() => run({ active: !row.active })}>
                {row.active ? "Nonaktifkan" : "Aktifkan"}
              </button>
            </span>
          </>
        )}
      </div>
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
    </li>
  );
}
