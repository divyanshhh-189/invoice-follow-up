import { expect, it } from 'vitest';
import { dueForAlert } from './alerts';

it('speaks once a day, and only about follow-ups that have come', () => {
  const dates = ['2026-06-10', '2026-06-15', '2026-06-20'];
  expect(dueForAlert(dates, '2026-06-15', undefined)).toBe(2);
  expect(dueForAlert(dates, '2026-06-15', '2026-06-15')).toBe(0);
  expect(dueForAlert(dates, '2026-06-20', '2026-06-15')).toBe(3);
  expect(dueForAlert([], '2026-06-20', undefined)).toBe(0);
});
