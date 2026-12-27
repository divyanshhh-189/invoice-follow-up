import { describe, expect, it } from 'vitest';
import { addDays, daysBetween, isValidDate, localDateOf, todayLocal } from './dates';
import { formatMoney, minorDigits, parseAmount, toAmountText } from './money';

describe('dates', () => {
  it('uses the local calendar date near midnight', () => {
    expect(todayLocal(new Date(2026, 0, 5, 0, 5))).toBe('2026-01-05');
    expect(todayLocal(new Date(2026, 0, 5, 23, 55))).toBe('2026-01-05');
    expect(localDateOf(new Date(2026, 0, 5, 23, 55).toISOString())).toBe('2026-01-05');
  });
  it('adds days across months, leap days and clock changes', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(daysBetween('2026-03-01', '2026-04-01')).toBe(31);
    expect(daysBetween('2026-06-15', '2026-06-10')).toBe(-5);
  });
  it('rejects dates that do not exist', () => {
    expect(isValidDate('2026-02-28')).toBe(true);
    for (const bad of ['2026-02-30', '2026-13-01', '26-01-01', '', '2026-1-1']) expect(isValidDate(bad)).toBe(false);
  });
});

describe('money', () => {
  it('follows each currency’s decimal places', () => {
    expect([minorDigits('USD'), minorDigits('JPY'), minorDigits('KWD')]).toEqual([2, 0, 3]);
    expect(toAmountText(123450, 'USD')).toBe('1234.50');
    expect(toAmountText(5, 'USD')).toBe('0.05');
    expect(toAmountText(1234, 'JPY')).toBe('1234');
    expect(toAmountText(1234, 'KWD')).toBe('1.234');
  });
  it('formats with the right magnitude', () => {
    expect(formatMoney(12_500_000, 'INR')).toBe('₹1,25,000.00');
    expect(formatMoney(123450, 'USD')).toMatch(/1.?234[.,]50/);
    expect(formatMoney(1234, 'JPY')).toMatch(/1.?234(?![.,]\d)/);
  });
  it('parses typed amounts exactly', () => {
    expect(parseAmount('1,234.50', 'USD')).toBe(123450);
    expect(parseAmount(' 1234.5 ', 'USD')).toBe(123450);
    expect(parseAmount('1,00,000', 'INR')).toBe(10000000);
    expect(parseAmount('1.005', 'KWD')).toBe(1005);
    expect(parseAmount('4.35', 'USD')).toBe(435);
    expect(parseAmount('500', 'JPY')).toBe(500);
  });
  it('refuses amounts it could misread', () => {
    for (const bad of ['', '0', '-5', '12,50', '1.234', 'abc', '1e5', '99999999999999999'])
      expect(parseAmount(bad, 'USD')).toBeUndefined();
    expect(parseAmount('5.5', 'JPY')).toBeUndefined();
  });
});
