"use server";

import { redirect } from "next/navigation";
import { requireSignedIn } from "@/lib/auth/pending";
import { lockMessage } from "@/lib/lock-message";
import { DomainError } from "@/services/errors";
import { confirmEnrollment, startEnrollment } from "@/services/totp";

export type EnrollStart = { qrDataUrl: string; secret: string };
export type ConfirmOutcome = { ok: true; backupCodes: string[] } | { ok: false; error: string; restart?: boolean };

function alreadyEnabled(err: unknown): boolean {
  return err instanceof DomainError && err.code === "totp_already_enabled";
}

export async function startEnrollmentAction(): Promise<EnrollStart> {
  const actor = await requireSignedIn();
  try {
    const { otpauthUrl, qrDataUrl } = await startEnrollment(actor.id, actor.sessionId);
    return { qrDataUrl, secret: new URL(otpauthUrl).searchParams.get("secret") ?? "" };
  } catch (err) {
    if (alreadyEnabled(err)) redirect("/masuk/totp");
    throw err;
  }
}

/** Confirm the pending secret. A wrong code keeps the QR on screen (no new secret), so the user just retries. */
export async function confirmEnrollmentAction(code: string): Promise<ConfirmOutcome> {
  const actor = await requireSignedIn();
  try {
    const result = await confirmEnrollment(actor.id, actor.sessionId, code);
    if (result.ok) return { ok: true, backupCodes: result.backupCodes };
    return { ok: false, error: result.reason === "locked" ? lockMessage(result.lockedUntil) : "Kode salah. Coba lagi." };
  } catch (err) {
    if (alreadyEnabled(err)) redirect("/masuk/totp");
    if (err instanceof DomainError && err.code === "totp_not_started") return { ok: false, error: "Mulai pemasangan dari awal.", restart: true };
    throw err;
  }
}
