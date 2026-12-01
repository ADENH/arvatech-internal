import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { auditLog, cashOut, category, setting } from "@/db/schema";
import { AuthError } from "@/lib/auth/actor";
import * as categoryService from "@/services/categories";
import { createCategory, listCategories, updateCategory } from "@/services/categories";
import { DomainError } from "@/services/errors";
import { getSettings, updateSettings } from "@/services/settings";
import { categoryId, resetDb, testDb } from "../helpers/db";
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

describe("settings", () => {
  it("editor cannot update settings", async () => {
    const editor = await seedUser("editor");
    expect(await errorOf(updateSettings(editor, { saldoAwal: 5 }, testDb))).toBeInstanceOf(AuthError);
    expect(await errorOf(getSettings(editor, testDb))).toBeInstanceOf(AuthError);
  });

  it("admin updates settings and each change is audited", async () => {
    const admin = await seedUser("admin");
    await updateSettings(admin, { dataLengkapSejak: "2026-03-01", saldoAwal: -1000 }, testDb);
    const s = await getSettings(admin, testDb);
    expect(s).toMatchObject({ dataLengkapSejak: "2026-03-01", saldoAwal: -1000, importLocked: false });
    const audits = await testDb.select().from(auditLog).where(eq(auditLog.entity, "setting"));
    expect(audits).toHaveLength(1);
    expect(audits[0].action).toBe("update");
    await updateSettings(admin, { saldoAwal: null }, testDb);
    expect((await getSettings(admin, testDb)).saldoAwal).toBeNull();
  });

  it("validates date and saldoAwal", async () => {
    const admin = await seedUser("admin");
    const e1 = (await errorOf(updateSettings(admin, { dataLengkapSejak: "2026-02-31" }, testDb))) as DomainError;
    expect(e1.code).toBe("invalid_input");
    expect(e1.fields).toHaveProperty("dataLengkapSejak");
    const e2 = (await errorOf(updateSettings(admin, { saldoAwal: 1.5 }, testDb))) as DomainError;
    expect(e2.code).toBe("invalid_input");
    expect(e2.fields).toHaveProperty("saldoAwal");
  });

  it("importLocked cannot be turned back off", async () => {
    const admin = await seedUser("admin");
    await updateSettings(admin, { importLocked: true }, testDb);
    expect((await getSettings(admin, testDb)).importLocked).toBe(true);
    const e = (await errorOf(updateSettings(admin, { importLocked: false }, testDb))) as DomainError;
    expect(e.code).toBe("import_locked");
    expect((await getSettings(admin, testDb)).importLocked).toBe(true);
    // keeping it true while changing something else is fine
    await updateSettings(admin, { importLocked: true, saldoAwal: 7 }, testDb);
    expect((await getSettings(admin, testDb)).saldoAwal).toBe(7);
  });

  it("an empty update changes and audits nothing", async () => {
    const admin = await seedUser("admin");
    await updateSettings(admin, {}, testDb);
    expect(await testDb.select().from(auditLog)).toHaveLength(0);
    expect(await testDb.select().from(setting)).toHaveLength(1);
  });
});

describe("categories", () => {
  it("lists for viewers, writes only for admin", async () => {
    const viewer = await seedUser("viewer");
    const editor = await seedUser("editor");
    expect((await listCategories(viewer, undefined, testDb)).length).toBeGreaterThan(0);
    expect((await listCategories(viewer, "masuk", testDb)).every((c) => c.kind === "masuk")).toBe(true);
    expect(await errorOf(createCategory(editor, { kind: "keluar", name: "Baru" }, testDb))).toBeInstanceOf(AuthError);
  });

  it("creates with audit, trims, and rejects duplicates per kind", async () => {
    const admin = await seedUser("admin");
    const id = await createCategory(admin, { kind: "keluar", name: "  Listrik " }, testDb);
    const [c] = await testDb.select().from(category).where(eq(category.id, id));
    expect(c).toMatchObject({ kind: "keluar", name: "Listrik", active: true });
    expect(await testDb.select().from(auditLog).where(eq(auditLog.entityId, id))).toHaveLength(1);
    const dup = (await errorOf(createCategory(admin, { kind: "keluar", name: "Listrik" }, testDb))) as DomainError;
    expect(dup.code).toBe("category_exists");
    await createCategory(admin, { kind: "masuk", name: "Listrik" }, testDb); // other kind is fine
    const bad = (await errorOf(createCategory(admin, { kind: "keluar", name: "" }, testDb))) as DomainError;
    expect(bad.code).toBe("invalid_input");
    const long = (await errorOf(createCategory(admin, { kind: "keluar", name: "x".repeat(61) }, testDb))) as DomainError;
    expect(long.code).toBe("invalid_input");
  });

  it("renaming to an existing name is category_exists", async () => {
    const admin = await seedUser("admin");
    const id = await categoryId("keluar", "Gaji");
    const e = (await errorOf(updateCategory(admin, id, { name: "Domain" }, testDb))) as DomainError;
    expect(e.code).toBe("category_exists");
    await updateCategory(admin, id, { name: "Gaji Karyawan" }, testDb);
    const [c] = await testDb.select().from(category).where(eq(category.id, id));
    expect(c.name).toBe("Gaji Karyawan");
  });

  it("category with existing rows can be deactivated, not deleted", async () => {
    const admin = await seedUser("admin");
    const id = await categoryId("keluar", "Gaji");
    await testDb.insert(cashOut).values({ date: "2026-01-05", amount: 1000, categoryId: id, description: "" });
    await updateCategory(admin, id, { active: false }, testDb);
    const [c] = await testDb.select().from(category).where(eq(category.id, id));
    expect(c.active).toBe(false);
    expect(Object.keys(categoryService).some((k) => /delete|remove/i.test(k))).toBe(false);
    expect(await testDb.select().from(cashOut).where(eq(cashOut.categoryId, id))).toHaveLength(1);
    const audits = await testDb.select().from(auditLog).where(eq(auditLog.entityId, id));
    expect(audits[0]).toMatchObject({ entity: "category", action: "update" });
  });

  it("unknown category is not_found", async () => {
    const admin = await seedUser("admin");
    const e = (await errorOf(updateCategory(admin, "nope", { active: false }, testDb))) as DomainError;
    expect(e.code).toBe("not_found");
  });
});
