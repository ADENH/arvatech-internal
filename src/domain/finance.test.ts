import { describe, expect, test } from 'vitest';
import {
  monthlyCashflow,
  pipelineValue,
  profitTahunBerjalan,
  saldoKas,
  sisaTermin,
  summarizeTagihan,
  terminStatus,
  totalNilaiProject,
  type TerminFact,
} from './finance';
import type { ProjectStatus } from '../db/schema/enums';

let seq = 0;
function f(o: { status: ProjectStatus; amount: number; dueDate: string; paid: number }): TerminFact {
  seq += 1;
  return {
    terminId: `t${seq}`,
    projectId: `p${seq}`,
    projectStatus: o.status,
    amount: o.amount,
    dueDate: o.dueDate,
    paid: o.paid,
  };
}

describe('terminStatus', () => {
  test('belum when due today and unpaid', () =>
    expect(terminStatus({ amount: 100, dueDate: '2026-12-01', paid: 0 }, '2026-12-01')).toBe('belum'));
  test('telat when overdue and partially paid', () =>
    expect(terminStatus({ amount: 100, dueDate: '2026-11-30', paid: 40 }, '2026-12-01')).toBe('telat'));
  test('sebagian when not yet due and partially paid', () =>
    expect(terminStatus({ amount: 100, dueDate: '2026-12-05', paid: 40 }, '2026-12-01')).toBe('sebagian'));
  test('lunas wins over overdue', () =>
    expect(terminStatus({ amount: 100, dueDate: '2026-01-01', paid: 100 }, '2026-12-01')).toBe('lunas'));
});

test('sisaTermin of overpaid termin is 0', () => expect(sisaTermin(100, 150)).toBe(0));

test('summarizeTagihan: due today is piutang not telat; batal and prospek ignored', () =>
  expect(
    summarizeTagihan(
      [
        f({ status: 'berjalan', amount: 100, dueDate: '2026-12-01', paid: 0 }),
        f({ status: 'berjalan', amount: 200, dueDate: '2026-11-01', paid: 50 }),
        f({ status: 'selesai', amount: 300, dueDate: '2027-01-01', paid: 0 }),
        f({ status: 'batal', amount: 999, dueDate: '2026-01-01', paid: 0 }),
        f({ status: 'prospek', amount: 999, dueDate: '2026-01-01', paid: 0 }),
      ],
      '2026-12-01',
    ),
  ).toEqual({ piutang: 250, telat: 150, akanDitagih: 300 }));

test('pipelineValue sums prospek only', () =>
  expect(
    pipelineValue([
      { status: 'prospek', contractValue: 5 },
      { status: 'prospek', contractValue: 6 },
      { status: 'berjalan', contractValue: 100 },
    ]),
  ).toBe(11));

test('totalNilaiProject', () =>
  expect(
    totalNilaiProject(
      [
        { status: 'berjalan', contractValue: 10, startDate: '2026-03-01' },
        { status: 'prospek', contractValue: 5, startDate: '2026-03-01' },
        { status: 'selesai', contractValue: 7, startDate: '2025-12-31' },
        { status: 'batal', contractValue: 9, startDate: '2026-02-01' },
        { status: 'berjalan', contractValue: 4, startDate: null },
      ],
      2026,
    ),
  ).toBe(10));

describe('monthlyCashflow / profitTahunBerjalan', () => {
  const rows = monthlyCashflow(
    [
      { date: '2025-12-31', amount: 1 },
      { date: '2026-01-15', amount: 100 },
      { date: '2026-03-02', amount: 50 },
    ],
    [{ date: '2026-01-20', amount: 30 }],
    2026,
    '2026-02-01',
  );
  test('12 rows, first incomplete with sums', () => {
    expect(rows).toHaveLength(12);
    expect(rows[0]).toEqual({ month: '2026-01', masuk: 100, keluar: 30, net: 70, complete: false });
    expect(rows[11].month).toBe('2026-12');
  });
  test('rows outside year are ignored', () =>
    expect(rows.reduce((s, r) => s + r.masuk, 0)).toBe(150));
  test('profit excludes incomplete and future months', () =>
    expect(profitTahunBerjalan(rows, '2026-03-10')).toBe(50));
});

describe('saldoKas', () => {
  test('null saldoAwal gives null', () => expect(saldoKas(null, [], [], '2026-01-01')).toBeNull());
  test('sums from sejak onward', () =>
    expect(
      saldoKas(
        1000,
        [
          { date: '2025-12-31', amount: 5 },
          { date: '2026-01-02', amount: 10 },
        ],
        [{ date: '2026-01-03', amount: 3 }],
        '2026-01-01',
      ),
    ).toBe(1007));
});
