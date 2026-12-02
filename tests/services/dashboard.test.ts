import { beforeEach, describe, expect, it } from "vitest";
import { cashIn, cashOut, setting } from "@/db/schema";
import { getDashboard } from "@/services/dashboard";
import { categoryId, resetDb, seedProject, seedTermin, testDb } from "../helpers/db";
import { seedUser } from "../helpers/actors";

beforeEach(resetDb);

const TODAY = "2026-12-01";

async function seedIn(date: string, amount: number, over: Partial<typeof cashIn.$inferInsert> = {}) {
  await testDb.insert(cashIn).values({ date, amount, categoryId: await categoryId("masuk", "Pembayaran Project"), ...over });
}
async function seedOut(date: string, amount: number) {
  await testDb.insert(cashOut).values({ date, amount, categoryId: await categoryId("keluar", "Gaji") });
}

async function seedScenario() {
  const p1 = await seedProject({ name: "P1", status: "berjalan", startDate: "2026-02-01", contractValue: 100_000_000, progress: 40 });
  const t1 = await seedTermin(p1.id, { seq: 1, amount: 30_000_000, dueDate: "2026-03-01" });
  const t2 = await seedTermin(p1.id, { seq: 2, label: "Termin 2", amount: 70_000_000, dueDate: "2026-11-15" });
  await seedProject({ name: "P2", status: "prospek", contractValue: 50_000_000 });
  const p3 = await seedProject({ name: "P3", status: "batal", startDate: "2026-04-01", contractValue: 80_000_000 });
  await seedTermin(p3.id, { amount: 80_000_000, dueDate: "2026-05-01" });
  const p4 = await seedProject({ name: "P4", status: "selesai", startDate: "2025-06-01", contractValue: 40_000_000 });
  await seedTermin(p4.id, { amount: 40_000_000, dueDate: "2027-01-10" });
  await seedIn("2026-03-05", 30_000_000, { projectId: p1.id, terminId: t1.id });
  await seedIn("2026-11-20", 20_000_000, { projectId: p1.id, terminId: t2.id });
  await seedIn("2026-12-01", 5_000_000);
  await seedOut("2026-12-01", 8_000_000);
  return { p1 };
}

describe("getDashboard", () => {
  it("cards match the spec definitions for a seeded scenario", async () => {
    const viewer = await seedUser("viewer");
    const { p1 } = await seedScenario();
    const d = await getDashboard(viewer, 2026, TODAY);
    expect(d.kartu).toMatchObject({
      totalNilaiProject: 100_000_000,
      piutang: 50_000_000,
      piutangTelat: 50_000_000,
      akanDitagih: 40_000_000,
      pipeline: 50_000_000,
      kasBersihBulanIni: -3_000_000,
      saldoKas: null,
      projectBerjalan: { berjalan: 1, total: 3 },
    });
    expect(d.terminPerhatian[0]).toMatchObject({ projectName: 'P1', status: 'telat', sisa: 50_000_000 });
    expect(d.statusCount).toEqual({ prospek: 1, berjalan: 1, tertunda: 0, selesai: 1, batal: 1 });
    expect(d.projects.find((p) => p.id === p1.id)).toMatchObject({ name: "P1", progress: 40, piutang: 50_000_000 });
    expect(d.projects.find((p) => p.name === "P4")?.piutang).toBe(0);
    expect(d.years).toEqual([2025, 2026]);
    expect(d.year).toBe(2026);
  });

  it("counts projects left out of total nilai project because they have no start date", async () => {
    const viewer = await seedUser("viewer");
    expect((await getDashboard(viewer, 2026, TODAY)).kartu.projectTanpaTanggal).toBe(0);
    await seedProject({ name: "Tanpa tanggal berjalan", status: "berjalan", startDate: null, contractValue: 10_000_000 });
    await seedProject({ name: "Tanpa tanggal tertunda", status: "tertunda", startDate: null });
    await seedProject({ name: "Tanpa tanggal selesai", status: "selesai", startDate: null });
    // Prospek and batal never count toward total nilai project, so they are not "missing" from it.
    await seedProject({ name: "Tanpa tanggal prospek", status: "prospek", startDate: null });
    await seedProject({ name: "Tanpa tanggal batal", status: "batal", startDate: null });
    await seedProject({ name: "Bertanggal", status: "berjalan", startDate: "2026-03-01", contractValue: 7_000_000 });
    const d = await getDashboard(viewer, 2026, TODAY);
    expect(d.kartu.projectTanpaTanggal).toBe(3);
    expect(d.kartu.totalNilaiProject).toBe(7_000_000);
  });

  it("terminPerhatian lists late first, then due within 30 days, only countable statuses", async () => {
    const viewer = await seedUser("viewer");
    const p = await seedProject({ name: "A", status: "berjalan" });
    await seedTermin(p.id, { seq: 1, label: "Soon2", dueDate: "2026-12-20" });
    await seedTermin(p.id, { seq: 2, label: "Soon1", dueDate: "2026-12-05" });
    await seedTermin(p.id, { seq: 3, label: "Late2", dueDate: "2026-11-20" });
    await seedTermin(p.id, { seq: 4, label: "Late1", dueDate: "2026-10-01" });
    await seedTermin(p.id, { seq: 5, label: "Far", dueDate: "2027-03-01" });
    const q = await seedProject({ name: "B", status: "prospek" });
    await seedTermin(q.id, { dueDate: "2026-10-01" });
    const d = await getDashboard(viewer, 2026, TODAY);
    expect(d.terminPerhatian.map((t) => t.label)).toEqual(["Late1", "Late2", "Soon1", "Soon2"]);
    expect(d.terminPerhatian.map((t) => t.status)).toEqual(["telat", "telat", "jatuh_tempo", "jatuh_tempo"]);
  });

  it("saldoKas card value appears when saldoAwal is set", async () => {
    const viewer = await seedUser("viewer");
    await seedScenario();
    await seedIn("2025-12-31", 1_000_000); // before dataLengkapSejak: not counted
    await testDb.update(setting).set({ saldoAwal: 100_000_000 });
    const d = await getDashboard(viewer, 2026, TODAY);
    expect(d.kartu.saldoKas).toBe(147_000_000);
  });

  it("months before dataLengkapSejak are incomplete and excluded from profit", async () => {
    const viewer = await seedUser("viewer");
    await testDb.update(setting).set({ dataLengkapSejak: "2026-03-01" });
    await seedIn("2026-02-10", 10_000_000);
    await seedIn("2026-03-05", 4_000_000);
    await seedOut("2026-03-06", 1_000_000);
    const d = await getDashboard(viewer, 2026, TODAY);
    expect(d.incompleteBefore).toBe("2026-03-01");
    expect(d.cashflow).toHaveLength(12);
    expect(d.cashflow[1]).toMatchObject({ month: "2026-02", masuk: 10_000_000, complete: false });
    expect(d.cashflow[2]).toMatchObject({ month: "2026-03", masuk: 4_000_000, keluar: 1_000_000, complete: true });
    expect(d.kartu.profitTahunBerjalan).toBe(3_000_000);
  });

  it("kasBersihBulanIni follows today's month even when another year is selected", async () => {
    const viewer = await seedUser("viewer");
    await seedScenario();
    const d = await getDashboard(viewer, 2025, TODAY);
    expect(d.kartu.kasBersihBulanIni).toBe(-3_000_000);
    expect(d.kartu.totalNilaiProject).toBe(40_000_000);
    expect(d.kartu.piutang).toBe(50_000_000);
  });

  it("rejects out-of-range years with invalid_input", async () => {
    const viewer = await seedUser("viewer");
    for (const y of [99, 1999, 2101, 2026.5]) {
      await expect(getDashboard(viewer, y, TODAY)).rejects.toMatchObject({ code: "invalid_input" });
    }
  });

  it("unauthenticated/unverified actor cannot load dashboard", async () => {
    const unverified = await seedUser("viewer", { mfaVerified: false });
    await expect(getDashboard(unverified, 2026, TODAY)).rejects.toMatchObject({ code: "mfa_required" });
  });
});
