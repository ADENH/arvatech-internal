import { describe, expect, test } from 'vitest';
import { addDays, looksMonthFirst, monthKey, parseDateId, parseDateLoose, todayJakarta } from './dates';

describe('dates', () => {
  test('todayJakarta rolls to next day at 17:30Z', () =>
    expect(todayJakarta(new Date('2026-12-01T17:30:00Z'))).toBe('2026-12-02'));
  test('todayJakarta same day before 17:00Z', () =>
    expect(todayJakarta(new Date('2026-12-01T16:59:00Z'))).toBe('2026-12-01'));
  test('monthKey', () => expect(monthKey('2026-03-15')).toBe('2026-03'));
  test('parseDateId DD/MM/YYYY', () => expect(parseDateId('31/01/2026')).toBe('2026-01-31'));
  test('parseDateId D/M/YYYY', () => expect(parseDateId('1/2/2026')).toBe('2026-02-01'));
  test('parseDateId YYYY-MM-DD', () => expect(parseDateId('2026-02-01')).toBe('2026-02-01'));
  test('parseDateId DD-MM-YYYY', () => expect(parseDateId('01-02-2026')).toBe('2026-02-01'));
  test('parseDateId rejects impossible date', () => expect(parseDateId('31/02/2026')).toBeNull());
  test('parseDateId rejects out-of-range year', () => expect(parseDateId('01/01/1800')).toBeNull());
  test('parseDateId rejects garbage', () => expect(parseDateId('foo')).toBeNull());
  test('addDays across month', () => expect(addDays('2026-01-31', 1)).toBe('2026-02-01'));
  test('addDays negative across year', () => expect(addDays('2026-01-01', -1)).toBe('2025-12-31'));
});

describe('parseDateLoose (CSV import only)', () => {
  test.each([
    ['January 15, 2026', '2026-01-15'],
    ['january 15 2026', '2026-01-15'],
    ['Jan 15, 2026', '2026-01-15'],
    ['Sept. 3, 2026', '2026-09-03'],
    ['15 January 2026', '2026-01-15'],
    ['15 Jan 2026', '2026-01-15'],
    ['15 Januari 2026', '2026-01-15'],
    ['1 Mei 2026', '2026-05-01'],
    ['17 Agustus 2026', '2026-08-17'],
    ['15 Agu 2026', '2026-08-15'],
    ['15 Agt 2026', '2026-08-15'],
    ['3 Okt 2026', '2026-10-03'],
    ['25 Des 2026', '2026-12-25'],
    ['Desember 25, 2026', '2026-12-25'],
    ['  March 1, 2026  ', '2026-03-01'],
  ])('accepts %j', (input, expected) => expect(parseDateLoose(input)).toBe(expected));

  test('still accepts the strict numeric formats', () => {
    expect(parseDateLoose('31/01/2026')).toBe('2026-01-31');
    expect(parseDateLoose('2026-02-01')).toBe('2026-02-01');
  });

  test.each(['February 30, 2026', '31 Juni 2026', 'Foo 1, 2026', 'January 2026', '15 January', 'Jan 15, 26', 'January 15, 1800', ''])(
    'rejects %j',
    (input) => expect(parseDateLoose(input)).toBeNull(),
  );

  test('manual-form parsing stays strict', () => expect(parseDateId('January 15, 2026')).toBeNull());
});

describe('looksMonthFirst', () => {
  test('true only when the date is valid as M/D but not as D/M', () => {
    expect(looksMonthFirst('1/15/2026')).toBe(true);
    expect(looksMonthFirst('12-31-2026')).toBe(true);
    expect(looksMonthFirst('15/1/2026')).toBe(false);
    expect(looksMonthFirst('5/6/2026')).toBe(false);
    expect(looksMonthFirst('13/14/2026')).toBe(false);
    expect(looksMonthFirst('1/45/2026')).toBe(false);
    expect(looksMonthFirst('2026-01-15')).toBe(false);
    expect(looksMonthFirst('January 15, 2026')).toBe(false);
  });
});
