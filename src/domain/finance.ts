import type { ProjectStatus } from '../db/schema/enums';
import { monthKey } from './dates';

export type TerminStatus = 'lunas' | 'sebagian' | 'belum' | 'telat';

export type TerminFact = {
  terminId: string;
  projectId: string;
  projectStatus: ProjectStatus;
  amount: number;
  dueDate: string;
  paid: number;
};

export function terminStatus(
  t: { amount: number; dueDate: string; paid: number },
  today: string,
): TerminStatus {
  if (t.paid >= t.amount) return 'lunas';
  if (t.dueDate < today) return 'telat';
  if (t.paid > 0) return 'sebagian';
  return 'belum';
}

export function sisaTermin(amount: number, paid: number): number {
  return Math.max(0, amount - paid);
}

export const BILLABLE: ProjectStatus[] = ['berjalan', 'tertunda', 'selesai'];

export function summarizeTagihan(
  facts: TerminFact[],
  today: string,
): { piutang: number; telat: number; akanDitagih: number } {
  let piutang = 0;
  let telat = 0;
  let akanDitagih = 0;
  for (const t of facts) {
    if (!BILLABLE.includes(t.projectStatus)) continue;
    const sisa = sisaTermin(t.amount, t.paid);
    if (t.dueDate <= today) piutang += sisa;
    if (t.dueDate < today) telat += sisa;
    if (t.dueDate > today) akanDitagih += sisa;
  }
  return { piutang, telat, akanDitagih };
}

export function pipelineValue(projects: { status: ProjectStatus; contractValue: number }[]): number {
  return projects.filter((p) => p.status === 'prospek').reduce((s, p) => s + p.contractValue, 0);
}

export function totalNilaiProject(
  projects: { status: ProjectStatus; contractValue: number; startDate: string | null }[],
  year: number,
): number {
  const prefix = `${year}-`;
  return projects
    .filter(
      (p) =>
        p.status !== 'prospek' &&
        p.status !== 'batal' &&
        p.startDate !== null &&
        p.startDate.startsWith(prefix),
    )
    .reduce((s, p) => s + p.contractValue, 0);
}

/** Projects that would count toward totalNilaiProject but cannot, because they have no start date. */
export function projectTanpaTanggal(projects: { status: ProjectStatus; startDate: string | null }[]): number {
  return projects.filter((p) => p.status !== 'prospek' && p.status !== 'batal' && p.startDate === null).length;
}

export type MonthRow ={ month: string; masuk: number; keluar: number; net: number; complete: boolean };

type Entry = { date: string; amount: number };

export function monthlyCashflow(
  cashIn: Entry[],
  cashOut: Entry[],
  year: number,
  dataLengkapSejak: string,
): MonthRow[] {
  const since = monthKey(dataLengkapSejak);
  const rows: MonthRow[] = Array.from({ length: 12 }, (_, i) => ({
    month: `${year}-${String(i + 1).padStart(2, '0')}`,
    masuk: 0,
    keluar: 0,
    net: 0,
    complete: `${year}-${String(i + 1).padStart(2, '0')}` >= since,
  }));
  const byMonth = new Map(rows.map((r) => [r.month, r]));
  for (const e of cashIn) {
    const r = byMonth.get(monthKey(e.date));
    if (r) r.masuk += e.amount;
  }
  for (const e of cashOut) {
    const r = byMonth.get(monthKey(e.date));
    if (r) r.keluar += e.amount;
  }
  for (const r of rows) r.net = r.masuk - r.keluar;
  return rows;
}

export function profitTahunBerjalan(rows: MonthRow[], today: string): number {
  const cur = monthKey(today);
  return rows.filter((r) => r.complete && r.month <= cur).reduce((s, r) => s + r.net, 0);
}

export function saldoKas(
  saldoAwal: number | null,
  cashIn: Entry[],
  cashOut: Entry[],
  sejak: string,
): number | null {
  if (saldoAwal === null) return null;
  const sum = (xs: Entry[]) => xs.filter((e) => e.date >= sejak).reduce((s, e) => s + e.amount, 0);
  return saldoAwal + sum(cashIn) - sum(cashOut);
}
