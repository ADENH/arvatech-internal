import { describe, expect, test } from 'vitest';
import { formatRupiah, formatRupiahCompact, parseRupiah } from './money';

describe('parseRupiah', () => {
  test('Rp prefix with dot grouping', () => expect(parseRupiah('Rp 1.500.000')).toBe(1500000));
  test('zero decimal tail (id)', () => expect(parseRupiah('1.500.000,00')).toBe(1500000));
  test('zero decimal tail (en)', () => expect(parseRupiah('1,500,000.00')).toBe(1500000));
  test('comma grouping', () => expect(parseRupiah('1,500,000')).toBe(1500000));
  test('parentheses are negative', () => expect(parseRupiah('(250.000)')).toBe(-250000));
  test('leading minus is negative', () => expect(parseRupiah('-250.000')).toBe(-250000));
  test('empty is null', () => {
    expect(parseRupiah('')).toBeNull();
    expect(parseRupiah('   ')).toBeNull();
  });
  test('non-zero decimals are null', () => {
    expect(parseRupiah('12,5')).toBeNull();
    expect(parseRupiah('1.500,50')).toBeNull();
  });
  test('letters are null', () => expect(parseRupiah('abc')).toBeNull());
  test('plain digits', () => expect(parseRupiah('  500000 ')).toBe(500000));
  test('mixed separators are null', () => {
    expect(parseRupiah('1.500.000,000')).toBeNull();
    expect(parseRupiah('1,500.000')).toBeNull();
  });
  test('regression guards', () => {
    expect(parseRupiah('1.500.000,00')).toBe(1500000);
    expect(parseRupiah('1,500,000.00')).toBe(1500000);
    expect(parseRupiah('1.500')).toBe(1500);
    expect(parseRupiah('Rp1.500.000')).toBe(1500000);
    expect(parseRupiah('-Rp 1.000')).toBe(-1000);
    expect(parseRupiah('1,5')).toBeNull();
  });
});

describe('formatRupiah', () => {
  test('groups with dots', () => expect(formatRupiah(1500000)).toBe('Rp 1.500.000'));
  test('zero', () => expect(formatRupiah(0)).toBe('Rp 0'));
  test('negative', () => expect(formatRupiah(-1500000)).toBe('-Rp 1.500.000'));
});

describe('formatRupiahCompact', () => {
  test('miliar', () => expect(formatRupiahCompact(2400000000)).toBe('Rp 2,4 M'));
  test('juta', () => expect(formatRupiahCompact(85000000)).toBe('Rp 85 jt'));
  test('ribu', () => expect(formatRupiahCompact(650000)).toBe('Rp 650 rb'));
  test('small', () => expect(formatRupiahCompact(500)).toBe('Rp 500'));
  test('negative', () => expect(formatRupiahCompact(-85000000)).toBe('-Rp 85 jt'));
});

describe('formatRupiahCompact tier rounding', () => {
  test('999_950 rolls up to juta', () => expect(formatRupiahCompact(999_950)).toBe('Rp 1 jt'));
  test('999_999_999 rolls up to miliar', () => expect(formatRupiahCompact(999_999_999)).toBe('Rp 1 M'));
  test('999.5 rolls up to ribu', () => expect(formatRupiahCompact(999.5)).toBe('Rp 1 rb'));
});
