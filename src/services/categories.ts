import { and, eq, type SQL } from "drizzle-orm";
import { db, type DB, type Tx } from "@/db/client";
import { category, type CategoryKind } from "@/db/schema";
import { assertRole, type Actor } from "@/lib/auth/actor";
import { fieldErrors } from "@/lib/validation/project";
import {
  categoryPatchSchema, newCategorySchema, type CategoryPatch, type NewCategoryInput,
} from "@/lib/validation/admin";
import { withWrite } from "./audit";
import { DomainError } from "./errors";

export type { CategoryPatch, NewCategoryInput } from "@/lib/validation/admin";
export type CategoryRow = { id: string; kind: CategoryKind; name: string; active: boolean };

/** Read-only for every role (the Kas form needs it); there is deliberately no delete, only `active: false`. */
export async function listCategories(actor: Actor, kind?: CategoryKind, database: DB = db): Promise<CategoryRow[]> {
  assertRole(actor, "viewer");
  const where: SQL | undefined = kind ? eq(category.kind, kind) : undefined;
  return database.select().from(category).where(where).orderBy(category.kind, category.name);
}

async function nameTaken(tx: Tx, kind: CategoryKind, name: string, exceptId?: string) {
  const rows = await tx.select({ id: category.id }).from(category).where(and(eq(category.kind, kind), eq(category.name, name)));
  return rows.some((r) => r.id !== exceptId);
}

export async function createCategory(actor: Actor, input: NewCategoryInput, database: DB = db): Promise<string> {
  return withWrite(
    actor,
    "admin",
    async (tx, audit) => {
      const r = newCategorySchema.safeParse(input);
      if (!r.success) throw new DomainError("invalid_input", fieldErrors(r.error));
      if (await nameTaken(tx, r.data.kind, r.data.name)) throw new DomainError("category_exists");
      const [row] = await tx.insert(category).values(r.data).returning();
      await audit({ entity: "category", entityId: row.id, action: "create", before: null, after: row });
      return row.id;
    },
    database,
  );
}

export async function updateCategory(actor: Actor, id: string, patch: CategoryPatch, database: DB = db): Promise<void> {
  await withWrite(
    actor,
    "admin",
    async (tx, audit) => {
      const r = categoryPatchSchema.safeParse(patch);
      if (!r.success) throw new DomainError("invalid_input", fieldErrors(r.error));
      const [before] = await tx.select().from(category).where(eq(category.id, id)).for("update");
      if (!before) throw new DomainError("not_found");
      const next = { name: r.data.name ?? before.name, active: r.data.active ?? before.active };
      if (next.name === before.name && next.active === before.active) return;
      if (next.name !== before.name && (await nameTaken(tx, before.kind, next.name, id))) {
        throw new DomainError("category_exists");
      }
      let after;
      try {
        [after] = await tx.update(category).set(next).where(eq(category.id, id)).returning();
      } catch (e) {
        // A concurrent rename onto the same name loses to the unique(kind, name) constraint.
        if ((e as { code?: string; cause?: { code?: string } }).code === "23505" || (e as { cause?: { code?: string } }).cause?.code === "23505") {
          throw new DomainError("category_exists");
        }
        throw e;
      }
      await audit({ entity: "category", entityId: id, action: "update", before, after });
    },
    database,
  );
}
