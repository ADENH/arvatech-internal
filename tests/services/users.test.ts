import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { auditLog, session, user } from "@/db/schema";
import { AuthError } from "@/lib/auth/actor";
import { DomainError } from "@/services/errors";
import { createUser, listUsers, updateUser } from "@/services/users";
import { resetDb, testDb } from "../helpers/db";
import { seedUser } from "../helpers/actors";

beforeEach(resetDb);

async function errorOf(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error("expected rejection");
}

describe("users", () => {
  it("only admin can manage users", async () => {
    const editor = await seedUser("editor");
    const viewer = await seedUser("viewer");
    for (const a of [editor, viewer]) {
      expect(await errorOf(listUsers(a, testDb))).toBeInstanceOf(AuthError);
      expect(await errorOf(createUser(a, { email: "x@example.test", name: "X", role: "viewer" }, testDb))).toBeInstanceOf(AuthError);
      expect(await errorOf(updateUser(a, editor.id, { role: "admin" }, testDb))).toBeInstanceOf(AuthError);
    }
    const admin = await seedUser("admin");
    expect((await listUsers(admin, testDb)).length).toBe(3);
  });

  it("creates a user with audit; validates input and duplicates", async () => {
    const admin = await seedUser("admin");
    const id = await createUser(admin, { email: " New@Example.test ", name: "Baru", role: "editor" }, testDb);
    const [u] = await testDb.select().from(user).where(eq(user.id, id));
    expect(u).toMatchObject({ email: "new@example.test", role: "editor", active: true });
    const audits = await testDb.select().from(auditLog).where(eq(auditLog.entityId, id));
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ entity: "user", action: "create", userId: admin.id });

    const bad = (await errorOf(createUser(admin, { email: "nope", name: "", role: "editor" }, testDb))) as DomainError;
    expect(bad.code).toBe("invalid_input");
    expect(Object.keys(bad.fields ?? {})).toEqual(expect.arrayContaining(["email", "name"]));
    const dup = (await errorOf(createUser(admin, { email: "NEW@example.test", name: "Lagi", role: "viewer" }, testDb))) as DomainError;
    expect(dup.code).toBe("email_taken");
  });

  it("last active admin cannot demote or deactivate self", async () => {
    const admin = await seedUser("admin");
    await seedUser("editor");
    const demote = (await errorOf(updateUser(admin, admin.id, { role: "editor" }, testDb))) as DomainError;
    expect(demote.code).toBe("last_admin");
    const deactivate = (await errorOf(updateUser(admin, admin.id, { active: false }, testDb))) as DomainError;
    expect(deactivate.code).toBe("last_admin");
    const [u] = await testDb.select().from(user).where(eq(user.id, admin.id));
    expect(u).toMatchObject({ role: "admin", active: true });
  });

  it("an inactive admin does not count as an admin", async () => {
    const admin = await seedUser("admin");
    await seedUser("admin", { active: false });
    const e = (await errorOf(updateUser(admin, admin.id, { role: "viewer" }, testDb))) as DomainError;
    expect(e.code).toBe("last_admin");
  });

  it("second admin makes demotion possible", async () => {
    const a1 = await seedUser("admin");
    const a2 = await seedUser("admin");
    await updateUser(a1, a1.id, { role: "editor" }, testDb);
    const [u] = await testDb.select().from(user).where(eq(user.id, a1.id));
    expect(u.role).toBe("editor");
    // a2 is now the last admin
    const e = (await errorOf(updateUser(a2, a2.id, { active: false }, testDb))) as DomainError;
    expect(e.code).toBe("last_admin");
  });

  it("two concurrent demotions of the last two admins leave at least one admin", async () => {
    const a1 = await seedUser("admin");
    const a2 = await seedUser("admin");
    const results = await Promise.allSettled([
      updateUser(a1, a1.id, { role: "viewer" }, testDb),
      updateUser(a2, a2.id, { role: "viewer" }, testDb),
    ]);
    const admins = await testDb.select().from(user).where(eq(user.role, "admin"));
    expect(admins.length).toBeGreaterThanOrEqual(1);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect((rejected.reason as DomainError).code).toBe("last_admin");
  });

  it("deactivating a user deletes their sessions", async () => {
    const admin = await seedUser("admin");
    const target = await seedUser("editor");
    await updateUser(admin, target.id, { active: false }, testDb);
    expect(await testDb.select().from(session).where(eq(session.userId, target.id))).toHaveLength(0);
    expect(await testDb.select().from(session).where(eq(session.userId, admin.id))).toHaveLength(1);
    const [u] = await testDb.select().from(user).where(eq(user.id, target.id));
    expect(u.active).toBe(false);
  });

  it("lowering a role deletes sessions; renaming or raising does not", async () => {
    const admin = await seedUser("admin");
    const target = await seedUser("editor");
    await updateUser(admin, target.id, { name: "Nama Baru" }, testDb);
    await updateUser(admin, target.id, { role: "admin" }, testDb);
    expect(await testDb.select().from(session).where(eq(session.userId, target.id))).toHaveLength(1);
    await updateUser(admin, target.id, { role: "viewer" }, testDb);
    expect(await testDb.select().from(session).where(eq(session.userId, target.id))).toHaveLength(0);
  });

  it("audits updates with before and after; unknown user is not_found", async () => {
    const admin = await seedUser("admin");
    const target = await seedUser("viewer");
    await updateUser(admin, target.id, { role: "editor" }, testDb);
    const [a] = await testDb.select().from(auditLog).where(eq(auditLog.entityId, target.id));
    expect(a).toMatchObject({ entity: "user", action: "update" });
    expect((a.before as { role: string }).role).toBe("viewer");
    expect((a.after as { role: string }).role).toBe("editor");
    expect(JSON.stringify(a)).not.toContain("totpSecret");
    const e = (await errorOf(updateUser(admin, "nope", { name: "X" }, testDb))) as DomainError;
    expect(e.code).toBe("not_found");
  });

  it("rejects an invalid role or name", async () => {
    const admin = await seedUser("admin");
    const target = await seedUser("viewer");
    const e = (await errorOf(updateUser(admin, target.id, { role: "root" as never, name: "" }, testDb))) as DomainError;
    expect(e.code).toBe("invalid_input");
  });
});
