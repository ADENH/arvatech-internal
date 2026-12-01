"use server";

import { revalidatePath } from "next/cache";
import { requireActor } from "@/lib/auth/actor";
import { toActionError, type ActionResult } from "@/lib/action-result";
import { createCategory, updateCategory, type CategoryPatch, type NewCategoryInput } from "@/services/categories";
import { updateSettings, type SettingsPatch } from "@/services/settings";
import { createUser, resetTotp, updateUser, type NewUserInput, type UserPatch } from "@/services/users";

async function run(path: string, fn: (actor: Awaited<ReturnType<typeof requireActor>>) => Promise<unknown>): Promise<ActionResult> {
  try {
    const actor = await requireActor({ min: "admin" });
    await fn(actor);
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath(path);
  return { ok: true };
}

export async function createUserAction(input: NewUserInput): Promise<ActionResult> {
  return run("/pengaturan/pengguna", (a) => createUser(a, input));
}

export async function updateUserAction(id: string, patch: UserPatch): Promise<ActionResult> {
  return run("/pengaturan/pengguna", (a) => updateUser(a, id, patch));
}

export async function resetTotpAction(id: string): Promise<ActionResult> {
  return run("/pengaturan/pengguna", (a) => resetTotp(a, id));
}

export async function createCategoryAction(input: NewCategoryInput): Promise<ActionResult> {
  return run("/pengaturan/kategori", (a) => createCategory(a, input));
}

export async function updateCategoryAction(id: string, patch: CategoryPatch): Promise<ActionResult> {
  return run("/pengaturan/kategori", (a) => updateCategory(a, id, patch));
}

export async function updateSettingsAction(patch: SettingsPatch): Promise<ActionResult> {
  return run("/pengaturan/keuangan", (a) => updateSettings(a, patch));
}
