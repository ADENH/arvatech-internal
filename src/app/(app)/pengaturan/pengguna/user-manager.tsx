"use client";

import { useState, useTransition } from "react";
import { callAction } from "@/lib/call-action";
import { createUserAction, resetTotpAction, updateUserAction } from "../actions";

type Role = "viewer" | "editor" | "admin";
type Row = { id: string; name: string; email: string; role: Role; active: boolean; totpEnabled: boolean };
const input = "rounded border border-zinc-300 px-3 py-2 text-sm";
const ROLES: Role[] = ["viewer", "editor", "admin"];

type Res = { ok: boolean; error?: string; fields?: Record<string, string> };

export function NewUserForm() {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("viewer");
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
          const res = await callAction(() => createUserAction({ email, name, role }));
          if (res.ok) {
            setEmail("");
            setName("");
            setRole("viewer");
          } else {
            setError(res.error);
            setFields(res.fields ?? {});
          }
        });
      }}
    >
      <h2 className="text-lg font-semibold">Pengguna baru</h2>
      <input aria-label="Email" type="email" className={input} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email perusahaan" required />
      {fields.email && <p className="text-xs text-red-700">{fields.email}</p>}
      <input aria-label="Nama" className={input} value={name} onChange={(e) => setName(e.target.value)} placeholder="Nama" maxLength={100} required />
      {fields.name && <p className="text-xs text-red-700">{fields.name}</p>}
      <select aria-label="Peran" className={input} value={role} onChange={(e) => setRole(e.target.value as Role)}>
        {ROLES.map((r) => (
          <option key={r} value={r}>
            {r}
          </option>
        ))}
      </select>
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

export function UserRow({ user, isSelf }: { user: Row; isSelf: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<Res>) =>
    start(async () => {
      setError(null);
      const res = await callAction(fn);
      if (!res.ok) setError(res.error ?? "Terjadi kesalahan.");
    });

  return (
    <li className="flex flex-col gap-1 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-48">
          <div className="font-medium">
            {user.name} {isSelf && <span className="text-xs text-zinc-500">(Anda)</span>}
          </div>
          <div className="text-sm text-zinc-600">{user.email}</div>
        </div>
        <select
          aria-label={`Peran ${user.name}`}
          className={input}
          value={user.role}
          disabled={pending}
          onChange={(e) => {
            const role = e.target.value as Role;
            if (window.confirm(`Ubah peran ${user.name} menjadi ${role}?`)) run(() => updateUserAction(user.id, { role }));
          }}
        >
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
        <span className={`rounded px-2 py-0.5 text-xs ${user.active ? "bg-green-50 text-green-800" : "bg-zinc-100 text-zinc-700"}`}>
          {user.active ? "Aktif" : "Nonaktif"}
        </span>
        <span className="ml-auto flex gap-2">
          <button
            type="button"
            disabled={pending}
            className="rounded border border-zinc-300 px-3 py-1 text-sm hover:bg-zinc-50 disabled:opacity-50"
            onClick={() => {
              const verb = user.active ? "Nonaktifkan" : "Aktifkan";
              if (window.confirm(`${verb} ${user.name}?`)) run(() => updateUserAction(user.id, { active: !user.active }));
            }}
          >
            {user.active ? "Nonaktifkan" : "Aktifkan"}
          </button>
          <button
            type="button"
            disabled={pending}
            className="rounded border border-red-300 px-3 py-1 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50"
            onClick={() => {
              if (window.confirm(`Reset TOTP ${user.name}? Semua sesinya akan berakhir.`)) run(() => resetTotpAction(user.id));
            }}
          >
            Reset TOTP
          </button>
        </span>
      </div>
      <p className="text-xs text-zinc-500">TOTP: {user.totpEnabled ? "aktif" : "belum disiapkan"}</p>
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
    </li>
  );
}
