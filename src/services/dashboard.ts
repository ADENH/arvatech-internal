import { and, eq, gte, isNotNull, lte, sql } from "drizzle-orm";
import { db, type DB } from "@/db/client";
import { cashIn, cashOut, client, project, setting, termin, type ProjectStatus } from "@/db/schema";
import { addDays, monthKey, todayJakarta } from "@/domain/dates";
import {
  BILLABLE, monthlyCashflow, pipelineValue, profitTahunBerjalan, projectTanpaTanggal, saldoKas, sisaTermin, summarizeTagihan,
  totalNilaiProject, type MonthRow, type TerminFact,
} from "@/domain/finance";
import { assertRole, type Actor } from "@/lib/auth/actor";
import { MAX_TAHUN, MIN_TAHUN } from "@/components/dashboard/tahun";
import { DomainError } from "./errors";

export type DashboardData = {
  year: number;
  /** Years that have any project start date or cash row, plus the current year (ascending). */
  years: number[];
  today: string;
  kartu: {
    totalNilaiProject: number;
    /** Non-prospek, non-batal projects without a start date: they cannot be placed in a year, so are left out. */
    projectTanpaTanggal: number;
    projectBerjalan: { berjalan: number; total: number };
    kasBersihBulanIni: number;
    profitTahunBerjalan: number;
    piutang: number;
    piutangTelat: number;
    akanDitagih: number;
    pipeline: number;
    saldoKas: number | null;
  };
  cashflow: MonthRow[];
  statusCount: Record<ProjectStatus, number>;
  projects: {
    id: string; name: string; clientName: string; contractValue: number;
    status: ProjectStatus; progress: number; piutang: number;
  }[];
  terminPerhatian: {
    terminId: string; projectId: string; projectName: string; clientName: string;
    label: string; dueDate: string; sisa: number; status: "telat" | "jatuh_tempo";
  }[];
  incompleteBefore: string;
};

const STATUS_ORDER: ProjectStatus[] = ["berjalan", "tertunda", "prospek", "selesai", "batal"];
const WARN_DAYS = 30;

const num = (v: unknown) => Number(v ?? 0);

/**
 * Director dashboard. Rows are fetched here; every figure is computed by the domain functions.
 * Period semantics: totalNilaiProject, cashflow and profit use `year`; kasBersihBulanIni uses the month of
 * `today`; piutang, akanDitagih, pipeline, terminPerhatian and saldoKas ignore `year`.
 */
export async function getDashboard(
  actor: Actor,
  year: number,
  today: string = todayJakarta(),
  database: DB = db,
): Promise<DashboardData> {
  assertRole(actor, "viewer");
  if (!Number.isInteger(year) || year < MIN_TAHUN || year > MAX_TAHUN) {
    throw new DomainError("invalid_input", { tahun: "Tahun tidak valid" });
  }

  const [setRow] = await database.select().from(setting);
  const incompleteBefore = setRow?.dataLengkapSejak ?? "1970-01-01";
  const saldoAwal = setRow?.saldoAwal ?? null;

  const projectRows = await database
    .select({
      id: project.id, name: project.name, clientName: client.name, contractValue: project.contractValue,
      status: project.status, progress: project.progress, startDate: project.startDate,
    })
    .from(project)
    .innerJoin(client, eq(client.id, project.clientId));
  const byProject = new Map(projectRows.map((p) => [p.id, p]));

  const paidRows = await database
    .select({ terminId: cashIn.terminId, paid: sql<string>`sum(${cashIn.amount})` })
    .from(cashIn)
    .where(isNotNull(cashIn.terminId))
    .groupBy(cashIn.terminId);
  const paidBy = new Map(paidRows.map((r) => [r.terminId, num(r.paid)]));

  const terminRows = await database
    .select({
      terminId: termin.id, projectId: termin.projectId, amount: termin.amount, dueDate: termin.dueDate, label: termin.label,
    })
    .from(termin);
  const facts: (TerminFact & { label: string })[] = terminRows.map((t) => ({
    terminId: t.terminId,
    projectId: t.projectId,
    projectStatus: byProject.get(t.projectId)!.status,
    amount: t.amount,
    dueDate: t.dueDate,
    paid: paidBy.get(t.terminId) ?? 0,
    label: t.label,
  }));

  const inYear = await database
    .select({ date: cashIn.date, amount: cashIn.amount })
    .from(cashIn)
    .where(and(gte(cashIn.date, `${year}-01-01`), lte(cashIn.date, `${year}-12-31`)));
  const outYear = await database
    .select({ date: cashOut.date, amount: cashOut.amount })
    .from(cashOut)
    .where(and(gte(cashOut.date, `${year}-01-01`), lte(cashOut.date, `${year}-12-31`)));
  const cashflow = monthlyCashflow(inYear, outYear, year, incompleteBefore);

  // The month of `today`, whatever year is selected: plain per-month sums.
  const thisMonth = monthKey(today);
  const sumOf = async (t: typeof cashIn | typeof cashOut, where: ReturnType<typeof sql>) => {
    const [r] = await database
      .select({ s: sql<string>`coalesce(sum(${t.amount}), 0)` })
      .from(t)
      .where(where);
    return num(r?.s);
  };
  const monthIn = await sumOf(cashIn, sql`to_char(${cashIn.date}, 'YYYY-MM') = ${thisMonth}`);
  const monthOut = await sumOf(cashOut, sql`to_char(${cashOut.date}, 'YYYY-MM') = ${thisMonth}`);

  let saldo: number | null = null;
  if (saldoAwal !== null) {
    const inSince = await sumOf(cashIn, sql`${cashIn.date} >= ${incompleteBefore}`);
    const outSince = await sumOf(cashOut, sql`${cashOut.date} >= ${incompleteBefore}`);
    saldo = saldoKas(
      saldoAwal,
      [{ date: incompleteBefore, amount: inSince }],
      [{ date: incompleteBefore, amount: outSince }],
      incompleteBefore,
    );
  }

  const tagihan = summarizeTagihan(facts, today);

  const statusCount: Record<ProjectStatus, number> = { prospek: 0, berjalan: 0, tertunda: 0, selesai: 0, batal: 0 };
  for (const p of projectRows) statusCount[p.status]++;

  const projects = projectRows
    .map((p) => ({
      id: p.id, name: p.name, clientName: p.clientName, contractValue: p.contractValue,
      status: p.status, progress: p.progress,
      piutang: summarizeTagihan(facts.filter((f) => f.projectId === p.id), today).piutang,
    }))
    .sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || a.name.localeCompare(b.name));

  const horizon = addDays(today, WARN_DAYS);
  const attention = facts
    .filter((f) => BILLABLE.includes(f.projectStatus) && sisaTermin(f.amount, f.paid) > 0 && f.dueDate <= horizon)
    .map((f) => ({
      terminId: f.terminId,
      projectId: f.projectId,
      projectName: byProject.get(f.projectId)!.name,
      clientName: byProject.get(f.projectId)!.clientName,
      label: f.label,
      dueDate: f.dueDate,
      sisa: sisaTermin(f.amount, f.paid),
      status: (f.dueDate < today ? "telat" : "jatuh_tempo") as "telat" | "jatuh_tempo",
    }))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  // Ascending by due date puts the oldest late termin first, then the soonest upcoming one.
  const terminPerhatian = attention;

  const yearSet = new Set<number>([Number(today.slice(0, 4))]);
  for (const p of projectRows) if (p.startDate) yearSet.add(Number(p.startDate.slice(0, 4)));
  for (const t of [cashIn, cashOut]) {
    const rows = await database.selectDistinct({ y: sql<number>`extract(year from ${t.date})::int` }).from(t);
    for (const r of rows) yearSet.add(Number(r.y));
  }

  return {
    year,
    years: [...yearSet].sort((a, b) => a - b),
    today,
    kartu: {
      totalNilaiProject: totalNilaiProject(projectRows, year),
      projectTanpaTanggal: projectTanpaTanggal(projectRows),
      projectBerjalan: { berjalan: statusCount.berjalan, total: projectRows.length - statusCount.batal },
      kasBersihBulanIni: monthIn - monthOut,
      profitTahunBerjalan: profitTahunBerjalan(cashflow, today),
      piutang: tagihan.piutang,
      piutangTelat: tagihan.telat,
      akanDitagih: tagihan.akanDitagih,
      pipeline: pipelineValue(projectRows),
      saldoKas: saldo,
    },
    cashflow,
    statusCount,
    projects,
    terminPerhatian,
    incompleteBefore,
  };
}
