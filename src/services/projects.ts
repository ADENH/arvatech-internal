import { and, asc, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { db, type DB, type Tx } from "@/db/client";
import {
  cashIn, cashOut, client, project, termin,
  type ProjectJenis, type ProjectStatus,
} from "@/db/schema";
import { todayJakarta } from "@/domain/dates";
import { sisaTermin, terminStatus, type TerminStatus } from "@/domain/finance";
import { assertRole, type Actor } from "@/lib/auth/actor";
import {
  fieldErrors, projectInputSchema, terminsSchema,
  type ProjectInput, type TerminInput,
} from "@/lib/validation/project";
import { withWrite } from "./audit";
import { DomainError } from "./errors";

export { schemeWarning } from "@/lib/validation/project";
export type { ProjectInput, TerminInput } from "@/lib/validation/project";

function parseAll(input: ProjectInput, termins: TerminInput[]): { input: ProjectInput; termins: TerminInput[] } {
  const a = projectInputSchema.safeParse(input);
  const b = terminsSchema.safeParse(termins);
  if (!a.success || !b.success) {
    const fields: Record<string, string> = {};
    if (!b.success) {
      for (const [k, v] of Object.entries(fieldErrors(b.error))) fields[`termins.${k}`] = v;
    }
    if (!a.success) Object.assign(fields, fieldErrors(a.error));
    throw new DomainError("invalid_input", fields);
  }
  const data: ProjectInput = { ...a.data, notes: a.data.notes };
  return { input: data, termins: b.data };
}

async function terminsOf(tx: DB | Tx, projectId: string) {
  return tx.select().from(termin).where(eq(termin.projectId, projectId)).orderBy(asc(termin.seq));
}

function snapshot(p: typeof project.$inferSelect, ts: (typeof termin.$inferSelect)[]) {
  return {
    clientId: p.clientId, name: p.name, jenis: p.jenis, status: p.status, progress: p.progress,
    startDate: p.startDate, targetDate: p.targetDate, contractValue: p.contractValue,
    paymentScheme: p.paymentScheme, notionUrl: p.notionUrl, notes: p.notes,
    termins: ts.map((t) => ({ id: t.id, seq: t.seq, label: t.label, amount: t.amount, dueDate: t.dueDate })),
  };
}

async function assertClientExists(tx: Tx, clientId: string) {
  const [c] = await tx.select({ id: client.id }).from(client).where(eq(client.id, clientId));
  if (!c) throw new DomainError("invalid_input", { clientId: "Klien tidak ditemukan" });
}

export async function createProject(
  actor: Actor,
  input: ProjectInput,
  termins: TerminInput[],
  database: DB = db,
): Promise<string> {
  return withWrite(
    actor,
    "editor",
    async (tx, audit) => {
      const data = parseAll(input, termins);
      await assertClientExists(tx, data.input.clientId);
      const [p] = await tx.insert(project).values(data.input).returning();
      const rows = data.termins.length
        ? await tx
            .insert(termin)
            .values(data.termins.map(({ label, amount, dueDate }, i) => ({ label, amount, dueDate, projectId: p.id, seq: i + 1 })))
            .returning()
        : [];
      await audit({ entity: "project", entityId: p.id, action: "create", before: null, after: snapshot(p, rows) });
      return p.id;
    },
    database,
  );
}

export async function updateProject(
  actor: Actor,
  id: string,
  input: ProjectInput,
  termins: TerminInput[],
  database: DB = db,
): Promise<void> {
  await withWrite(
    actor,
    "editor",
    async (tx, audit) => {
      const data = parseAll(input, termins);
      const [before] = await tx.select().from(project).where(eq(project.id, id));
      if (!before) throw new DomainError("not_found");
      await assertClientExists(tx, data.input.clientId);
      const existing = await terminsOf(tx, id);
      const existingIds = new Set(existing.map((t) => t.id));
      const keptIds = new Set<string>();
      for (const [i, t] of data.termins.entries()) {
        if (t.id === undefined) continue;
        if (!existingIds.has(t.id) || keptIds.has(t.id)) {
          throw new DomainError("invalid_input", { [`termins.${i}.id`]: "Termin tidak valid" });
        }
        keptIds.add(t.id);
      }
      // Termins are matched by id, never by position: a termin absent from the payload is a removal.
      const removed = existing.filter((t) => !keptIds.has(t.id));
      if (removed.length) {
        const linked = await tx
          .select({ id: cashIn.id })
          .from(cashIn)
          .where(inArray(cashIn.terminId, removed.map((t) => t.id)))
          .limit(1);
        if (linked.length) throw new DomainError("termin_has_payments");
        await tx.delete(termin).where(inArray(termin.id, removed.map((t) => t.id)));
      }
      const [after] = await tx.update(project).set(data.input).where(eq(project.id, id)).returning();
      // Park seqs in a temporary range so renumbering never trips unique(project_id, seq).
      await tx.update(termin).set({ seq: sql`${termin.seq} + 10000` }).where(eq(termin.projectId, id));
      for (const [i, t] of data.termins.entries()) {
        const { label, amount, dueDate } = t;
        const seq = i + 1;
        if (t.id !== undefined) await tx.update(termin).set({ label, amount, dueDate, seq }).where(eq(termin.id, t.id));
        else await tx.insert(termin).values({ label, amount, dueDate, projectId: id, seq });
      }
      const afterTermins = await terminsOf(tx, id);
      await audit({
        entity: "project",
        entityId: id,
        action: "update",
        before: snapshot(before, existing),
        after: snapshot(after, afterTermins),
      });
    },
    database,
  );
}

export async function deleteProject(actor: Actor, id: string, database: DB = db): Promise<void> {
  await withWrite(
    actor,
    "editor",
    async (tx, audit) => {
      const [before] = await tx.select().from(project).where(eq(project.id, id));
      if (!before) throw new DomainError("not_found");
      const [inn] = await tx.select({ id: cashIn.id }).from(cashIn).where(eq(cashIn.projectId, id)).limit(1);
      const [out] = await tx.select({ id: cashOut.id }).from(cashOut).where(eq(cashOut.projectId, id)).limit(1);
      if (inn || out) throw new DomainError("has_payments");
      const existing = await terminsOf(tx, id);
      await tx.delete(termin).where(eq(termin.projectId, id));
      await tx.delete(project).where(eq(project.id, id));
      await audit({ entity: "project", entityId: id, action: "delete", before: snapshot(before, existing), after: null });
    },
    database,
  );
}

export type ProjectListRow = {
  id: string;
  name: string;
  clientId: string;
  clientName: string;
  jenis: ProjectJenis;
  status: ProjectStatus;
  progress: number;
  contractValue: number;
  paid: number;
  sisa: number;
  termCount: number;
};

/** Paid per termin id, from cash in linked to a termin. */
async function paidByTermin(database: DB, terminIds: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (!terminIds.length) return map;
  const rows = await database
    .select({ terminId: cashIn.terminId, total: sql<string>`coalesce(sum(${cashIn.amount}), 0)` })
    .from(cashIn)
    .where(inArray(cashIn.terminId, terminIds))
    .groupBy(cashIn.terminId);
  for (const r of rows) if (r.terminId) map.set(r.terminId, Number(r.total));
  return map;
}

export async function listProjects(
  actor: Actor,
  filter: { status?: ProjectStatus; clientId?: string; jenis?: ProjectJenis } = {},
  database: DB = db,
): Promise<ProjectListRow[]> {
  assertRole(actor, "viewer");
  const conds: SQL[] = [];
  if (filter.status) conds.push(eq(project.status, filter.status));
  if (filter.clientId) conds.push(eq(project.clientId, filter.clientId));
  if (filter.jenis) conds.push(eq(project.jenis, filter.jenis));
  const projects = await database
    .select({
      id: project.id, name: project.name, clientId: project.clientId, clientName: client.name,
      jenis: project.jenis, status: project.status, progress: project.progress, contractValue: project.contractValue,
    })
    .from(project)
    .innerJoin(client, eq(client.id, project.clientId))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(project.createdAt), asc(project.name));
  if (!projects.length) return [];
  const ts = await database
    .select({ id: termin.id, projectId: termin.projectId, amount: termin.amount })
    .from(termin)
    .where(inArray(termin.projectId, projects.map((p) => p.id)));
  const paid = await paidByTermin(database, ts.map((t) => t.id));
  return projects.map((p) => {
    const mine = ts.filter((t) => t.projectId === p.id);
    return {
      ...p,
      termCount: mine.length,
      paid: mine.reduce((s, t) => s + (paid.get(t.id) ?? 0), 0),
      sisa: mine.reduce((s, t) => s + sisaTermin(t.amount, paid.get(t.id) ?? 0), 0),
    };
  });
}

export type TerminDetail = {
  id: string;
  seq: number;
  label: string;
  amount: number;
  dueDate: string;
  paid: number;
  sisa: number;
  status: TerminStatus;
};
export type CashInHistoryRow = {
  id: string;
  date: string;
  amount: number;
  description: string;
  terminId: string | null;
};
export type ProjectDetail = {
  project: typeof project.$inferSelect;
  clientName: string;
  termins: TerminDetail[];
  cashIns: CashInHistoryRow[];
};

export async function getProject(actor: Actor, id: string, database: DB = db): Promise<ProjectDetail> {
  assertRole(actor, "viewer");
  const [row] = await database
    .select({ project, clientName: client.name })
    .from(project)
    .innerJoin(client, eq(client.id, project.clientId))
    .where(eq(project.id, id));
  if (!row) throw new DomainError("not_found");
  const ts = await terminsOf(database, id);
  const paid = await paidByTermin(database, ts.map((t) => t.id));
  const today = todayJakarta();
  const cashIns = await database
    .select({
      id: cashIn.id, date: cashIn.date, amount: cashIn.amount, description: cashIn.description, terminId: cashIn.terminId,
    })
    .from(cashIn)
    .where(eq(cashIn.projectId, id))
    .orderBy(desc(cashIn.date), desc(cashIn.createdAt));
  return {
    project: row.project,
    clientName: row.clientName,
    termins: ts.map((t) => {
      const p = paid.get(t.id) ?? 0;
      return {
        id: t.id, seq: t.seq, label: t.label, amount: t.amount, dueDate: t.dueDate,
        paid: p, sisa: sisaTermin(t.amount, p), status: terminStatus({ amount: t.amount, dueDate: t.dueDate, paid: p }, today),
      };
    }),
    cashIns,
  };
}
