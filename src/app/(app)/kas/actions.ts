"use server";

import { revalidatePath } from "next/cache";
import { requireActor } from "@/lib/auth/actor";
import { toActionError, type ActionResult } from "@/lib/action-result";
import { toCashInput, type CashFormPayload } from "@/lib/validation/cash";
import {
  createCashIn, createCashOut, deleteCashIn, deleteCashOut, linkPayments,
} from "@/services/cash";

function refresh() {
  revalidatePath("/kas");
  revalidatePath("/kas/kaitkan");
  revalidatePath("/project", "layout");
}

/** Quick-add one cash entry. The actor always comes from the session, never from the payload. */
export async function createCashAction(payload: CashFormPayload): Promise<ActionResult> {
  try {
    const actor = await requireActor({ min: "editor" });
    const input = toCashInput(payload);
    if (payload.kind === "masuk") {
      await createCashIn(actor, input);
    } else if (payload.kind === "keluar") {
      await createCashOut(actor, {
        date: input.date, amount: input.amount, categoryId: input.categoryId,
        description: input.description, projectId: input.projectId,
      });
    } else {
      return { ok: false, error: "Jenis kas tidak valid." };
    }
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}

export async function deleteCashAction(kind: "masuk" | "keluar", id: string): Promise<ActionResult> {
  try {
    const actor = await requireActor({ min: "editor" });
    if (kind === "masuk") await deleteCashIn(actor, id);
    else if (kind === "keluar") await deleteCashOut(actor, id);
    else return { ok: false, error: "Jenis kas tidak valid." };
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}

export async function linkPaymentsAction(
  links: { cashInId: string; terminId: string | null }[],
): Promise<ActionResult & { updated?: number }> {
  try {
    const actor = await requireActor({ min: "editor" });
    const { updated } = await linkPayments(actor, links);
    refresh();
    return { ok: true, updated };
  } catch (err) {
    return toActionError(err);
  }
}
