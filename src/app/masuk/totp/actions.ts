"use server";

import { redirect } from "next/navigation";
import { requireSignedIn } from "@/lib/auth/pending";
import { lockMessage } from "@/lib/lock-message";
import { safeNext } from "@/lib/safe-next";
import { verifyTotp } from "@/services/totp";

export type VerifyState = { error?: string };

export async function verifyTotpAction(_prev: VerifyState, formData: FormData): Promise<VerifyState> {
  const actor = await requireSignedIn();
  const code = String(formData.get("code") ?? "");
  const next = safeNext(formData.get("next"));
  const result = await verifyTotp(actor.id, actor.sessionId, code);
  if (result.ok) redirect(next);
  if (result.reason === "locked") return { error: lockMessage(result.lockedUntil) };
  return { error: "Kode salah. Coba lagi." };
}
