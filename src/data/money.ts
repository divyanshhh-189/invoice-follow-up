const formats = new Map<string, Intl.NumberFormat>();

function formatFor(currency: string): Intl.NumberFormat {
  let format = formats.get(currency);
  if (!format) {
    // Rupees are grouped in lakhs and crores (₹1,25,000) whatever the browser's language.
    format = new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : undefined, { style: 'currency', currency });
    formats.set(currency, format);
  }
  return format;
}

export function minorDigits(currency: string): number {
  try {
    return formatFor(currency).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2; // Not a well-formed code yet, such as a half-typed one.
  }
}

/** Built from digits rather than division, so large amounts stay exact. */
export function toAmountText(minor: number, currency: string): string {
  const digits = minorDigits(currency);
  const sign = minor < 0 ? '-' : '';
  const text = String(Math.abs(Math.trunc(minor))).padStart(digits + 1, '0');
  if (digits === 0) return sign + text;
  return `${sign}${text.slice(0, -digits)}.${text.slice(-digits)}`;
}

export function formatMoney(minor: number, currency: string): string {
  try {
    return formatFor(currency).format(Number(toAmountText(minor, currency)));
  } catch {
    return `${currency} ${toAmountText(minor, currency)}`;
  }
}

const PLAIN = /^\d+(\.\d+)?$/;
/** Commas only as thousands marks, in Western or Indian grouping. "12,50" is ambiguous, so it is refused. */
const GROUPED = /^\d{1,3}(,\d{2,3})*,\d{3}(\.\d+)?$/;

export function parseAmount(text: string, currency: string): number | undefined {
  const trimmed = text.trim();
  if (!PLAIN.test(trimmed) && !GROUPED.test(trimmed)) return undefined;
  const digits = minorDigits(currency);
  const [whole = '', fraction = ''] = trimmed.replaceAll(',', '').split('.');
  if (fraction.length > digits) return undefined;
  const minor = Number(whole + fraction.padEnd(digits, '0'));
  return Number.isSafeInteger(minor) && minor > 0 ? minor : undefined;
}
