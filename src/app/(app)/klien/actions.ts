"use server";

import { revalidatePath } from "next/cache";
import { requireActor } from "@/lib/auth/actor";
import { toActionError, type ActionResult } from "@/lib/action-result";
import { createClient, deleteClient, updateClient } from "@/services/clients";

export async function createClientAction(input: { name: string; notes: string }): Promise<ActionResult> {
  try {
    const actor = await requireActor({ min: "editor" });
    await createClient(actor, input);
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath("/klien");
  return { ok: true };
}

export async function updateClientAction(id: string, input: { name: string; notes: string }): Promise<ActionResult> {
  try {
    const actor = await requireActor({ min: "editor" });
    await updateClient(actor, id, input);
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath("/klien");
  return { ok: true };
}

export async function deleteClientAction(id: string): Promise<ActionResult> {
  try {
    const actor = await requireActor({ min: "editor" });
    await deleteClient(actor, id);
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath("/klien");
  return { ok: true };
}
