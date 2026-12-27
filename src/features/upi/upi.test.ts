import { expect, it } from 'vitest';
import { qrPath, upiLink } from './upi';

const pay = { upiId: 'neemgali@okbank', name: 'Neem Gali & Sons', amountMinor: 118050, number: 'NGS/10 42' };

it('fills in who, how much and for which invoice', () => {
  expect(upiLink(pay)).toBe('upi://pay?pa=neemgali@okbank&pn=Neem%20Gali%20%26%20Sons&am=1180.50&cu=INR&tn=Invoice%20NGS%2F10%2042');
});
it('keeps the note short enough for UPI apps', () => {
  expect(decodeURIComponent(upiLink({ ...pay, number: 'X'.repeat(200) }).split('tn=')[1]!)).toHaveLength(50);
});
it('draws a square code with one path', () => {
  const { size, path } = qrPath('upi://pay');
  expect(size).toBeGreaterThanOrEqual(21);
  expect(path).toMatch(/^(M\d+ \d+h\d+v1h-\d+z)+$/);
});
