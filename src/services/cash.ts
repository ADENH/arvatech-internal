import { and, desc, eq, gte, inArray, lt, sql, type SQL } from "drizzle-orm";
import { db, type DB, type Tx } from "@/db/client";
import { cashIn, cashOut, category, project, termin, type CategoryKind } from "@/db/schema";
import { todayJakarta, monthKey } from "@/domain/dates";
import { assertRole, type Actor } from "@/lib/auth/actor";
import {
  cashInSchema, cashOutSchema, linksSchema,
  type CashInInput, type CashOutInput,
} from "@/lib/validation/cash";
import { fieldErrors } from "@/lib/validation/project";
import { withWrite } from "./audit";
import { DomainError } from "./errors";

export type { CashInInput, CashOutInput } from "@/lib/validation/cash";

function parse<T>(schema: { safeParse(v: unknown): { success: true; data: T } | { success: false; error: import("zod").ZodError } }, v: unknown): T {
  const r = schema.safeParse(v);
  if (!r.success) throw new DomainError("invalid_input", fieldErrors(r.error));
  return r.data;
}

/** The category must exist, have the right kind, and (unless it is the row's current one) be active. */
async function assertCategory(tx: Tx, id: string, kind: CategoryKind, currentId?: string) {
  const [c] = await tx.select().from(category).where(eq(category.id, id));
  if (!c || c.kind !== kind || (!c.active && id !== currentId)) {
    throw new DomainError("invalid_input", { categoryId: "Kategori tidak valid" });
  }
}

async function assertProject(tx: Tx, id: string) {
  const [p] = await tx.select({ id: project.id }).from(project).where(eq(project.id, id));
  if (!p) throw new DomainError("invalid_input", { projectId: "Project tidak ditemukan" });
}

/** Resolve the project a cash in belongs to: a termin pins it; an explicit different project is a mismatch. */
async function resolveProject(tx: Tx, projectId: string | null, terminId: string | null): Promise<string | null> {
  if (terminId) {
    const [t] = await tx.select({ projectId: termin.projectId }).from(termin).where(eq(termin.id, terminId));
    if (!t) throw new DomainError("invalid_input", { terminId: "Termin tidak ditemukan" });
    if (projectId && projectId !== t.projectId) throw new DomainError("termin_project_mismatch");
    return t.projectId;
  }
  if (projectId) await assertProject(tx, projectId);
  return projectId;
}

export async function createCashIn(actor: Actor, input: CashInInput, database: DB = db): Promise<string> {
  return withWrite(
    actor,
    "editor",
    async (tx, audit) => {
      const data = parse(cashInSchema, input);
      await assertCategory(tx, data.categoryId, "masuk");
      const projectId = await resolveProject(tx, data.projectId, data.terminId);
      const [row] = await tx.insert(cashIn).values({ ...data, projectId }).returning();
      await audit({ entity: "cash_in", entityId: row.id, action: "create", before: null, after: row });
      return row.id;
    },
    database,
  );
}

export async function updateCashIn(actor: Actor, id: string, input: CashInInput, database: DB = db): Promise<void> {
  await withWrite(
    actor,
    "editor",
    async (tx, audit) => {
      const data = parse(cashInSchema, input);
      const [before] = await tx.select().from(cashIn).where(eq(cashIn.id, id));
      if (!before) throw new DomainError("not_found");
      await assertCategory(tx, data.categoryId, "masuk", before.categoryId);
      const projectId = await resolveProject(tx, data.projectId, data.terminId);
      const [after] = await tx.update(cashIn).set({ ...data, projectId }).where(eq(cashIn.id, id)).returning();
      await audit({ entity: "cash_in", entityId: id, action: "update", before, after });
    },
    database,
  );
}

export async function deleteCashIn(actor: Actor, id: string, database: DB = db): Promise<void> {
  await withWrite(
    actor,
    "editor",
    async (tx, audit) => {
      const [before] = await tx.select().from(cashIn).where(eq(cashIn.id, id));
      if (!before) throw new DomainError("not_found");
      await tx.delete(cashIn).where(eq(cashIn.id, id));
      await audit({ entity: "cash_in", entityId: id, action: "delete", before, after: null });
    },
    database,
  );
}

export async function createCashOut(actor: Actor, input: CashOutInput, database: DB = db): Promise<string> {
  return withWrite(
    actor,
    "editor",
    async (tx, audit) => {
      const data = parse(cashOutSchema, input);
      await assertCategory(tx, data.categoryId, "keluar");
      if (data.projectId) await assertProject(tx, data.projectId);
      const [row] = await tx.insert(cashOut).values(data).returning();
      await audit({ entity: "cash_out", entityId: row.id, action: "create", before: null, after: row });
      return row.id;
    },
    database,
  );
}

export async function updateCashOut(actor: Actor, id: string, input: CashOutInput, database: DB = db): Promise<void> {
  await withWrite(
    actor,
    "editor",
    async (tx, audit) => {
      const data = parse(cashOutSchema, input);
      const [before] = await tx.select().from(cashOut).where(eq(cashOut.id, id));
      if (!before) throw new DomainError("not_found");
      await assertCategory(tx, data.categoryId, "keluar", before.categoryId);
      if (data.projectId) await assertProject(tx, data.projectId);
      const [after] = await tx.update(cashOut).set(data).where(eq(cashOut.id, id)).returning();
      await audit({ entity: "cash_out", entityId: id, action: "update", before, after });
    },
    database,
  );
}

export async function deleteCashOut(actor: Actor, id: string, database: DB = db): Promise<void> {
  await withWrite(
    actor,
    "editor",
    async (tx, audit) => {
      const [before] = await tx.select().from(cashOut).where(eq(cashOut.id, id));
      if (!before) throw new DomainError("not_found");
      await tx.delete(cashOut).where(eq(cashOut.id, id));
      await audit({ entity: "cash_out", entityId: id, action: "delete", before, after: null });
    },
    database,
  );
}

/** Link (or unlink with `null`) many cash-in rows to termins in one transaction; returns the count actually changed. */
export async function linkPayments(
  actor: Actor,
  links: { cashInId: string; terminId: string | null }[],
  database: DB = db,
): Promise<{ updated: number }> {
  return withWrite(
    actor,
    "editor",
    async (tx, audit) => {
      const data = parse(linksSchema, links);
      if (new Set(data.map((l) => l.cashInId)).size !== data.length) {
        throw new DomainError("invalid_input", { links: "Pembayaran duplikat" });
      }
      if (!data.length) return { updated: 0 };
      const rows = await tx.select().from(cashIn).where(inArray(cashIn.id, data.map((l) => l.cashInId)));
      const byId = new Map(rows.map((r) => [r.id, r]));
      if (byId.size !== data.length) throw new DomainError("not_found");
      let updated = 0;
      for (const [i, l] of data.entries()) {
        const before = byId.get(l.cashInId)!;
        let projectId: string | null = before.projectId; // unlinking keeps the project association
        if (l.terminId) {
          const [t] = await tx.select({ projectId: termin.projectId }).from(termin).where(eq(termin.id, l.terminId));
          if (!t) throw new DomainError("invalid_input", { [`links.${i}.terminId`]: "Termin tidak ditemukan" });
          if (before.projectId && before.projectId !== t.projectId) throw new DomainError("termin_project_mismatch");
          projectId = t.projectId;
        }
        if (l.terminId === before.terminId && projectId === before.projectId) continue;
        const [after] = await tx.update(cashIn).set({ terminId: l.terminId, projectId }).where(eq(cashIn.id, before.id)).returning();
        await audit({ entity: "cash_in", entityId: before.id, action: "update", before, after });
        updated++;
      }
      return { updated };
    },
    database,
  );
}

export type CashRow = {
  kind: CategoryKind;
  id: string;
  date: string;
  amount: number;
  categoryId: string;
  categoryName: string;
  description: string;
  projectId: string | null;
  projectName: string | null;
  terminId: string | null;
  terminLabel: string | null;
};
export type CashFilter = { month?: string; kind?: CategoryKind; categoryId?: string; projectId?: string; unlinkedOnly?: boolean; allMonths?: boolean };

export async function listCash(
  actor: Actor,
  filter: CashFilter = {},
  database: DB = db,
): Promise<{ rows: CashRow[]; totals: { masuk: number; keluar: number } }> {
  assertRole(actor, "viewer");
  const month = filter.month ?? monthKey(todayJakarta());
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new DomainError("invalid_input", { month: "Bulan tidak valid" });

  const [y, m] = month.split("-").map(Number);
  const nextMonth = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  const out: CashRow[] = [];
  if (filter.kind !== "keluar") {
    const conds: SQL[] = filter.allMonths ? [] : [gte(cashIn.date, `${month}-01`), lt(cashIn.date, nextMonth)];
    if (filter.categoryId) conds.push(eq(cashIn.categoryId, filter.categoryId));
    if (filter.projectId) conds.push(eq(cashIn.projectId, filter.projectId));
    if (filter.unlinkedOnly) conds.push(sql`${cashIn.terminId} is null`);
    const rows = await database
      .select({
        id: cashIn.id, date: cashIn.date, amount: cashIn.amount, categoryId: cashIn.categoryId, categoryName: category.name,
        description: cashIn.description, projectId: cashIn.projectId, projectName: project.name,
        terminId: cashIn.terminId, terminLabel: termin.label, createdAt: cashIn.createdAt,
      })
      .from(cashIn)
      .innerJoin(category, eq(category.id, cashIn.categoryId))
      .leftJoin(project, eq(project.id, cashIn.projectId))
      .leftJoin(termin, eq(termin.id, cashIn.terminId))
      .where(and(...conds))
      .orderBy(desc(cashIn.date), desc(cashIn.createdAt));
    out.push(...rows.map(({ createdAt, ...r }) => ({ ...r, kind: "masuk" as const, _at: createdAt })));
  }
  if (filter.kind !== "masuk" && !filter.unlinkedOnly) {
    const conds: SQL[] = filter.allMonths ? [] : [gte(cashOut.date, `${month}-01`), lt(cashOut.date, nextMonth)];
    if (filter.categoryId) conds.push(eq(cashOut.categoryId, filter.categoryId));
    if (filter.projectId) conds.push(eq(cashOut.projectId, filter.projectId));
    const rows = await database
      .select({
        id: cashOut.id, date: cashOut.date, amount: cashOut.amount, categoryId: cashOut.categoryId, categoryName: category.name,
        description: cashOut.description, projectId: cashOut.projectId, projectName: project.name, createdAt: cashOut.createdAt,
      })
      .from(cashOut)
      .innerJoin(category, eq(category.id, cashOut.categoryId))
      .leftJoin(project, eq(project.id, cashOut.projectId))
      .where(and(...conds))
      .orderBy(desc(cashOut.date), desc(cashOut.createdAt));
    out.push(...rows.map(({ createdAt, ...r }) => ({ ...r, kind: "keluar" as const, terminId: null, terminLabel: null, _at: createdAt })));
  }
  const sorted = (out as (CashRow & { _at: Date })[]).sort(
    (a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b._at.getTime() - a._at.getTime()),
  );
  const totals = { masuk: 0, keluar: 0 };
  for (const r of sorted) totals[r.kind] += r.amount;
  return {
    rows: sorted.map((r) => {
      const { _at, ...rest } = r;
      void _at;
      return rest;
    }),
    totals,
  };
}

/** Termins of non-batal projects with what is left to pay, for the link selects. */
export async function listLinkableTermins(
  actor: Actor,
  database: DB = db,
): Promise<{ id: string; projectId: string; projectName: string; label: string; sisa: number }[]> {
  assertRole(actor, "viewer");
  const rows = await database
    .select({
      id: termin.id, projectId: termin.projectId, projectName: project.name, label: termin.label, seq: termin.seq,
      amount: termin.amount,
      paid: sql<string>`coalesce((select sum(${cashIn.amount}) from ${cashIn} where ${cashIn.terminId} = ${termin.id}), 0)`,
    })
    .from(termin)
    .innerJoin(project, eq(project.id, termin.projectId))
    .where(sql`${project.status} <> 'batal'`)
    .orderBy(project.name, termin.seq);
  return rows.map((r) => ({
    id: r.id, projectId: r.projectId, projectName: r.projectName, label: r.label,
    sisa: Math.max(0, r.amount - Number(r.paid)),
  }));
}

export async function listCategories(
  actor: Actor,
  database: DB = db,
): Promise<{ id: string; kind: CategoryKind; name: string; active: boolean }[]> {
  assertRole(actor, "viewer");
  return database.select().from(category).orderBy(category.kind, category.name);
}
