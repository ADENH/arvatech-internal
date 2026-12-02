"use client";

import { useState, useTransition } from "react";
import { callAction } from "@/lib/call-action";
import { createClientAction, deleteClientAction, updateClientAction } from "./actions";

type Row = { id: string; name: string; notes: string; isInternal: boolean; projectCount: number };
const input = "w-full rounded border border-zinc-300 px-3 py-2 text-sm";

function Errors({ error, fields }: { error: string | null; fields: Record<string, string> }) {
  return (
    <>
      {fields.name && <p className="text-xs text-red-700">{fields.name}</p>}
      {fields.notes && <p className="text-xs text-red-700">{fields.notes}</p>}
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
    </>
  );
}

export function NewClientForm() {
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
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
          const res = await callAction(() => createClientAction({ name, notes }));
          if (res.ok) {
            setName("");
            setNotes("");
          } else {
            setError(res.error);
            setFields(res.fields ?? {});
          }
        });
      }}
    >
      <h2 className="text-lg font-semibold">Klien baru</h2>
      <input aria-label="Nama klien" className={input} value={name} onChange={(e) => setName(e.target.value)} placeholder="Nama klien" maxLength={200} required />
      <textarea aria-label="Catatan klien" className={input} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Catatan" />
      <Errors error={error} fields={fields} />
      <button type="submit" disabled={pending} className="self-start rounded bg-zinc-900 px-4 py-2 text-sm text-white hover:bg-zinc-700 disabled:opacity-50">
        Tambah
      </button>
    </form>
  );
}

export function ClientRow({ row, canEdit }: { row: Row; canEdit: boolean }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(row.name);
  const [notes, setNotes] = useState(row.notes);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();

  const run = (fn: () => Promise<{ ok: boolean; error?: string; fields?: Record<string, string> }>, after?: () => void) =>
    start(async () => {
      setError(null);
      setFields({});
      const res = await callAction(fn);
      if (res.ok) after?.();
      else {
        setError(res.error ?? "Terjadi kesalahan.");
        setFields(res.fields ?? {});
      }
    });

  if (editing) {
    return (
      <li className="flex flex-col gap-2 py-3">
        <input aria-label="Nama klien" className={input} value={name} onChange={(e) => setName(e.target.value)} disabled={row.isInternal} maxLength={200} />
        <textarea aria-label="Catatan klien" className={input} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        <Errors error={error} fields={fields} />
        <div className="flex gap-2">
          <button
            type="button"
            disabled={pending}
            className="rounded bg-zinc-900 px-3 py-1.5 text-sm text-white disabled:opacity-50"
            onClick={() => run(() => updateClientAction(row.id, { name, notes }), () => setEditing(false))}
          >
            Simpan
          </button>
          <button type="button" className="rounded border border-zinc-300 px-3 py-1.5 text-sm" onClick={() => setEditing(false)}>
            Batal
          </button>
        </div>
      </li>
    );
  }

  return (
    <li className="flex flex-col gap-1 py-3">
      <div className="flex items-center gap-3">
        <span className="font-medium">{row.name}</span>
        {row.isInternal && <span className="rounded bg-zinc-100 px-2 py-0.5 text-xs text-zinc-700">Internal</span>}
        <span className="text-sm text-zinc-600">{row.projectCount} project</span>
        {canEdit && (
          <span className="ml-auto flex gap-2">
            <button type="button" className="rounded border border-zinc-300 px-3 py-1 text-sm hover:bg-zinc-50" onClick={() => setEditing(true)}>
              Ubah
            </button>
            {!row.isInternal && (
              <button
                type="button"
                disabled={pending}
                className="rounded border border-red-300 px-3 py-1 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50"
                onClick={() => {
                  if (window.confirm(`Hapus klien "${row.name}"?`)) run(() => deleteClientAction(row.id));
                }}
              >
                Hapus
              </button>
            )}
          </span>
        )}
      </div>
      {row.notes && <p className="text-sm text-zinc-600">{row.notes}</p>}
      <Errors error={error} fields={fields} />
    </li>
  );
}
