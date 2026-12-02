import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { auditLog, cashIn, cashOut, client, importBatch, project, setting, termin } from "@/db/schema";
import { INTERNAL_CLIENT_NAME } from "@/db/seed-defaults";
import { toActionError } from "@/lib/action-result";
import { DomainError } from "@/services/errors";
import {
  commitImport, getImportPreview, parseCsv, previewKas, previewProjects, type KasMapping, type ProjectMapping,
} from "@/services/import";
import { categoryId, resetDb, seedProject, seedTermin, testDb } from "../helpers/db";
import { seedUser } from "../helpers/actors";

const kasCsv = readFileSync("tests/fixtures/kas-sample.csv", "utf8");
const notionCsv = readFileSync("tests/fixtures/notion-projects-sample.csv", "utf8");

let masukId = "";
let keluarId = "";
let mapping: KasMapping;
const projectMapping: ProjectMapping = {
  name: "Name",
  client: "Client",
  status: "Status",
  statusValues: { "In progress": "berjalan", Done: "selesai" },
  startDate: "Mulai",
  notionUrl: "Link",
};

beforeEach(async () => {
  await resetDb();
  masukId = await categoryId("masuk", "Pembayaran Project");
  keluarId = await categoryId("keluar", "Domain");
  mapping = {
    date: "Tanggal", amount: "Jumlah", description: "Keterangan",
    defaultKind: "masuk", defaultCategoryId: masukId, defaultKeluarCategoryId: keluarId,
  };
});

describe("previewKas", () => {
  it("parses Indonesian formats and reports bad rows with their row number", () => {
    const p = previewKas(kasCsv, mapping);
    expect(p.rows.filter((r) => !r.ok).map((r) => r.row)).toEqual([5, 6]);
    expect(p.rows.filter((r) => r.ok).map((r) => r.row)).toEqual([2, 3, 7]);
    expect(p.monthly).toContainEqual({ month: "2026-01", masuk: 1_500_000, keluar: 250_000 });
    expect(p.monthly).toContainEqual({ month: "2026-02", masuk: 2_000_000, keluar: 0 });
    const ok = p.rows.flatMap((r) => (r.ok ? [r.value] : []));
    expect(ok[0]).toMatchObject({ kind: "masuk", date: "2026-01-15", amount: 1_500_000, categoryId: masukId, projectId: null });
    expect(ok[1]).toMatchObject({ kind: "keluar", date: "2026-01-20", amount: 250_000, categoryId: keluarId });
  });

  it("uses a kind column and category names (case-insensitive), falling back with a warning", () => {
    const csv = "Tgl,Ket,Rp,Jenis,Kat\n01/03/2026,A,100.000,IN,domain\n02/03/2026,B,50.000,out,domain\n03/03/2026,C,70.000,in,Nama Ngawur\n04/03/2026,D,5.000,lainnya,\n";
    const cats = [
      { id: keluarId, kind: "keluar" as const, name: "Domain", active: true },
      { id: masukId, kind: "masuk" as const, name: "Pembayaran Project", active: true },
    ];
    const p = previewKas(
      csv,
      {
        date: "Tgl", amount: "Rp", description: "Ket", category: "Kat", kindColumn: "Jenis",
        kindValues: { masuk: "in", keluar: "out" }, defaultKind: "masuk", defaultCategoryId: masukId, defaultKeluarCategoryId: keluarId,
      },
      cats,
    );
    const [a, b, c, d] = p.rows;
    // "domain" is a keluar category only, so on a masuk row it is unknown and falls back.
    expect(a).toMatchObject({ ok: true, warning: expect.stringContaining("domain") });
    expect(a.ok && a.value).toMatchObject({ kind: "masuk", categoryId: masukId });
    expect(b.ok && b.value).toMatchObject({ kind: "keluar", categoryId: keluarId });
    expect(b.ok && b.warning).toBeFalsy();
    expect(c).toMatchObject({ ok: true, warning: expect.stringContaining("Nama Ngawur") });
    expect(d).toMatchObject({ ok: false, row: 5 });
  });

  it("handles BOM, semicolon delimiters and quoted fields", () => {
    const csv = '﻿Tanggal;Keterangan;Jumlah\n01/04/2026;"Bayar; sebagian";1.000.000\n';
    const p = previewKas(csv, mapping);
    expect(p.rows).toHaveLength(1);
    expect(p.rows[0]).toMatchObject({ ok: true, row: 2, value: { amount: 1_000_000, description: "Bayar; sebagian" } });
  });

  it("rejects a mapping that names a missing column, an oversized file and too many rows", () => {
    expect(() => previewKas(kasCsv, { ...mapping, date: "Nope" })).toThrowError(/invalid_input/);
    expect(() => parseCsv("a\n" + "x".repeat(2 * 1024 * 1024 + 1))).toThrowError(/file_too_large/);
    expect(() => parseCsv("a\n" + "1\n".repeat(5001))).toThrowError(/file_too_large/);
  });

  it("treats a row with extra non-blank cells as an error instead of shifting columns", () => {
    const csv = "Tanggal,Jumlah,Keterangan\n15/01/2026,1,500,Beli domain\n16/01/2026,2.000,Ok\n";
    const m = { ...mapping };
    const p = previewKas(csv, m);
    expect(p.rows[0]).toEqual({ row: 2, ok: false, error: "Jumlah kolom (4) tidak sama dengan header (3)" });
    expect(p.rows[1]).toMatchObject({ row: 3, ok: true });
    expect(p.monthly).toEqual([{ month: "2026-01", masuk: 2_000, keluar: 0 }]);
  });

  it("accepts trailing empty cells beyond the header", () => {
    const csv = "Tanggal,Jumlah,Keterangan\n15/01/2026,1.500.000,Ok,,\n";
    const p = previewKas(csv, mapping);
    expect(p.rows).toHaveLength(1);
    expect(p.rows[0]).toMatchObject({ ok: true, value: { amount: 1_500_000, description: "Ok" } });
  });

  it("reports an error when a keluar row has no default keluar category", () => {
    const p = previewKas(kasCsv, { ...mapping, defaultKeluarCategoryId: undefined });
    expect(p.rows.find((r) => r.row === 3)).toMatchObject({ ok: false });
  });
});

describe("previewProjects", () => {
  it("maps statuses and defaults unmapped to berjalan", () => {
    const rows = previewProjects(notionCsv, projectMapping);
    expect(rows.map((r) => r.row)).toEqual([2, 3, 4, 5]);
    const [a, b, c, d] = rows;
    expect(a.ok && a.value).toMatchObject({
      name: "Website Toko A", clientName: "Toko A", status: "berjalan", startDate: "2026-02-01",
      contractValue: 0, paymentScheme: "termin", jenis: "proyek", notionUrl: "https://www.notion.so/Website-Toko-A-123",
    });
    expect(b.ok && b.value).toMatchObject({ status: "selesai", startDate: "2026-03-10", notionUrl: null });
    expect(c).toMatchObject({ ok: true, warning: expect.stringContaining("Mystery") });
    expect(c.ok && c.value).toMatchObject({ status: "berjalan", clientName: INTERNAL_CLIENT_NAME });
    expect(d).toMatchObject({ ok: false, row: 5 });
  });

  it("accepts Notion-style month-name start dates", () => {
    const csv = 'Name,Mulai\nA,"January 15, 2026"\nB,15 Agu 2026\nC,"Foo 1, 2026"\n';
    const [a, b, c] = previewProjects(csv, { name: "Name", startDate: "Mulai" });
    expect(a.ok && a.value.startDate).toBe("2026-01-15");
    expect(b.ok && b.value.startDate).toBe("2026-08-15");
    expect(c).toMatchObject({ ok: false, row: 4 });
  });
});

describe("previewProjects Notion relation clients", () => {
  const csv = [
    "Name,Client",
    'A,Toko A (https://www.notion.so/Toko-A-0123abcd)',
    'B,"PT   Maju\tJaya (https://notion.so/PT-Maju-Jaya-99?pvs=21)"',
    'C,"Toko A (https://www.notion.so/Toko-A-0123abcd), PT B (https://www.notion.so/PT-B-4567)"',
    'D,"PT Maju, Tbk"',
    'E,(https://www.notion.so/Kosong-1)',
  ].join("\n");
  const m: ProjectMapping = { name: "Name", client: "Client" };

  it("strips the Notion link, collapses whitespace and keeps only the first of several relations with a warning", () => {
    const [a, b, c, d, e] = previewProjects(csv, m);
    expect(a).toMatchObject({ ok: true, value: { clientName: "Toko A" } });
    expect(a.ok && a.warning).toBeFalsy();
    expect(b).toMatchObject({ ok: true, value: { clientName: "PT Maju Jaya" } });
    expect(c).toMatchObject({ ok: true, value: { clientName: "Toko A" }, warning: expect.stringContaining("PT B") });
    // A plain name (no Notion link) is not a relation list; its comma is part of the name.
    expect(d).toMatchObject({ ok: true, value: { clientName: "PT Maju, Tbk" } });
    expect(d.ok && d.warning).toBeFalsy();
    expect(e).toMatchObject({ ok: true, value: { clientName: INTERNAL_CLIENT_NAME } });
  });

  it("commitImport creates clean client names, one per distinct relation", async () => {
    const admin = await seedUser("admin");
    await commitImport(admin, "project", csv, m, {}, testDb);
    const names = (await testDb.select().from(client)).map((c) => c.name).sort();
    expect(names).toEqual([INTERNAL_CLIENT_NAME, "PT Maju Jaya", "PT Maju, Tbk", "Toko A"].sort());
  });
});

describe("previewKas month-name dates", () => {
  it("accepts English and Indonesian month names", () => {
    const csv = 'Tanggal,Keterangan,Jumlah\n15 Januari 2026,A,1.000\n"Feb 3, 2026",B,2.000\n';
    const p = previewKas(csv, mapping);
    expect(p.rows.map((r) => r.ok && r.value.date)).toEqual(["2026-01-15", "2026-02-03"]);
  });
});

describe("US month/day dates", () => {
  // 03/04 alone would silently become 3 April; 1/15 proves the file is M/D, so the whole file is refused.
  const kasMd = "Tanggal,Keterangan,Jumlah\n03/04/2026,A,1.000\n1/15/2026,B,2.000\n";
  const projMd = "Name,Mulai\nA,03/04/2026\nB,12/31/2026\n";

  it("previewKas and previewProjects refuse the whole file with a file-level error", () => {
    expect(() => previewKas(kasMd, mapping)).toThrowError(/date_month_first/);
    expect(() => previewProjects(projMd, { name: "Name", startDate: "Mulai" })).toThrowError(/date_month_first/);
  });

  it("D/M files with days above 12 are unaffected", () => {
    const p = previewKas("Tanggal,Keterangan,Jumlah\n03/04/2026,A,1.000\n15/01/2026,B,2.000\n", mapping);
    expect(p.rows.map((r) => r.ok && r.value.date)).toEqual(["2026-04-03", "2026-01-15"]);
  });

  it("getImportPreview and commitImport refuse too, even with skipInvalid", async () => {
    const admin = await seedUser("admin");
    await expect(getImportPreview(admin, "kas", kasMd, mapping, testDb)).rejects.toMatchObject({ code: "date_month_first" });
    await expect(commitImport(admin, "kas", kasMd, mapping, { skipInvalid: true }, testDb)).rejects.toMatchObject({
      code: "date_month_first",
    });
    await expect(
      commitImport(admin, "project", projMd, { name: "Name", startDate: "Mulai" }, { skipInvalid: true }, testDb),
    ).rejects.toMatchObject({ code: "date_month_first" });
    expect(await testDb.select().from(cashIn)).toHaveLength(0);
    expect(await testDb.select().from(importBatch)).toHaveLength(0);
  });

  it("maps to the Indonesian file-level message", () => {
    expect(toActionError(new DomainError("date_month_first"))).toEqual({
      ok: false,
      error: "Format tanggal tampak bulan/hari (M/D). Ubah ke hari/bulan (D/M) atau YYYY-MM-DD.",
      fields: undefined,
    });
  });
});

describe("commitImport", () => {
  it("replaces the previous batch of the same kind", async () => {
    const admin = await seedUser("admin");
    const first = await commitImport(admin, "kas", kasCsv, mapping, { skipInvalid: true }, testDb);
    expect(first.inserted).toBe(3);
    expect(await testDb.select().from(cashIn)).toHaveLength(2);
    expect(await testDb.select().from(cashOut)).toHaveLength(1);

    const csv2 = "Tanggal,Keterangan,Jumlah\n01/05/2026,Baru,500.000\n";
    const second = await commitImport(admin, "kas", csv2, mapping, {}, testDb);
    expect(second.inserted).toBe(1);
    expect(second.batchId).not.toBe(first.batchId);
    const ins = await testDb.select().from(cashIn);
    expect(ins.map((r) => [r.description, r.amount, r.importBatchId])).toEqual([["Baru", 500_000, second.batchId]]);
    expect(await testDb.select().from(cashOut)).toHaveLength(0);
    const batches = await testDb.select().from(importBatch);
    expect(batches).toHaveLength(1);
    expect(batches[0]).toMatchObject({ id: second.batchId, kind: "kas", rowCount: 1, createdBy: admin.id });
  });

  it("writes exactly one audit row per commit", async () => {
    const admin = await seedUser("admin");
    const first = await commitImport(admin, "kas", kasCsv, mapping, { skipInvalid: true }, testDb);
    const second = await commitImport(admin, "kas", kasCsv, mapping, { skipInvalid: true }, testDb);
    const rows = await testDb.select().from(auditLog).where(eq(auditLog.entity, "import_batch"));
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.entityId === first.batchId)).toMatchObject({ action: "create", before: null, userId: admin.id });
    expect(rows.find((r) => r.entityId === second.batchId)).toMatchObject({
      action: "create",
      before: { replacedBatchId: first.batchId, replacedRows: 3 },
      after: expect.objectContaining({ kind: "kas", rowCount: 3 }),
    });
    expect(await testDb.select().from(auditLog)).toHaveLength(2);
  });

  it("refuses the whole commit when a row has errors unless skipInvalid is set", async () => {
    const admin = await seedUser("admin");
    await expect(commitImport(admin, "kas", kasCsv, mapping, {}, testDb)).rejects.toMatchObject({ code: "preview_has_errors" });
    expect(await testDb.select().from(cashIn)).toHaveLength(0);
    expect(await testDb.select().from(importBatch)).toHaveLength(0);
  });

  it("refuses a file with a column-count mismatch unless skipInvalid", async () => {
    const admin = await seedUser("admin");
    const csv = "Tanggal,Jumlah,Keterangan\n15/01/2026,1,500,Beli domain\n16/01/2026,2.000,Ok\n";
    await expect(commitImport(admin, "kas", csv, mapping, { skipInvalid: false }, testDb)).rejects.toMatchObject({
      code: "preview_has_errors",
    });
    expect(await testDb.select().from(cashIn)).toHaveLength(0);
  });

  it("refuses a file with no importable rows instead of wiping the previous batch", async () => {
    const admin = await seedUser("admin");
    await commitImport(admin, "kas", kasCsv, mapping, { skipInvalid: true }, testDb);
    const bad = "Tanggal,Keterangan,Jumlah\n31/02/2026,x,1.000\n";
    await expect(commitImport(admin, "kas", bad, mapping, { skipInvalid: true }, testDb)).rejects.toMatchObject({ code: "no_rows" });
    expect(await testDb.select().from(cashIn)).toHaveLength(2);
  });

  it("rejects default categories that do not exist or are of the wrong kind", async () => {
    const admin = await seedUser("admin");
    await expect(
      commitImport(admin, "kas", kasCsv, { ...mapping, defaultCategoryId: keluarId }, { skipInvalid: true }, testDb),
    ).rejects.toMatchObject({ code: "invalid_input" });
    await expect(
      commitImport(admin, "kas", kasCsv, { ...mapping, defaultKeluarCategoryId: "nope" }, { skipInvalid: true }, testDb),
    ).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("is refused when importLocked", async () => {
    const admin = await seedUser("admin");
    await testDb.update(setting).set({ importLocked: true }).where(eq(setting.id, 1));
    await expect(commitImport(admin, "kas", kasCsv, mapping, { skipInvalid: true }, testDb)).rejects.toMatchObject({
      code: "import_locked",
    });
    expect(await testDb.select().from(importBatch)).toHaveLength(0);
  });

  it("refuses to replace a kas batch whose rows are linked to termin", async () => {
    const admin = await seedUser("admin");
    const first = await commitImport(admin, "kas", kasCsv, mapping, { skipInvalid: true }, testDb);
    const p = await seedProject();
    const t = await seedTermin(p.id);
    const [row] = await testDb.select().from(cashIn).where(eq(cashIn.importBatchId, first.batchId)).limit(1);
    await testDb.update(cashIn).set({ projectId: p.id, terminId: t.id }).where(eq(cashIn.id, row.id));
    await expect(commitImport(admin, "kas", kasCsv, mapping, { skipInvalid: true }, testDb)).rejects.toMatchObject({
      code: "batch_has_links",
    });
    expect(await testDb.select().from(cashIn)).toHaveLength(2);
    expect(await testDb.select().from(importBatch)).toHaveLength(1);
  });

  it("by editor is forbidden", async () => {
    const editor = await seedUser("editor");
    await expect(commitImport(editor, "kas", kasCsv, mapping, { skipInvalid: true }, testDb)).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(await testDb.select().from(importBatch)).toHaveLength(0);
  });

  it("imports projects, creating new clients by name and reusing existing ones", async () => {
    const admin = await seedUser("admin");
    await testDb.insert(client).values({ name: "toko a" });
    const r = await commitImport(admin, "project", notionCsv, projectMapping, { skipInvalid: true }, testDb);
    expect(r.inserted).toBe(3);
    const clients = await testDb.select().from(client);
    expect(clients.map((c) => c.name).sort()).toEqual([INTERNAL_CLIENT_NAME, "PT B", "toko a"].sort());
    const ps = await testDb.select().from(project).orderBy(project.name);
    expect(ps.map((x) => [x.name, x.status, x.contractValue, x.importBatchId])).toEqual([
      ["Aplikasi B", "selesai", 0, r.batchId],
      ["Proyek C", "berjalan", 0, r.batchId],
      ["Website Toko A", "berjalan", 0, r.batchId],
    ]);
  });

  it("replaces a project batch, but refuses when its projects have termins or cash", async () => {
    const admin = await seedUser("admin");
    const first = await commitImport(admin, "project", notionCsv, projectMapping, { skipInvalid: true }, testDb);
    const second = await commitImport(admin, "project", notionCsv, projectMapping, { skipInvalid: true }, testDb);
    expect(await testDb.select().from(project)).toHaveLength(3);
    expect((await testDb.select().from(project))[0].importBatchId).toBe(second.batchId);
    expect(first.batchId).not.toBe(second.batchId);

    const [p] = await testDb.select().from(project).limit(1);
    await seedTermin(p.id);
    await expect(commitImport(admin, "project", notionCsv, projectMapping, { skipInvalid: true }, testDb)).rejects.toMatchObject({
      code: "batch_has_links",
    });
    await testDb.delete(termin).where(eq(termin.projectId, p.id));
    await testDb.insert(cashOut).values({ date: "2026-01-01", amount: 1000, categoryId: keluarId, projectId: p.id });
    await expect(commitImport(admin, "project", notionCsv, projectMapping, { skipInvalid: true }, testDb)).rejects.toMatchObject({
      code: "batch_has_links",
    });
  });

  it("does not touch the other kind's batch", async () => {
    const admin = await seedUser("admin");
    await commitImport(admin, "kas", kasCsv, mapping, { skipInvalid: true }, testDb);
    await commitImport(admin, "project", notionCsv, projectMapping, { skipInvalid: true }, testDb);
    expect(await testDb.select().from(importBatch)).toHaveLength(2);
    expect(await testDb.select().from(cashIn)).toHaveLength(2);
  });
});
