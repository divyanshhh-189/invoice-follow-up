import { daysBetween } from '../data';

/** Display helpers. Calculations live in src/data. */
const parse = (iso: string) => {
  const [y = 0, m = 1, d = 1] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/** Saturday 26 December, in the order the reader's own locale uses. */
export const formatLongDate = (iso: string) => parse(iso).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
export const formatDateTime = (stamp: string) => new Date(stamp).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/** today, tomorrow, in 5 days, 12 days ago */
export function relativeDay(iso: string, today: string): string {
  const n = daysBetween(today, iso);
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n === -1) return 'yesterday';
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}
