"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireActor } from "@/lib/auth/actor";
import { toActionError, type ActionResult } from "@/lib/action-result";
import { toInputs, type ProjectPayload } from "@/lib/validation/project-form";
import { createProject, deleteProject, updateProject } from "@/services/projects";

/** Create (no `id`) or update a project with its termins. Redirects to the detail page on success. */
export async function saveProjectAction(payload: ProjectPayload): Promise<ActionResult> {
  let id: string;
  try {
    const actor = await requireActor({ min: "editor" });
    const { input, termins } = toInputs(payload);
    if (payload.id) {
      await updateProject(actor, payload.id, input, termins);
      id = payload.id;
    } else {
      id = await createProject(actor, input, termins);
    }
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath("/project");
  redirect(`/project/${id}`);
}

export async function deleteProjectAction(id: string): Promise<ActionResult> {
  try {
    const actor = await requireActor({ min: "editor" });
    await deleteProject(actor, id);
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath("/project");
  redirect("/project");
}
