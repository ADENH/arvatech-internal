import { beforeEach, describe, expect, it } from "vitest";
import { eq, sum } from "drizzle-orm";
import { auditLog, cashIn, cashOut, category } from "@/db/schema";
import { todayJakarta } from "@/domain/dates";
import { summarizeTagihan, type TerminFact } from "@/domain/finance";
import {
  createCashIn, createCashOut, deleteCashIn, deleteCashOut, linkPayments, listCash, updateCashIn, updateCashOut,
  type CashInInput, type CashOutInput,
} from "@/services/cash";
import { categoryId, resetDb, seedProject, seedTermin, testDb } from "../helpers/db";
import { seedUser } from "../helpers/actors";

beforeEach(resetDb);

async function inInput(over: Partial<CashInInput> = {}): Promise<CashInInput> {
  return {
    date: "2026-03-10", amount: 1_000_000, categoryId: await categoryId("masuk", "Pembayaran Project"),
    description: "Bayar", projectId: null, terminId: null, ...over,
  };
}
async function outInput(over: Partial<CashOutInput> = {}): Promise<CashOutInput> {
  return {
    date: "2026-03-11", amount: 250_000, categoryId: await categoryId("keluar", "Domain"),
    description: "Domain", projectId: null, ...over,
  };
}

describe("cash in", () => {
  it("cash in with a keluar category is rejected", async () => {
    const editor = await seedUser("editor");
    const input = await inInput({ categoryId: await categoryId("keluar", "Gaji") });
    await expect(createCashIn(editor, input, testDb)).rejects.toMatchObject({ code: "invalid_input" });
    expect(await testDb.select().from(cashIn)).toHaveLength(0);
  });

  it("inactive category cannot be chosen for new rows", async () => {
    const editor = await seedUser("editor");
    const cid = await categoryId("masuk", "Maintenance");
    await testDb.update(category).set({ active: false }).where(eq(category.id, cid));
    await expect(createCashIn(editor, await inInput({ categoryId: cid }), testDb)).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("cash in linked to a termin gets that termin's project, and writes an audit row", async () => {
    const editor = await seedUser("editor");
    const p = await seedProject();
    const t = await seedTermin(p.id);
    const id = await createCashIn(editor, await inInput({ terminId: t.id }), testDb);
    const [row] = await testDb.select().from(cashIn).where(eq(cashIn.id, id));
    expect(row.projectId).toBe(p.id);
    expect(row.terminId).toBe(t.id);
    const audit = await testDb.select().from(auditLog).where(eq(auditLog.entityId, id));
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ entity: "cash_in", action: "create", userId: editor.id });
  });

  it("link rejects termin of another project", async () => {
    const editor = await seedUser("editor");
    const p1 = await seedProject({ name: "A" });
    const p2 = await seedProject({ name: "B" });
    const t = await seedTermin(p1.id);
    await expect(createCashIn(editor, await inInput({ terminId: t.id, projectId: p2.id }), testDb)).rejects.toMatchObject({
      code: "termin_project_mismatch",
    });
    const id = await createCashIn(editor, await inInput(), testDb);
    await expect(updateCashIn(editor, id, await inInput({ terminId: t.id, projectId: p2.id }), testDb)).rejects.toMatchObject({
      code: "termin_project_mismatch",
    });
    await expect(linkPayments(editor, [{ cashInId: id, terminId: t.id }], testDb)).resolves.toEqual({ updated: 1 });
  });

  it("unknown project or termin is invalid_input; validation errors carry fields", async () => {
    const editor = await seedUser("editor");
    await expect(createCashIn(editor, await inInput({ projectId: "nope" }), testDb)).rejects.toMatchObject({ code: "invalid_input" });
    await expect(createCashIn(editor, await inInput({ terminId: "nope" }), testDb)).rejects.toMatchObject({ code: "invalid_input" });
    const err = await createCashIn(editor, await inInput({ amount: 0, date: "2026-13-01" }), testDb).catch((e) => e);
    expect(err.code).toBe("invalid_input");
    expect(Object.keys(err.fields)).toEqual(expect.arrayContaining(["amount", "date"]));
  });

  it("update and delete write audit rows; missing id is not_found", async () => {
    const editor = await seedUser("editor");
    const id = await createCashIn(editor, await inInput(), testDb);
    await updateCashIn(editor, id, await inInput({ amount: 2_000_000 }), testDb);
    const [row] = await testDb.select().from(cashIn).where(eq(cashIn.id, id));
    expect(row.amount).toBe(2_000_000);
    await deleteCashIn(editor, id, testDb);
    expect(await testDb.select().from(cashIn)).toHaveLength(0);
    const audit = await testDb.select().from(auditLog).where(eq(auditLog.entityId, id));
    expect(audit.map((a) => a.action).sort()).toEqual(["create", "delete", "update"]);
    await expect(deleteCashIn(editor, id, testDb)).rejects.toMatchObject({ code: "not_found" });
    await expect(updateCashIn(editor, id, await inInput(), testDb)).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("cash out", () => {
  it("rejects masuk category; create/update/delete with audit", async () => {
    const editor = await seedUser("editor");
    await expect(createCashOut(editor, await outInput({ categoryId: await categoryId("masuk", "Maintenance") }), testDb)).rejects.toMatchObject({
      code: "invalid_input",
    });
    const p = await seedProject();
    const id = await createCashOut(editor, await outInput({ projectId: p.id }), testDb);
    await updateCashOut(editor, id, await outInput({ amount: 300_000 }), testDb);
    const [row] = await testDb.select().from(cashOut).where(eq(cashOut.id, id));
    expect(row.amount).toBe(300_000);
    expect(row.projectId).toBeNull();
    await deleteCashOut(editor, id, testDb);
    const audit = await testDb.select().from(auditLog).where(eq(auditLog.entityId, id));
    expect(audit.map((a) => a.action).sort()).toEqual(["create", "delete", "update"]);
    await expect(deleteCashOut(editor, id, testDb)).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("linkPayments", () => {
  it("links several rows atomically: one invalid id → nothing changes", async () => {
    const editor = await seedUser("editor");
    const p = await seedProject();
    const t = await seedTermin(p.id);
    const a = await createCashIn(editor, await inInput(), testDb);
    const b = await createCashIn(editor, await inInput({ amount: 500_000 }), testDb);
    await expect(
      linkPayments(editor, [{ cashInId: a, terminId: t.id }, { cashInId: "missing", terminId: t.id }], testDb),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      linkPayments(editor, [{ cashInId: a, terminId: t.id }, { cashInId: b, terminId: "missing" }], testDb),
    ).rejects.toMatchObject({ code: "invalid_input" });
    const rows = await testDb.select().from(cashIn);
    expect(rows.every((r) => r.terminId === null && r.projectId === null)).toBe(true);
    expect(await testDb.select().from(auditLog).where(eq(auditLog.entity, "cash_in"))).toHaveLength(2); // only the creates

    await expect(linkPayments(editor, [{ cashInId: a, terminId: t.id }, { cashInId: b, terminId: t.id }], testDb)).resolves.toEqual({ updated: 2 });
    const linked = await testDb.select().from(cashIn);
    expect(linked.every((r) => r.terminId === t.id && r.projectId === p.id)).toBe(true);
    expect(await testDb.select().from(auditLog).where(eq(auditLog.entity, "cash_in"))).toHaveLength(4);
  });

  it("unlinks with null, skips unchanged rows, and viewer is forbidden", async () => {
    const editor = await seedUser("editor");
    const viewer = await seedUser("viewer");
    const p = await seedProject();
    const t = await seedTermin(p.id);
    const a = await createCashIn(editor, await inInput({ terminId: t.id }), testDb);
    await expect(linkPayments(editor, [{ cashInId: a, terminId: t.id }], testDb)).resolves.toEqual({ updated: 0 });
    await expect(linkPayments(viewer, [{ cashInId: a, terminId: null }], testDb)).rejects.toMatchObject({ code: "forbidden" });
    await expect(linkPayments(editor, [{ cashInId: a, terminId: null }], testDb)).resolves.toEqual({ updated: 1 });
    const [row] = await testDb.select().from(cashIn).where(eq(cashIn.id, a));
    expect(row.terminId).toBeNull();
    expect(row.projectId).toBe(p.id); // the project association is kept
  });

  it("payment linked to a batal project is stored but excluded from piutang (via summarizeTagihan)", async () => {
    const editor = await seedUser("editor");
    const p = await seedProject({ status: "batal" });
    const t = await seedTermin(p.id, { amount: 5_000_000, dueDate: "2026-02-01" });
    const id = await createCashIn(editor, await inInput({ terminId: t.id, amount: 1_000_000 }), testDb);
    const [row] = await testDb.select().from(cashIn).where(eq(cashIn.id, id));
    expect(row.terminId).toBe(t.id);
    const [{ total }] = await testDb.select({ total: sum(cashIn.amount) }).from(cashIn).where(eq(cashIn.terminId, t.id));
    const fact: TerminFact = {
      terminId: t.id, projectId: p.id, projectStatus: p.status, amount: t.amount, dueDate: t.dueDate, paid: Number(total),
    };
    expect(fact.paid).toBe(1_000_000);
    expect(summarizeTagihan([fact], "2026-03-01")).toEqual({ piutang: 0, telat: 0, akanDitagih: 0 });
  });
});

describe("listCash", () => {
  it("viewer cannot create cash; listCash totals match rows", async () => {
    const viewer = await seedUser("viewer");
    const editor = await seedUser("editor");
    await expect(createCashIn(viewer, await inInput(), testDb)).rejects.toMatchObject({ code: "forbidden" });
    await expect(createCashOut(viewer, await outInput(), testDb)).rejects.toMatchObject({ code: "forbidden" });
    const p = await seedProject();
    await createCashIn(editor, await inInput({ amount: 1_000_000, projectId: p.id }), testDb);
    await createCashIn(editor, await inInput({ amount: 2_000_000, date: "2026-03-20" }), testDb);
    await createCashOut(editor, await outInput({ amount: 400_000 }), testDb);
    await createCashIn(editor, await inInput({ amount: 9_000_000, date: "2026-02-10" }), testDb);

    const march = await listCash(viewer, { month: "2026-03" }, testDb);
    expect(march.rows).toHaveLength(3);
    expect(march.totals).toEqual({ masuk: 3_000_000, keluar: 400_000 });
    expect(march.rows[0].date >= march.rows[1].date).toBe(true);
    const withProject = march.rows.find((r) => r.projectId === p.id);
    expect(withProject?.projectName).toBe(p.name);
    expect(withProject?.categoryName).toBe("Pembayaran Project");

    const onlyIn = await listCash(viewer, { month: "2026-03", kind: "masuk" }, testDb);
    expect(onlyIn.rows.every((r) => r.kind === "masuk")).toBe(true);
    expect(onlyIn.totals).toEqual({ masuk: 3_000_000, keluar: 0 });
    const byProject = await listCash(viewer, { month: "2026-03", projectId: p.id }, testDb);
    expect(byProject.totals).toEqual({ masuk: 1_000_000, keluar: 0 });
    const byCategory = await listCash(viewer, { month: "2026-03", categoryId: await categoryId("keluar", "Domain") }, testDb);
    expect(byCategory.rows.map((r) => [r.kind, r.categoryName])).toEqual([["keluar", "Domain"]]);
    expect(byCategory.totals).toEqual({ masuk: 0, keluar: 400_000 });
    const unlinked = await listCash(viewer, { month: "2026-03", unlinkedOnly: true }, testDb);
    expect(unlinked.rows.every((r) => r.kind === "masuk")).toBe(true);
    expect(unlinked.totals).toEqual({ masuk: 3_000_000, keluar: 0 }); // unlinked = no termin (project tag alone does not count)
  });

  it("allMonths spans every month", async () => {
    const editor = await seedUser("editor");
    await createCashIn(editor, await inInput({ date: "2026-01-05" }), testDb);
    await createCashIn(editor, await inInput({ date: "2026-12-05" }), testDb);
    const res = await listCash(editor, { allMonths: true, unlinkedOnly: true }, testDb);
    expect(res.rows).toHaveLength(2);
  });

  it("defaults to the current Jakarta month", async () => {
    const editor = await seedUser("editor");
    const today = todayJakarta();
    await createCashIn(editor, await inInput({ date: today, amount: 700_000 }), testDb);
    await createCashIn(editor, await inInput({ date: "2020-01-01", amount: 5 }), testDb);
    const res = await listCash(editor, {}, testDb);
    expect(res.totals.masuk).toBe(700_000);
  });
});
