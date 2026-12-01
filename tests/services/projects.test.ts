import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { auditLog, cashIn, client, project, termin } from "@/db/schema";
import { INTERNAL_CLIENT_NAME } from "@/db/seed-defaults";
import {
  createProject, deleteProject, getProject, listProjects, schemeWarning, updateProject,
  type ProjectInput, type TerminInput,
} from "@/services/projects";
import { categoryId, resetDb, seedProject, seedTermin, testDb } from "../helpers/db";
import { seedUser } from "../helpers/actors";

beforeEach(resetDb);

async function baseInput(over: Partial<ProjectInput> = {}): Promise<ProjectInput> {
  const [c] = await testDb.select().from(client).where(eq(client.name, INTERNAL_CLIENT_NAME));
  return {
    clientId: c.id, name: "Situs Web", jenis: "proyek", status: "berjalan", progress: 10,
    startDate: "2026-01-01", targetDate: "2026-06-01", contractValue: 10_000_000,
    paymentScheme: "termin", notionUrl: null, notes: "", ...over,
  };
}
const T2: TerminInput[] = [
  { label: "DP", amount: 4_000_000, dueDate: "2026-01-10" },
  { label: "Pelunasan", amount: 6_000_000, dueDate: "2026-05-10" },
];

async function pay(projectId: string, terminId: string, amount: number) {
  await testDb.insert(cashIn).values({
    date: "2026-01-15", amount, categoryId: await categoryId("masuk", "Pembayaran Project"), projectId, terminId,
  });
}

describe("createProject", () => {
  it("viewer cannot create (forbidden); editor can and an audit row is written", async () => {
    const viewer = await seedUser("viewer");
    const editor = await seedUser("editor");
    const input = await baseInput();
    await expect(createProject(viewer, input, T2, testDb)).rejects.toMatchObject({ code: "forbidden" });
    const id = await createProject(editor, input, T2, testDb);
    const audit = await testDb.select().from(auditLog).where(eq(auditLog.entityId, id));
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ entity: "project", action: "create", userId: editor.id });
  });

  it("stores termins with seq 1..N", async () => {
    const editor = await seedUser("editor");
    const id = await createProject(editor, await baseInput(), T2, testDb);
    const rows = await testDb.select().from(termin).where(eq(termin.projectId, id)).orderBy(termin.seq);
    expect(rows.map((r) => [r.seq, r.label, r.amount])).toEqual([[1, "DP", 4_000_000], [2, "Pelunasan", 6_000_000]]);
  });

  it("validation rejects progress 120 and targetDate before startDate", async () => {
    const editor = await seedUser("editor");
    await expect(createProject(editor, await baseInput({ progress: 120 }), [], testDb)).rejects.toMatchObject({
      code: "invalid_input", fields: { progress: expect.any(String) },
    });
    await expect(
      createProject(editor, await baseInput({ startDate: "2026-05-01", targetDate: "2026-04-01" }), [], testDb),
    ).rejects.toMatchObject({ code: "invalid_input", fields: { targetDate: expect.any(String) } });
    await expect(createProject(editor, await baseInput({ notionUrl: "https://evil.example/x" }), [], testDb)).rejects.toMatchObject({ code: "invalid_input" });
    await expect(
      createProject(editor, await baseInput(), [{ label: "x", amount: 0, dueDate: "2026-01-01" }], testDb),
    ).rejects.toMatchObject({ code: "invalid_input" });
    expect(await testDb.select().from(project)).toHaveLength(0);
  });
});

describe("schemeWarning", () => {
  it("dp_pelunasan with 3 termins warns; total mismatch warns with the difference; matching is null", async () => {
    const t3: TerminInput[] = [
      { label: "a", amount: 1_000_000, dueDate: "2026-01-01" },
      { label: "b", amount: 1_000_000, dueDate: "2026-02-01" },
      { label: "c", amount: 1_000_000, dueDate: "2026-03-01" },
    ];
    const w = schemeWarning(await baseInput({ paymentScheme: "dp_pelunasan", contractValue: 3_000_000 }), t3);
    expect(w).toContain("biasanya 2 termin");
    const w2 = schemeWarning(await baseInput({ contractValue: 10_000_000 }), t3);
    expect(w2).toContain("Total termin Rp 3.000.000 berbeda Rp 7.000.000 dari nilai kontrak");
    expect(schemeWarning(await baseInput({ paymentScheme: "dp_pelunasan" }), T2)).toBeNull();
    expect(schemeWarning(await baseInput({ paymentScheme: "lunas_awal" }), [{ label: "x", amount: 10_000_000, dueDate: "2026-01-01" }])).toBeNull();
  });
});

describe("updateProject", () => {
  it("replaces termins by position: updates in place, inserts extra, deletes removed", async () => {
    const editor = await seedUser("editor");
    const id = await createProject(editor, await baseInput(), T2, testDb);
    const before = await testDb.select().from(termin).where(eq(termin.projectId, id)).orderBy(termin.seq);
    await updateProject(editor, id, await baseInput({ name: "Baru" }), [
      { label: "Satu", amount: 2_000_000, dueDate: "2026-02-01" },
      { label: "Dua", amount: 3_000_000, dueDate: "2026-03-01" },
      { label: "Tiga", amount: 5_000_000, dueDate: "2026-04-01" },
    ], testDb);
    const after = await testDb.select().from(termin).where(eq(termin.projectId, id)).orderBy(termin.seq);
    expect(after.map((r) => r.label)).toEqual(["Satu", "Dua", "Tiga"]);
    expect(after[0].id).toBe(before[0].id);
    expect(after[1].id).toBe(before[1].id);
    await updateProject(editor, id, await baseInput(), [{ label: "Satu", amount: 10_000_000, dueDate: "2026-02-01" }], testDb);
    expect(await testDb.select().from(termin).where(eq(termin.projectId, id))).toHaveLength(1);
    const audit = await testDb.select().from(auditLog).where(eq(auditLog.entityId, id));
    expect(audit.filter((a) => a.action === "update")).toHaveLength(2);
  });

  it("cannot delete termin with linked cash in (nothing changes)", async () => {
    const editor = await seedUser("editor");
    const id = await createProject(editor, await baseInput(), T2, testDb);
    const [, second] = await testDb.select().from(termin).where(eq(termin.projectId, id)).orderBy(termin.seq);
    await pay(id, second.id, 1_000_000);
    await expect(
      updateProject(editor, id, await baseInput({ name: "Berubah" }), [T2[0]], testDb),
    ).rejects.toMatchObject({ code: "termin_has_payments" });
    expect(await testDb.select().from(termin).where(eq(termin.projectId, id))).toHaveLength(2);
    const [p] = await testDb.select().from(project).where(eq(project.id, id));
    expect(p.name).toBe("Situs Web");
  });

  it("a paid termin may change label/amount/dueDate", async () => {
    const editor = await seedUser("editor");
    const id = await createProject(editor, await baseInput(), T2, testDb);
    const [first] = await testDb.select().from(termin).where(eq(termin.projectId, id)).orderBy(termin.seq);
    await pay(id, first.id, 1_000_000);
    await updateProject(editor, id, await baseInput(), [{ label: "DP baru", amount: 3_000_000, dueDate: "2026-01-20" }, T2[1]], testDb);
    const [row] = await testDb.select().from(termin).where(eq(termin.id, first.id));
    expect(row).toMatchObject({ label: "DP baru", amount: 3_000_000, dueDate: "2026-01-20" });
  });

  it("viewer is forbidden; missing project is not_found", async () => {
    const viewer = await seedUser("viewer");
    const editor = await seedUser("editor");
    await expect(updateProject(viewer, "x", await baseInput(), [], testDb)).rejects.toMatchObject({ code: "forbidden" });
    await expect(updateProject(editor, "nope", await baseInput(), [], testDb)).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("deleteProject", () => {
  it("cannot delete project with payments; project without payments deletes with its termins", async () => {
    const editor = await seedUser("editor");
    const paid = await seedProject();
    const t = await seedTermin(paid.id);
    await pay(paid.id, t.id, 1_000_000);
    await expect(deleteProject(editor, paid.id, testDb)).rejects.toMatchObject({ code: "has_payments" });

    const id = await createProject(editor, await baseInput(), T2, testDb);
    await deleteProject(editor, id, testDb);
    expect(await testDb.select().from(project).where(eq(project.id, id))).toHaveLength(0);
    expect(await testDb.select().from(termin).where(eq(termin.projectId, id))).toHaveLength(0);
    const audit = await testDb.select().from(auditLog).where(eq(auditLog.entityId, id));
    expect(audit.map((a) => a.action).sort()).toEqual(["create", "delete"]);
  });
});

describe("reads", () => {
  it("getProject computes termin status and sisa (overpaid -> sisa 0)", async () => {
    const viewer = await seedUser("viewer");
    const p = await seedProject();
    const lunas = await seedTermin(p.id, { seq: 1, amount: 1_000_000, dueDate: "2026-01-01" });
    const telat = await seedTermin(p.id, { seq: 2, amount: 2_000_000, dueDate: "2000-01-01" });
    const belum = await seedTermin(p.id, { seq: 3, amount: 3_000_000, dueDate: "2999-01-01" });
    await pay(p.id, lunas.id, 1_500_000);
    await pay(p.id, telat.id, 500_000);
    const got = await getProject(viewer, p.id, testDb);
    const by = Object.fromEntries(got.termins.map((t) => [t.id, t]));
    expect(by[lunas.id]).toMatchObject({ paid: 1_500_000, sisa: 0, status: "lunas" });
    expect(by[telat.id]).toMatchObject({ paid: 500_000, sisa: 1_500_000, status: "telat" });
    expect(by[belum.id]).toMatchObject({ paid: 0, sisa: 3_000_000, status: "belum" });
    expect(got.cashIns).toHaveLength(2);
    await expect(getProject(viewer, "nope", testDb)).rejects.toMatchObject({ code: "not_found" });
  });

  it("listProjects returns clientName, paid, sisa, termCount and filters", async () => {
    const viewer = await seedUser("viewer");
    const p = await seedProject({ name: "A", status: "berjalan" });
    await seedProject({ name: "B", status: "prospek", jenis: "maintenance" });
    const t = await seedTermin(p.id, { amount: 5_000_000 });
    await pay(p.id, t.id, 2_000_000);
    const all = await listProjects(viewer, {}, testDb);
    expect(all).toHaveLength(2);
    const a = all.find((r) => r.name === "A")!;
    expect(a).toMatchObject({ clientName: INTERNAL_CLIENT_NAME, paid: 2_000_000, sisa: 3_000_000, termCount: 1 });
    expect((await listProjects(viewer, { status: "prospek" }, testDb)).map((r) => r.name)).toEqual(["B"]);
    expect((await listProjects(viewer, { jenis: "proyek" }, testDb)).map((r) => r.name)).toEqual(["A"]);
    expect(await listProjects(viewer, { clientId: "zzz" }, testDb)).toHaveLength(0);
  });
});
