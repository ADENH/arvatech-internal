import { beforeEach, describe, expect, test } from "vitest";
import { category, client, setting, termin, project } from "@/db/schema";
import { eq } from "drizzle-orm";
import { seedDefaults } from "@/db/seed-defaults";
import { resetDb, seedProject, seedTermin, testDb } from "../helpers/db";

// drizzle wraps driver errors; the Postgres error (with SQLSTATE) is on `cause`.
async function pgCode(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; cause?: { code?: string } };
    return err.cause?.code ?? err.code;
  }
  return undefined;
}

describe("schema", () => {
  beforeEach(async () => {
    await resetDb();
  });

  test("seedDefaults creates categories, internal client and settings", async () => {
    await resetDb();
    const cats = await testDb.select().from(category);
    expect(cats.filter((c) => c.kind === "keluar").map((c) => c.name)).toEqual(
      expect.arrayContaining(["Gaji", "Server & Hosting", "Domain", "Tools/Langganan", "Operasional", "Pajak", "Lain-lain"]),
    );
    expect(cats.filter((c) => c.kind === "masuk").map((c) => c.name)).toEqual(
      expect.arrayContaining(["Pembayaran Project", "Maintenance", "Lain-lain"]),
    );
    const [s] = await testDb.select().from(setting);
    expect(s).toMatchObject({ dataLengkapSejak: "2026-01-01", saldoAwal: null, importLocked: false });
    expect((await testDb.select().from(client)).find((c) => c.isInternal)?.name).toBe("Internal (Arvatech)");
  });

  test("seedDefaults is idempotent", async () => {
    await resetDb();
    await seedDefaults(testDb);
    expect((await testDb.select().from(category)).length).toBe(10);
    expect((await testDb.select().from(client)).length).toBe(1);
    expect((await testDb.select().from(setting)).length).toBe(1);
  });

  test("termin due date is required and amount must be positive", async () => {
    const p = await seedProject();
    // amount 0 violates the check constraint (23514)
    expect(await pgCode(testDb.insert(termin).values({ projectId: p.id, seq: 1, label: "DP", amount: 0, dueDate: "2026-02-01" }))).toBe("23514");
    // missing dueDate violates NOT NULL (23502)
    expect(
      await pgCode(
        testDb.insert(termin).values({ projectId: p.id, seq: 1, label: "DP", amount: 1000 } as unknown as typeof termin.$inferInsert),
      ),
    ).toBe("23502");
    // a valid one succeeds
    const t = await seedTermin(p.id);
    expect(t).toMatchObject({ projectId: p.id, seq: 1, dueDate: "2026-02-01" });
    expect(typeof t.amount).toBe("number");
  });

  test("project with termin cannot be hard-deleted (restrict)", async () => {
    const p = await seedProject();
    await seedTermin(p.id);
    // foreign_key_violation (23503)
    expect(await pgCode(testDb.delete(project).where(eq(project.id, p.id)))).toBe("23503");
    expect(await testDb.select().from(project).where(eq(project.id, p.id))).toHaveLength(1);
  });
});
