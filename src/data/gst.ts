import type { InvoiceLine, TaxDetails, TaxSummary } from './types';

/** GST state codes, as used in the first two digits of a GSTIN. */
export const STATES: Readonly<Record<string, string>> = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand',
  '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', 10: 'Bihar', 11: 'Sikkim',
  12: 'Arunachal Pradesh', 13: 'Nagaland', 14: 'Manipur', 15: 'Mizoram', 16: 'Tripura', 17: 'Meghalaya', 18: 'Assam',
  19: 'West Bengal', 20: 'Jharkhand', 21: 'Odisha', 22: 'Chhattisgarh', 23: 'Madhya Pradesh', 24: 'Gujarat',
  26: 'Dadra and Nagar Haveli and Daman and Diu', 27: 'Maharashtra', 29: 'Karnataka', 30: 'Goa', 31: 'Lakshadweep',
  32: 'Kerala', 33: 'Tamil Nadu', 34: 'Puducherry', 35: 'Andaman and Nicobar Islands', 36: 'Telangana',
  37: 'Andhra Pradesh', 38: 'Ladakh', 96: 'Outside India', 97: 'Other territory',
};
/** Union territories without a legislature charge UTGST where a state charges SGST. */
const UTGST = new Set(['04', '26', '31', '35', '38', '97']);

/** Common rates to offer. Any other can be typed. */
export const GST_RATES = [0, 3, 5, 18, 40] as const;

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Checks the shape, the state code and the check digit. It cannot tell whether the GSTIN is registered. */
export function isGstin(text: string): boolean {
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(text) || !STATES[text.slice(0, 2)]) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = DIGITS.indexOf(text[i]!) * (i % 2 ? 2 : 1);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return DIGITS[(36 - (sum % 36)) % 36] === text[14];
}

export const stateOfGstin = (gstin: string): string => gstin.slice(0, 2);

export const lineAmount = ({ quantity, rateMinor }: InvoiceLine): number => Math.round(quantity * rateMinor);

export function taxSummary(lines: InvoiceLine[], tax: TaxDetails): TaxSummary {
  const within = tax.seller.stateCode === tax.placeOfSupply;
  const rates = new Map<number, { gstPercent: number; taxableMinor: number; taxMinor: number }>();
  let taxableMinor = 0;
  let cgstMinor = 0;
  let igstMinor = 0;
  for (const line of lines) {
    const amount = lineAmount(line);
    const half = within ? Math.round((amount * line.gstPercent) / 200) : 0;
    const whole = within ? half * 2 : Math.round((amount * line.gstPercent) / 100);
    taxableMinor += amount;
    if (within) cgstMinor += half;
    else igstMinor += whole;
    const rate = rates.get(line.gstPercent) ?? { gstPercent: line.gstPercent, taxableMinor: 0, taxMinor: 0 };
    rate.taxableMinor += amount;
    rate.taxMinor += whole;
    rates.set(line.gstPercent, rate);
  }
  // Under reverse charge the customer pays the tax to the government, not to the seller.
  const exact = taxableMinor + (tax.reverseCharge ? 0 : cgstMinor * 2 + igstMinor);
  const totalMinor = tax.roundOff ? Math.round(exact / 100) * 100 : exact;
  const taxed = lines.some(({ gstPercent }) => gstPercent > 0);
  return {
    title: taxed ? 'Tax invoice' : tax.seller.gstin ? 'Bill of supply' : 'Invoice',
    stateTaxName: UTGST.has(tax.seller.stateCode) ? 'UTGST' : 'SGST',
    within, taxableMinor, cgstMinor, sgstMinor: cgstMinor, igstMinor,
    roundOffMinor: totalMinor - exact, totalMinor,
    rates: [...rates.values()].sort((a, b) => a.gstPercent - b.gstPercent),
  };
}

const MAX_LINES = 100;
const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max;

function lineProblem(line: InvoiceLine | null, registered: boolean): string | undefined {
  if (!line || !isText(line.description, 500) || !line.description.trim()) return 'describe the item.';
  if (!isText(line.hsn, 8) || !/^(\d{4}|\d{6}|\d{8})?$/.test(line.hsn)) return 'use 4, 6 or 8 digits for the HSN or SAC code.';
  if (!isText(line.unit, 20)) return 'use a shorter unit.';
  if (!Number.isFinite(line.quantity) || line.quantity <= 0 || line.quantity > 1e9) return 'enter a quantity above zero.';
  if (!Number.isSafeInteger(line.rateMinor) || line.rateMinor < 0 || !Number.isSafeInteger(lineAmount(line))) return 'enter a valid rate.';
  if (!Number.isFinite(line.gstPercent) || line.gstPercent < 0 || line.gstPercent > 100) return 'choose a GST rate.';
  if (line.gstPercent > 0 && !registered) return 'GST can be charged only with your GSTIN. Add it in Settings, or use 0%.';
  return undefined;
}

function isParty(party: TaxDetails['seller'] | null): boolean {
  return Boolean(party) && isText(party!.name, 200) && isText(party!.address, 1000)
    && isText(party!.gstin, 15) && (!party!.gstin || isGstin(party!.gstin))
    && isText(party!.stateCode, 2) && (!party!.stateCode || party!.stateCode in STATES);
}

/** What is wrong with an invoice's items, in words for the form. */
export function linesProblem(lines: InvoiceLine[] | undefined, tax: TaxDetails | undefined): string | undefined {
  if (!lines && !tax) return undefined;
  if (!Array.isArray(lines) || !tax || !isParty(tax.seller) || !isParty(tax.buyer) || !(tax.placeOfSupply in STATES)
    || typeof tax.reverseCharge !== 'boolean' || typeof tax.roundOff !== 'boolean') return 'Check the GST details.';
  if (!lines.length) return 'Add at least one item.';
  if (lines.length > MAX_LINES) return `Use ${MAX_LINES} items or fewer.`;
  for (const [index, line] of lines.entries()) {
    const problem = lineProblem(line, Boolean(tax.seller.gstin));
    if (problem) return `Item ${index + 1}: ${problem}`;
  }
  return undefined;
}

/** GST limits invoice numbers to 16 letters, digits, hyphens and slashes. */
export const isGstNumber = (number: string): boolean => /^[A-Za-z0-9/-]{1,16}$/.test(number.trim());
