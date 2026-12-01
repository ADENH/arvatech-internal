import { desc, eq, inArray } from "drizzle-orm";
import { db, type DB, type Tx } from "@/db/client";
import { cashIn, cashOut, category, client, importBatch, project, setting, termin, type ImportKind } from "@/db/schema";
import { assertRole, type Actor } from "@/lib/auth/actor";
import {
  kasMappingSchema, parseCsv, previewKas, previewProjects, projectMappingSchema,
  type CategoryRef, type KasMapping, type KasPreview, type KasValue, type ProjectMapping, type ProjectValue, type RowResult,
} from "@/lib/import-preview";
import { DomainError } from "./errors";
import { withWrite } from "./audit";

export {
  MAX_CSV_BYTES, MAX_CSV_ROWS, parseCsv, previewKas, previewProjects,
} from "@/lib/import-preview";
export type {
  CsvTable, KasMapping, KasPreview, KasValue, ProjectMapping, ProjectValue, RowResult,
} from "@/lib/import-preview";

export const PREVIEW_ROWS = 200;
const INSERT_CHUNK = 500;

export type ImportMapping = KasMapping | ProjectMapping;
export type CommitOptions = { skipInvalid?: boolean };

/** What the import page shows: counts, the first rows, every error row (capped) and, for kas, monthly totals. */
export type PreviewSummary = {
  kind: ImportKind;
  total: number;
  okCount: number;
  errorCount: number;
  warningCount: number;
  rows: RowResult<unknown>[];
  errors: RowResult<unknown>[];
  monthly: KasPreview["monthly"];
};

function summarize(kind: ImportKind, rows: RowResult<unknown>[], monthly: KasPreview["monthly"]): PreviewSummary {
  const errors = rows.filter((r) => !r.ok);
  return {
    kind,
    total: rows.length,
    okCount: rows.length - errors.length,
    errorCount: errors.length,
    warningCount: rows.filter((r) => r.ok && r.warning).length,
    rows: rows.slice(0, PREVIEW_ROWS),
    errors: errors.slice(0, PREVIEW_ROWS),
    monthly,
  };
}

async function loadCategories(database: DB | Tx): Promise<CategoryRef[]> {
  return database.select().from(category);
}

function checkKasDefaults(m: KasMapping, cats: CategoryRef[]) {
  const fields: Record<string, string> = {};
  const check = (field: string, id: string | undefined, kind: "masuk" | "keluar") => {
    if (id === undefined) return;
    const c = cats.find((x) => x.id === id);
    if (!c || !c.active || c.kind !== kind) fields[field] = `Pilih kategori ${kind} yang aktif`;
  };
  check("defaultCategoryId", m.defaultCategoryId, "masuk");
  check("defaultKeluarCategoryId", m.defaultKeluarCategoryId, "keluar");
  if (Object.keys(fields).length) throw new DomainError("invalid_input", fields);
}

function runPreview(kind: ImportKind, csv: string, mapping: ImportMapping, cats: CategoryRef[]) {
  if (kind === "kas") {
    const m = kasMappingSchema.safeParse(mapping);
    if (!m.success) throw new DomainError("invalid_input", { mapping: "Pemetaan kolom tidak valid" });
    checkKasDefaults(m.data, cats);
    const p = previewKas(csv, m.data, cats);
    return { rows: p.rows as RowResult<KasValue>[], monthly: p.monthly };
  }
  if (kind === "project") {
    const m = projectMappingSchema.safeParse(mapping);
    if (!m.success) throw new DomainError("invalid_input", { mapping: "Pemetaan kolom tidak valid" });
    return { rows: previewProjects(csv, m.data) as RowResult<ProjectValue>[], monthly: [] };
  }
  throw new DomainError("invalid_input", { kind: "Jenis impor tidak valid" });
}

/** Server-side preview (admin only). The result is for display; `commitImport` re-parses the text itself. */
export async function getImportPreview(
  actor: Actor,
  kind: ImportKind,
  csv: string,
  mapping: ImportMapping,
  database: DB = db,
): Promise<PreviewSummary> {
  assertRole(actor, "admin");
  const cats = await loadCategories(database);
  const p = runPreview(kind, csv, mapping, cats);
  return summarize(kind, p.rows, p.monthly);
}

/** Header names for the column dropdowns. */
export function csvHeaders(csv: string): string[] {
  return parseCsv(csv).headers;
}

async function chunked<T>(items: T[], fn: (part: T[]) => Promise<unknown>) {
  for (let i = 0; i < items.length; i += INSERT_CHUNK) await fn(items.slice(i, i + INSERT_CHUNK));
}

/** Delete the previous batch(es) of `kind`; refuse if anything in them was linked on since the import. */
async function removePrevious(tx: Tx, kind: ImportKind): Promise<{ ids: string[]; rows: number }> {
  const batches = await tx
    .select({ id: importBatch.id })
    .from(importBatch)
    .where(eq(importBatch.kind, kind))
    .orderBy(desc(importBatch.createdAt))
    .for("update");
  const ids = batches.map((b) => b.id);
  if (!ids.length) return { ids, rows: 0 };

  let rows = 0;
  if (kind === "kas") {
    // A row tied to a project or termin was edited by hand after the import; replacing would drop that work.
    const linkedIn = await tx.select({ id: cashIn.id, p: cashIn.projectId, t: cashIn.terminId }).from(cashIn).where(inArray(cashIn.importBatchId, ids));
    const linkedOut = await tx.select({ id: cashOut.id, p: cashOut.projectId }).from(cashOut).where(inArray(cashOut.importBatchId, ids));
    if (linkedIn.some((r) => r.p !== null || r.t !== null) || linkedOut.some((r) => r.p !== null)) {
      throw new DomainError("batch_has_links");
    }
    rows = linkedIn.length + linkedOut.length;
    await tx.delete(cashIn).where(inArray(cashIn.importBatchId, ids));
    await tx.delete(cashOut).where(inArray(cashOut.importBatchId, ids));
  } else {
    const projects = await tx.select({ id: project.id }).from(project).where(inArray(project.importBatchId, ids));
    const pids = projects.map((p) => p.id);
    if (pids.length) {
      const [t] = await tx.select({ id: termin.id }).from(termin).where(inArray(termin.projectId, pids)).limit(1);
      const [i] = await tx.select({ id: cashIn.id }).from(cashIn).where(inArray(cashIn.projectId, pids)).limit(1);
      const [o] = await tx.select({ id: cashOut.id }).from(cashOut).where(inArray(cashOut.projectId, pids)).limit(1);
      if (t || i || o) throw new DomainError("batch_has_links");
    }
    rows = pids.length;
    await tx.delete(project).where(inArray(project.importBatchId, ids));
  }
  await tx.delete(importBatch).where(inArray(importBatch.id, ids));
  return { ids, rows };
}

/**
 * Admin only. Deviation from the brief: takes the raw CSV text and the mapping (not pre-parsed rows), so a client
 * can never inject rows; the preview is recomputed here. Replaces the previous batch of the same kind inside the
 * same transaction. Any error row refuses the commit unless `skipInvalid` is set; zero importable rows is refused
 * so a bad file cannot wipe the previous batch.
 */
export async function commitImport(
  actor: Actor,
  kind: ImportKind,
  csv: string,
  mapping: ImportMapping,
  options: CommitOptions = {},
  database: DB = db,
): Promise<{ batchId: string; inserted: number }> {
  return withWrite(
    actor,
    "admin",
    async (tx, audit) => {
      const [s] = await tx.select().from(setting).where(eq(setting.id, 1)).for("update");
      if (!s) throw new DomainError("not_found");
      if (s.importLocked) throw new DomainError("import_locked");

      const cats = await loadCategories(tx);
      const p = runPreview(kind, csv, mapping, cats);
      const hasErrors = p.rows.some((r) => !r.ok);
      if (hasErrors && options.skipInvalid !== true) throw new DomainError("preview_has_errors");
      const good = p.rows.flatMap((r) => (r.ok ? [r.value] : []));
      if (!good.length) throw new DomainError("no_rows");

      const prev = await removePrevious(tx, kind);
      const [batch] = await tx
        .insert(importBatch)
        .values({ kind, createdBy: actor.id, rowCount: good.length })
        .returning();

      const newClients: string[] = [];
      if (kind === "kas") {
        const rows = good as KasValue[];
        const ins = rows.filter((r) => r.kind === "masuk").map((r) => ({
          date: r.date, amount: r.amount, categoryId: r.categoryId, description: r.description,
          projectId: null, terminId: null, importBatchId: batch.id,
        }));
        const outs = rows.filter((r) => r.kind === "keluar").map((r) => ({
          date: r.date, amount: r.amount, categoryId: r.categoryId, description: r.description,
          projectId: null, importBatchId: batch.id,
        }));
        await chunked(ins, (part) => tx.insert(cashIn).values(part));
        await chunked(outs, (part) => tx.insert(cashOut).values(part));
      } else {
        const rows = good as ProjectValue[];
        const existing = await tx.select({ id: client.id, name: client.name }).from(client);
        const byName = new Map(existing.map((c) => [c.name.toLowerCase(), c.id]));
        for (const r of rows) {
          const key = r.clientName.toLowerCase();
          if (byName.has(key)) continue;
          const [c] = await tx.insert(client).values({ name: r.clientName }).returning();
          byName.set(key, c.id);
          newClients.push(c.name);
        }
        await chunked(rows, (part) =>
          tx.insert(project).values(
            part.map(({ clientName, ...v }) => ({ ...v, clientId: byName.get(clientName.toLowerCase())!, importBatchId: batch.id })),
          ),
        );
      }

      await audit({
        entity: "import_batch",
        entityId: batch.id,
        action: "create",
        before: prev.ids.length ? { replacedBatchId: prev.ids[0], replacedRows: prev.rows } : null,
        after: { kind, rowCount: good.length, skipped: p.rows.length - good.length, newClients },
      });
      return { batchId: batch.id, inserted: good.length };
    },
    database,
  );
}
