import { and, asc, eq } from "drizzle-orm";
import { db, type DB } from "@/db/client";
import { session, user, type Role } from "@/db/schema";
import { assertRole, type Actor } from "@/lib/auth/actor";
import { createUserRecord } from "@/lib/auth/user-record";
import { fieldErrors } from "@/lib/validation/project";
import { newUserSchema, userPatchSchema, type NewUserInput, type UserPatch } from "@/lib/validation/admin";
import { withWrite } from "./audit";
import { DomainError } from "./errors";

export { resetTotp } from "./totp";
export type { NewUserInput, UserPatch } from "@/lib/validation/admin";

const RANK: Record<Role, number> = { viewer: 0, editor: 1, admin: 2 };

export type UserSummary = {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  totpEnabled: boolean;
};

/** Only these columns ever reach audit rows and callers; TOTP secrets never do. */
const pick = (u: typeof user.$inferSelect) => ({ id: u.id, email: u.email, name: u.name, role: u.role, active: u.active });

export async function listUsers(actor: Actor, database: DB = db): Promise<UserSummary[]> {
  assertRole(actor, "admin");
  const rows = await database.select().from(user).orderBy(asc(user.name), asc(user.email));
  return rows.map((u) => ({ ...pick(u), totpEnabled: u.totpEnabledAt !== null }));
}

export async function createUser(actor: Actor, input: NewUserInput, database: DB = db): Promise<string> {
  return withWrite(
    actor,
    "admin",
    async (tx, audit) => {
      const r = newUserSchema.safeParse(input);
      if (!r.success) throw new DomainError("invalid_input", fieldErrors(r.error));
      let id: string;
      try {
        id = await createUserRecord(tx as unknown as DB, r.data);
      } catch (e) {
        if (e instanceof Error && e.message === "duplicate_email") throw new DomainError("email_taken");
        throw e;
      }
      const [row] = await tx.select().from(user).where(eq(user.id, id));
      await audit({ entity: "user", entityId: id, action: "create", before: null, after: pick(row) });
      return id;
    },
    database,
  );
}

/**
 * Change a user's name, role or active flag. The change is refused (`last_admin`) if it would leave no
 * active admin. Active admins are locked in id order before the count, so concurrent demotions serialise
 * (the second one re-reads the committed state). Deactivating or lowering a role deletes the user's
 * sessions in the same transaction, so a stale session cannot keep acting with the old privileges.
 */
export async function updateUser(actor: Actor, id: string, patch: UserPatch, database: DB = db): Promise<void> {
  await withWrite(
    actor,
    "admin",
    async (tx, audit) => {
      const r = userPatchSchema.safeParse(patch);
      if (!r.success) throw new DomainError("invalid_input", fieldErrors(r.error));
      const data = r.data;

      const admins = await tx
        .select({ id: user.id })
        .from(user)
        .where(and(eq(user.role, "admin"), eq(user.active, true)))
        .orderBy(asc(user.id))
        .for("update");
      const [before] = await tx.select().from(user).where(eq(user.id, id)).for("update");
      if (!before) throw new DomainError("not_found");

      const next = {
        name: data.name ?? before.name,
        role: data.role ?? before.role,
        active: data.active ?? before.active,
      };
      if (next.name === before.name && next.role === before.role && next.active === before.active) return;

      const wasActiveAdmin = before.role === "admin" && before.active;
      const stillActiveAdmin = next.role === "admin" && next.active;
      if (wasActiveAdmin && !stillActiveAdmin && admins.length <= 1) throw new DomainError("last_admin");

      const [after] = await tx.update(user).set(next).where(eq(user.id, id)).returning();
      if ((before.active && !next.active) || RANK[next.role] < RANK[before.role]) {
        await tx.delete(session).where(eq(session.userId, id));
      }
      await audit({ entity: "user", entityId: id, action: "update", before: pick(before), after: pick(after) });
    },
    database,
  );
}
