import { describe, expect, test } from 'vitest';
import { addDays, monthKey, parseDateId, todayJakarta } from './dates';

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
