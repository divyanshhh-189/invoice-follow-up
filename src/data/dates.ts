/** Calendar dates are YYYY-MM-DD strings. Arithmetic runs in UTC so clock changes cannot shift a day. */
const DAY_MS = 86_400_000;

const pad = (value: number): string => String(value).padStart(2, '0');

function toUtc(date: string): number {
  const [year = NaN, month = NaN, day = NaN] = date.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

export function todayLocal(now: Date = new Date()): string {
  return `${String(now.getFullYear()).padStart(4, '0')}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function localDateOf(timestamp: string): string {
  return todayLocal(new Date(timestamp));
}

export function isValidDate(date: unknown): date is string {
  if (typeof date !== 'string' || !/^[1-9]\d{3}-\d\d-\d\d$/.test(date)) return false;
  const time = toUtc(date);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === date;
}

export function addDays(date: string, days: number): string {
  return new Date(toUtc(date) + days * DAY_MS).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to) - toUtc(from)) / DAY_MS);
}

const dateFormat = new Intl.DateTimeFormat(undefined, {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
});

export function formatDate(date: string): string {
  return isValidDate(date) ? dateFormat.format(toUtc(date)) : '';
}
