"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { callAction } from "@/lib/call-action";
import { confirmEnrollmentAction, startEnrollmentAction, type EnrollStart } from "./actions";

type Stage = { name: "idle" } | { name: "scan"; start: EnrollStart } | { name: "codes"; backupCodes: string[] };

export function EnrollForm({ next }: { next: string }) {
  const router = useRouter();
  const [stage, setStage] = useState<Stage>({ name: "idle" });
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function start() {
    setError(null);
    startTransition(async () => {
      const res = await callAction(() => startEnrollmentAction());
      if ("ok" in res) setError(res.error);
      else setStage({ name: "scan", start: res });
    });
  }

  function confirm(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get("code") ?? "");
    startTransition(async () => {
      const outcome = await callAction(() => confirmEnrollmentAction(code));
      if (outcome.ok) {
        setError(null);
        setStage({ name: "codes", backupCodes: outcome.backupCodes });
      } else {
        setError(outcome.error);
        if ("restart" in outcome && outcome.restart) setStage({ name: "idle" });
      }
    });
  }

  if (stage.name === "codes") {
    // Shown once, only from this client state: nothing on the server can display them again.
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-zinc-700">
          Simpan kode cadangan ini di tempat aman. Tiap kode hanya berlaku sekali dan <strong>tidak akan ditampilkan lagi</strong>.
        </p>
        <ul className="grid grid-cols-2 gap-2 rounded border border-zinc-300 bg-white p-4 font-mono">
          {stage.backupCodes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <button type="button" onClick={() => router.replace(next)} className="rounded bg-zinc-900 px-4 py-2 text-white hover:bg-zinc-700">
          Saya sudah menyimpan kode ini
        </button>
      </div>
    );
  }

  const errorLine = error && (
    <p role="alert" className="text-sm text-red-700">
      {error}
    </p>
  );

  if (stage.name === "scan") {
    return (
      <form onSubmit={confirm} className="flex flex-col gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL, nothing to optimise */}
        <img src={stage.start.qrDataUrl} alt="Kode QR untuk aplikasi authenticator" width={220} height={220} className="self-center" />
        <p className="text-sm text-zinc-700">
          Pindai kode QR, atau masukkan kunci ini secara manual: <code className="break-all font-mono">{stage.start.secret}</code>
        </p>
        <label htmlFor="code" className="text-sm font-medium">
          Kode 6 digit
        </label>
        <input
          id="code"
          name="code"
          required
          autoComplete="one-time-code"
          inputMode="numeric"
          pattern="[0-9 ]*"
          className="rounded border border-zinc-300 px-3 py-2 font-mono tracking-widest"
        />
        {errorLine}
        <button type="submit" disabled={pending} className="rounded bg-zinc-900 px-4 py-2 text-white hover:bg-zinc-700 disabled:opacity-50">
          Aktifkan
        </button>
      </form>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {errorLine}
      <button type="button" disabled={pending} onClick={start} className="rounded bg-zinc-900 px-4 py-2 text-white hover:bg-zinc-700 disabled:opacity-50">
        Mulai pemasangan
      </button>
    </div>
  );
}
