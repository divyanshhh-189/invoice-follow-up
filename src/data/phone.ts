/**
 * The digits WhatsApp expects: country code first, no plus sign. Undefined when the text is not a full number.
 * Numbers typed the Indian way, without a country code, are read as Indian.
 */
export function whatsappNumber(typed: string): string | undefined {
  const text = typed.trim();
  if (!/^\+?[\d\s().-]+$/.test(text)) return undefined;
  const digits = text.replace(/\D/g, '');
  const international = text.startsWith('+') ? digits : /^00[1-9]/.test(digits) ? digits.slice(2) : undefined;
  if (international !== undefined) return /^[1-9]\d{7,14}$/.test(international) ? international : undefined;
  if (/^[6-9]\d{9}$/.test(digits)) return `91${digits}`;
  if (/^0[1-9]\d{9}$/.test(digits)) return `91${digits.slice(1)}`;
  return /^91[1-9]\d{9}$/.test(digits) ? digits : undefined;
}
