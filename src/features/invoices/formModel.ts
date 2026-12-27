import {
  addDays, parseAmount, taxSummary, toAmountText, validateInvoice,
  type Business, type Invoice, type InvoiceErrors, type InvoiceInput, type InvoiceLine, type TaxDetails, type TaxSummary,
} from '../../data';

export type LineValues = Record<'description' | 'hsn' | 'quantity' | 'unit' | 'rate' | 'gst', string>;
export const EMPTY_LINE: LineValues = { description: '', hsn: '', quantity: '1', unit: '', rate: '', gst: '18' };
const NOT_ITEMISED = {
  itemised: false, lines: [EMPTY_LINE], buyerAddress: '', buyerGstin: '', buyerState: '', placeOfSupply: '', reverseCharge: false, roundOff: true,
};

/** What the form holds while it is being typed. */
export interface FormValues {
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  number: string;
  amount: string;
  currency: string;
  issueDate: string;
  dueDate: string;
  notes: string;
  paymentInstructions: string;
  /** With items the amount is worked out from them, and `amount` is not used. */
  itemised: boolean;
  lines: LineValues[];
  buyerAddress: string;
  buyerGstin: string;
  buyerState: string;
  placeOfSupply: string;
  reverseCharge: boolean;
  roundOff: boolean;
  /** New invoices only: keep it as a draft instead of tracking its due date. */
  draft: boolean;
}

export const CURRENCIES = [
  'INR', 'USD', 'EUR', 'GBP', 'AUD', 'CAD', 'NZD', 'SGD', 'AED', 'CHF', 'JPY', 'CNY', 'HKD', 'SEK', 'NOK', 'DKK',
  'PLN', 'ZAR', 'BRL', 'MXN', 'KWD',
];

/** For the first invoice. After that, a new one starts with the currency last used. */
const DEFAULT_CURRENCY = 'INR';
const DEFAULT_TERM_DAYS = 30;

/** The user's most recent real invoice. Samples are left out so fictional details never reach a real one. */
export function latestOwnInvoice(invoices: Invoice[]): Invoice | undefined {
  return invoices
    .filter((invoice) => !invoice.isSample)
    .reduce<Invoice | undefined>((latest, invoice) => (
      !latest || invoice.createdAt > latest.createdAt ? invoice : latest
    ), undefined);
}

export function newValues(invoices: Invoice[], today: string, business?: Business): FormValues {
  const latest = latestOwnInvoice(invoices);
  return {
    customerName: '',
    customerEmail: '',
    customerPhone: '',
    number: '',
    amount: '',
    currency: latest?.currency ?? DEFAULT_CURRENCY,
    issueDate: today,
    dueDate: addDays(today, DEFAULT_TERM_DAYS),
    notes: '',
    paymentInstructions: (latest?.paymentInstructions || business?.paymentInstructions) ?? '',
    ...NOT_ITEMISED,
    draft: false,
  };
}

export function valuesOf(invoice: Invoice): FormValues {
  return {
    customerName: invoice.customerName,
    customerEmail: invoice.customerEmail ?? '',
    customerPhone: invoice.customerPhone ?? '',
    number: invoice.number,
    amount: toAmountText(invoice.amountMinor, invoice.currency),
    currency: invoice.currency,
    issueDate: invoice.issueDate,
    dueDate: invoice.dueDate,
    notes: invoice.notes,
    paymentInstructions: invoice.paymentInstructions,
    ...NOT_ITEMISED,
    ...(invoice.lines && invoice.tax && itemValues(invoice.lines, invoice.tax, invoice.currency)),
    draft: invoice.statusOverride === 'draft',
  };
}

function itemValues(lines: InvoiceLine[], tax: TaxDetails, currency: string): Partial<FormValues> {
  return {
    itemised: true,
    lines: lines.map(({ description, hsn, quantity, unit, rateMinor, gstPercent }) => (
      { description, hsn, quantity: String(quantity), unit, rate: toAmountText(rateMinor, currency), gst: String(gstPercent) }
    )),
    buyerAddress: tax.buyer.address, buyerGstin: tax.buyer.gstin, buyerState: tax.buyer.stateCode,
    placeOfSupply: tax.placeOfSupply, reverseCharge: tax.reverseCharge, roundOff: tax.roundOff,
  };
}

/** Numbers that can't be read become NaN, which validation turns into a message. */
export function itemsOf(values: FormValues, existing?: Invoice, business?: Business): { lines: InvoiceLine[]; tax: TaxDetails; sums: TaxSummary } {
  const number = (text: string) => (/^\d+(\.\d+)?$/.test(text.trim()) ? Number(text) : NaN);
  const lines = values.lines.map(({ description, hsn, quantity, unit, rate, gst }): InvoiceLine => ({
    description: description.trim(), hsn: hsn.trim(), quantity: number(quantity), unit: unit.trim(),
    rateMinor: parseAmount(rate, values.currency) ?? (number(rate) === 0 ? 0 : NaN), gstPercent: number(gst),
  }));
  const { name = '', address = '', gstin = '', stateCode = '' } = existing?.tax?.seller ?? business ?? {};
  const tax: TaxDetails = {
    seller: { name, address, gstin, stateCode },
    buyer: { name: values.customerName.trim(), address: values.buyerAddress.trim(), gstin: values.buyerGstin, stateCode: values.buyerState },
    placeOfSupply: values.placeOfSupply, reverseCharge: values.reverseCharge, roundOff: values.roundOff,
  };
  return { lines, tax, sums: taxSummary(lines, tax) };
}

export function isDirty(values: FormValues, initial: FormValues): boolean {
  return JSON.stringify(values) !== JSON.stringify(initial);
}

/** The record to save. An existing invoice keeps its status, follow-up date and history. */
export function toInput(values: FormValues, existing?: Invoice, business?: Business): InvoiceInput {
  const items = values.itemised ? itemsOf(values, existing, business) : undefined;
  const fields = {
    customerName: values.customerName.trim(),
    customerEmail: values.customerEmail.trim() || undefined,
    customerPhone: values.customerPhone.trim() || undefined,
    number: values.number.trim(),
    amountMinor: items ? items.sums.totalMinor : parseAmount(values.amount, values.currency) ?? 0,
    lines: items?.lines,
    tax: items?.tax,
    currency: values.currency,
    issueDate: values.issueDate,
    dueDate: values.dueDate,
    notes: values.notes.trim(),
    paymentInstructions: values.paymentInstructions.trim(),
  };
  return existing
    ? { ...existing, ...fields }
    : { ...fields, statusOverride: values.draft ? 'draft' : undefined };
}

export function validateValues(values: FormValues, existing?: Invoice, business?: Business): InvoiceErrors {
  const errors = validateInvoice(toInput(values, existing, business));
  if (values.itemised) {
    if (errors.lines) delete errors.amountMinor;
    return errors;
  }
  if (!values.amount.trim()) errors.amountMinor = 'Enter the invoice amount.';
  else if (parseAmount(values.amount, values.currency) === undefined) {
    errors.amountMinor = `Enter an amount above zero that ${values.currency} allows, such as ${toAmountText(125000, values.currency)}.`;
  }
  return errors;
}
