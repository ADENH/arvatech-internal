import { and, count, desc, eq, type SQL } from "drizzle-orm";
import { db, type DB, type Tx } from "@/db/client";
import { auditLog, user, type Role } from "@/db/schema";
import { assertRole, type Actor } from "@/lib/auth/actor";

export type AuditEntry = {
  userId: string | null;
  entity: string;
  entityId: string;
  action: "create" | "update" | "delete";
  before: unknown;
  after: unknown;
};

export type AuditRow = {
  id: string;
  at: Date;
  userId: string | null;
  userName: string | null;
  entity: string;
  entityId: string;
  action: "create" | "update" | "delete";
  before: unknown;
  after: unknown;
};

export const AUDIT_PAGE_SIZE = 50;

export async function recordAudit(tx: Tx, e: AuditEntry): Promise<void> {
  await tx.insert(auditLog).values({
    userId: e.userId,
    entity: e.entity,
    entityId: e.entityId,
    action: e.action,
    before: e.before ?? null,
    after: e.after ?? null,
  });
}

/**
 * Every mutating service goes through this: role check first (nothing is opened if it fails), then one
 * transaction in which `audit` writes rows bound to the actor. Throwing from `fn` rolls everything back.
 * Services take a trailing `database: DB = db` so tests can run against the test database.
 */
export async function withWrite<T>(
  actor: Actor,
  min: Role,
  fn: (tx: Tx, audit: (e: Omit<AuditEntry, "userId">) => Promise<void>) => Promise<T>,
  database: DB = db,
): Promise<T> {
  assertRole(actor, min);
  return database.transaction((tx) => fn(tx, (e) => recordAudit(tx, { ...e, userId: actor.id })));
}

export async function listAudit(
  actor: Actor,
  filter: { entity?: string; userId?: string; page: number },
  database: DB = db,
): Promise<{ rows: AuditRow[]; total: number }> {
  assertRole(actor, "admin");
  const conds: SQL[] = [];
  if (filter.entity) conds.push(eq(auditLog.entity, filter.entity));
  if (filter.userId) conds.push(eq(auditLog.userId, filter.userId));
  const where = conds.length ? and(...conds) : undefined;
  const page = Math.max(1, Math.floor(filter.page) || 1);

  const rows = await database
    .select({
      id: auditLog.id,
      at: auditLog.at,
      userId: auditLog.userId,
      userName: user.name,
      entity: auditLog.entity,
      entityId: auditLog.entityId,
      action: auditLog.action,
      before: auditLog.before,
      after: auditLog.after,
    })
    .from(auditLog)
    .leftJoin(user, eq(user.id, auditLog.userId))
    .where(where)
    .orderBy(desc(auditLog.at), desc(auditLog.id))
    .limit(AUDIT_PAGE_SIZE)
    .offset((page - 1) * AUDIT_PAGE_SIZE);
  const [{ total }] = await database.select({ total: count() }).from(auditLog).where(where);
  return { rows, total };
}

/** Distinct entity names present in the log, for the audit page's filter. */
export async function listAuditEntities(actor: Actor, database: DB = db): Promise<string[]> {
  assertRole(actor, "admin");
  const rows = await database.selectDistinct({ entity: auditLog.entity }).from(auditLog).orderBy(auditLog.entity);
  return rows.map((r) => r.entity);
}
