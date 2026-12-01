import { beforeEach, describe, expect, it, vi } from "vitest";
import { auditLog } from "@/db/schema";
import { AuthError } from "@/lib/auth/actor";
import { listAudit, withWrite } from "@/services/audit";
import { resetDb, testDb } from "../helpers/db";
import { seedUser } from "../helpers/actors";

beforeEach(resetDb);

describe("withWrite", () => {
  it("writes the audit row in the same transaction on success", async () => {
    const editor = await seedUser("editor");
    const out = await withWrite(editor, "editor", async (_tx, audit) => {
      await audit({ entity: "project", entityId: "p1", action: "create", before: null, after: { a: 1 } });
      return 42;
    }, testDb);
    expect(out).toBe(42);
    const rows = await testDb.select().from(auditLog);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId: editor.id, entity: "project", entityId: "p1", action: "create", before: null, after: { a: 1 } });
  });

  it("rolls back the audit row when fn throws", async () => {
    const editor = await seedUser("editor");
    await expect(
      withWrite(editor, "editor", async (_tx, audit) => {
        await audit({ entity: "project", entityId: "p1", action: "update", before: null, after: null });
        throw new Error("boom");
      }, testDb),
    ).rejects.toThrow("boom");
    expect(await testDb.select().from(auditLog)).toHaveLength(0);
  });

  it("by viewer throws forbidden before opening a transaction", async () => {
    const viewer = await seedUser("viewer");
    const spy = vi.spyOn(testDb, "transaction");
    const fn = vi.fn();
    try {
      await expect(withWrite(viewer, "editor", fn, testDb)).rejects.toMatchObject({ code: "forbidden" });
      await expect(withWrite(viewer, "editor", fn, testDb)).rejects.toBeInstanceOf(AuthError);
      expect(spy).not.toHaveBeenCalled();
      expect(fn).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});

describe("listAudit", () => {
  it("by editor is forbidden", async () => {
    const editor = await seedUser("editor");
    await expect(listAudit(editor, { page: 1 }, testDb)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("returns newest first with user name, filters and paginates", async () => {
    const admin = await seedUser("admin", { name: "Ada Admin" });
    const other = await seedUser("editor");
    for (let i = 0; i < 52; i++) {
      await testDb.insert(auditLog).values({
        userId: i === 0 ? other.id : admin.id,
        at: new Date(Date.UTC(2026, 0, 1, 0, i)),
        entity: i % 2 ? "termin" : "project",
        entityId: String(i),
        action: "update",
      });
    }
    const p1 = await listAudit(admin, { page: 1 }, testDb);
    expect(p1.total).toBe(52);
    expect(p1.rows).toHaveLength(50);
    expect(p1.rows[0].entityId).toBe("51");
    expect(p1.rows[0].userName).toBe("Ada Admin");
    expect(p1.rows[0].at).toBeInstanceOf(Date);
    const p2 = await listAudit(admin, { page: 2 }, testDb);
    expect(p2.rows.map((r) => r.entityId)).toEqual(["1", "0"]);
    expect(p2.rows[1].userId).toBe(other.id);

    const byEntity = await listAudit(admin, { entity: "termin", page: 1 }, testDb);
    expect(byEntity.total).toBe(26);
    const byUser = await listAudit(admin, { userId: other.id, page: 1 }, testDb);
    expect(byUser.rows.map((r) => r.entityId)).toEqual(["0"]);
  });
});
