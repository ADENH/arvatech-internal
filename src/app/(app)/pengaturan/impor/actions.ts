"use server";

import { revalidatePath } from "next/cache";
import type { ImportKind } from "@/db/schema/enums";
import { requireActor } from "@/lib/auth/actor";
import { toActionError } from "@/lib/action-result";
import { commitImport, getImportPreview, type ImportMapping, type PreviewSummary } from "@/services/import";
import { DomainError } from "@/services/errors";

export type PreviewResult = { ok: true; preview: PreviewSummary } | { ok: false; error: string; fields?: Record<string, string> };
export type CommitResult = { ok: true; inserted: number } | { ok: false; error: string; fields?: Record<string, string> };

function assertShape(kind: unknown, csv: unknown, mapping: unknown) {
  if ((kind !== "kas" && kind !== "project") || typeof csv !== "string" || typeof mapping !== "object" || mapping === null) {
    throw new DomainError("invalid_input");
  }
}

/** The server re-parses the CSV text on every call; nothing computed in the browser is trusted. */
export async function previewImportAction(kind: ImportKind, csv: string, mapping: ImportMapping): Promise<PreviewResult> {
  try {
    const actor = await requireActor({ min: "admin" });
    assertShape(kind, csv, mapping);
    return { ok: true, preview: await getImportPreview(actor, kind, csv, mapping) };
  } catch (err) {
    return toActionError(err);
  }
}

export async function commitImportAction(
  kind: ImportKind,
  csv: string,
  mapping: ImportMapping,
  skipInvalid: boolean,
): Promise<CommitResult> {
  try {
    const actor = await requireActor({ min: "admin" });
    assertShape(kind, csv, mapping);
    const r = await commitImport(actor, kind, csv, mapping, { skipInvalid: skipInvalid === true });
    revalidatePath("/", "layout");
    return { ok: true, inserted: r.inserted };
  } catch (err) {
    return toActionError(err);
  }
}
