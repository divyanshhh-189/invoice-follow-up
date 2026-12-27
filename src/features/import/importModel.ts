import {
  addDays, duplicateKey, isValidDate, minorDigits, parseAmount, validateInvoice, whatsappNumber,
  type ImportItem, type Invoice, type InvoiceInput, type PaymentInput,
} from '../../data';

export type Field =
  | 'customerName' | 'number' | 'amount' | 'issueDate' | 'dueDate' | 'currency' | 'customerEmail' | 'customerPhone'
  | 'received' | 'tds' | 'paidOn' | 'status' | 'notes' | 'paymentInstructions';
/** Which column of the file holds each detail. */
export type Mapping = Partial<Record<Field, number>>;
export type DateOrder = 'dmy' | 'mdy';

/** In the order they are shown. Names are compared in lower case with everything but letters and digits removed. */
export const FIELDS: { field: Field; label: string; required?: boolean; names: string[] }[] = [
  { field: 'customerName', label: 'Customer name', required: true, names: [
    'customer', 'customername', 'client', 'clientname', 'party', 'partyname', 'partysname', 'buyer', 'buyername', 'billto', 'company', 'name', 'particulars'] },
  { field: 'number', label: 'Invoice number', required: true, names: [
    'invoicenumber', 'invoiceno', 'invoice', 'invoiceid', 'invno', 'billno', 'billnumber', 'refno', 'referenceno', 'reference', 'voucherno', 'vchno', 'number', 'no'] },
  { field: 'amount', label: 'Amount', required: true, names: [
    'amount', 'invoiceamount', 'totalamount', 'grandtotal', 'total', 'invoicetotal', 'invoicevalue', 'billamount', 'openingamount', 'pendingamount', 'amountinr', 'amountrs', 'value'] },
  { field: 'issueDate', label: 'Issue date', required: true, names: ['issuedate', 'invoicedate', 'billdate', 'dateofissue', 'issued', 'issuedon', 'date', 'voucherdate'] },
  { field: 'dueDate', label: 'Due date', names: ['duedate', 'dueon', 'due', 'paymentdue', 'payby', 'duedateofpayment'] },
  { field: 'currency', label: 'Currency', names: ['currency', 'currencycode'] },
  { field: 'customerEmail', label: 'Email', names: ['email', 'customeremail', 'emailid', 'emailaddress', 'mail'] },
  { field: 'customerPhone', label: 'Phone', names: ['phone', 'mobile', 'whatsapp', 'whatsappnumber', 'mobileno', 'mobilenumber', 'phoneno', 'phonenumber', 'customerphone', 'contactno', 'contactnumber'] },
  { field: 'received', label: 'Amount received', names: ['received', 'amountreceived', 'receivedamount', 'amountpaid', 'paidamount'] },
  { field: 'tds', label: 'TDS deducted', names: ['tdsdeducted', 'tds', 'tdsamount'] },
  { field: 'paidOn', label: 'Paid on', names: ['paidon', 'paymentdate', 'datepaid', 'paiddate', 'receiveddate', 'receiptdate'] },
  { field: 'status', label: 'Status', names: ['status', 'invoicestatus', 'paymentstatus'] },
  { field: 'notes', label: 'Notes', names: ['notes', 'note', 'remarks', 'description', 'narration', 'comments'] },
  { field: 'paymentInstructions', label: 'Payment instructions', names: ['paymentinstructions', 'paymentdetails', 'bankdetails'] },
];

const keyOf = (name: string): string => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** The first familiar name for each field wins, and a column is used once. */
export function guessMapping(header: string[]): Mapping {
  const keys = header.map(keyOf);
  const used = new Set<number>();
  const mapping: Mapping = {};
  for (const { field, names } of FIELDS) {
    const name = names.find((candidate) => keys.some((key, index) => key === candidate && !used.has(index)));
    if (!name) continue;
    const index = keys.findIndex((key, at) => key === name && !used.has(at));
    used.add(index);
    mapping[field] = index;
  }
  return mapping;
}

const isBlank = (row: string[]): boolean => row.every((cell) => cell === '');

/** Accounting programs often put a company name and a title above the column names. */
export function findHeader(rows: string[][]): number {
  let best = Math.max(0, rows.findIndex((row) => !isBlank(row)));
  let most = 0;
  rows.slice(0, 30).forEach((row, index) => {
    const familiar = Object.keys(guessMapping(row)).length;
    if (familiar > most && row.filter(Boolean).length > 1) { most = familiar; best = index; }
  });
  return best;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const NUMERIC = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/;

/** Drops a time of day, which spreadsheets add to dates. */
const dayPart = (text: string): string => text.trim().replace(/[ T]\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?( ?[ap]m|Z)?$/i, '');

function monthOf(name: string): number | undefined {
  const at = MONTHS.indexOf(name.slice(0, 3).toLowerCase());
  if (at < 0) return undefined;
  const full = new Date(Date.UTC(2000, at, 1)).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' }).toLowerCase();
  return full.startsWith(name.toLowerCase()) || name.toLowerCase() === 'sept' ? at + 1 : undefined;
}

export function parseDate(text: string, order: DateOrder): string | undefined {
  const day = dayPart(text);
  const build = (y = '', m: string | number = '', d = ''): string | undefined => {
    const date = `${y.length === 2 ? `20${y}` : y}-${String(m).padStart(2, '0')}-${d.padStart(2, '0')}`;
    return isValidDate(date) ? date : undefined;
  };
  let match = day.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/);
  if (match) return build(match[1], match[2], match[3]);
  match = day.match(NUMERIC);
  if (match) return order === 'dmy' ? build(match[3], match[2], match[1]) : build(match[3], match[1], match[2]);
  match = day.match(/^(\d{1,2})[\s-]+([a-z]+)\.?,?[\s-]+(\d{4}|\d{2})$/i);
  if (match) return build(match[3], monthOf(match[2]!), match[1]);
  match = day.match(/^([a-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/i);
  return match ? build(match[3], monthOf(match[1]!), match[2]) : undefined;
}

/** Whether dates like 03/04/2026 put the day first. `certain` is false when nothing in the file settles it. */
export function guessDateOrder(values: string[]): { order: DateOrder; certain: boolean } {
  const numeric = values.map((value) => dayPart(value).match(NUMERIC)).filter((match) => match !== null);
  if (numeric.some((match) => Number(match[1]) > 12)) return { order: 'dmy', certain: true };
  if (numeric.some((match) => Number(match[2]) > 12)) return { order: 'mdy', certain: true };
  return { order: 'dmy', certain: numeric.length === 0 };
}

const SYMBOLS: Record<string, string> = { '₹': 'INR', rs: 'INR', '$': 'USD', '€': 'EUR', '£': 'GBP' };

/** Splits "Rs. 1,250.00/-" into its number and its currency. */
function readMoney(text: string): { number: string; currency?: string } {
  // "?" is what is left of ₹ when Excel saves plain CSV.
  const match = text.trim().match(/^(₹|\$|€|£|\?|rs\b\.?|[a-z]{3}\b)?\s*(.*?)\s*(\/-|dr\.?)?$/i);
  const symbol = match?.[1]?.toLowerCase().replace('.', '');
  const currency = symbol && symbol !== '?' ? SYMBOLS[symbol] ?? symbol.toUpperCase() : undefined;
  return { number: match?.[2] ?? '', currency };
}

/** Like `parseAmount`, but allows extra zeros after the decimals, as in "500.0000". */
function toMinor(number: string, currency: string): number | undefined {
  const [whole = '', fraction = ''] = number.split('.');
  const digits = minorDigits(currency);
  const extra = fraction.length > digits && /^0*$/.test(fraction.slice(digits));
  const kept = fraction.slice(0, digits);
  return parseAmount(extra && number.split('.').length === 2 ? whole + (kept && `.${kept}`) : number, currency);
}

export interface Options {
  mapping: Mapping;
  order: DateOrder;
  /** Used when neither a column nor the amount names one. */
  currency: string;
  /** Days from issue to due, when a row has no due date. */
  termDays: number;
  /** Used when the file has none. */
  paymentInstructions: string;
}

export interface PlannedRow {
  /** As the spreadsheet numbers it, from 1. */
  row: number;
  customer: string;
  number: string;
  state: 'ready' | 'duplicate' | 'problem';
  /** Present unless there is a problem. */
  item?: ImportItem;
  problems: string[];
  /** Details left out of an invoice that is otherwise fine. */
  left: string[];
}

const PAID = new Set(['paid', 'fullypaid', 'paidinfull', 'settled', 'closed', 'cleared']);
const CANCELLED = new Set(['cancelled', 'canceled', 'void', 'voided', 'deleted']);

function planRow(cells: string[], row: number, options: Options, today: string): PlannedRow {
  const { mapping, order } = options;
  const read = (field: Field): string => { const at = mapping[field]; return at === undefined ? '' : cells[at] ?? ''; };
  const problems: string[] = [];
  const left: string[] = [];
  const customer = read('customerName');
  const number = read('number');
  if (!customer) problems.push('No customer name.');
  if (!number) problems.push('No invoice number.');

  const money = readMoney(read('amount'));
  const currency = SYMBOLS[read('currency').toLowerCase().replace('.', '')] ?? (read('currency').toUpperCase() || money.currency || options.currency);
  const amountMinor = toMinor(money.number, currency);
  if (amountMinor === undefined) problems.push('The amount is missing or isn’t a positive number.');

  const issueDate = parseDate(read('issueDate'), order);
  if (!issueDate) problems.push(read('issueDate') ? 'The issue date can’t be read.' : 'No issue date.');
  const dueDate = read('dueDate') ? parseDate(read('dueDate'), order) : issueDate && addDays(issueDate, options.termDays);
  if (read('dueDate') && !dueDate) problems.push('The due date can’t be read.');

  /** Zero for an empty cell; undefined when it can't be read. */
  const part = (field: 'received' | 'tds'): number | undefined => {
    const text = readMoney(read(field)).number;
    return /^(-|0*(\.0*)?)$/.test(text) ? 0 : toMinor(text, currency);
  };
  const receivedMinor = part('received');
  const tdsMinor = part('tds');
  const paidOn = read('paidOn') ? parseDate(read('paidOn'), order) : undefined;
  if (receivedMinor === undefined) problems.push('The amount received can’t be read.');
  if (tdsMinor === undefined) problems.push('The TDS amount can’t be read.');
  if (read('paidOn') && !paidOn) problems.push('The payment date can’t be read.');
  if (paidOn && paidOn > today) problems.push('The payment date is in the future.');
  const paid = (receivedMinor ?? 0) + (tdsMinor ?? 0);
  if (amountMinor !== undefined && paid > amountMinor) problems.push('More was paid than the invoice amount.');

  const status = keyOf(read('status'));
  if (CANCELLED.has(status)) problems.push('This invoice is cancelled.');

  if (problems.length > 0 || amountMinor === undefined || !issueDate || !dueDate) {
    return { row, customer, number, state: 'problem', problems, left };
  }

  const invoice: InvoiceInput = {
    customerName: customer, customerEmail: read('customerEmail') || undefined, customerPhone: read('customerPhone') || undefined,
    number, amountMinor, currency, issueDate, dueDate, notes: read('notes'),
    paymentInstructions: read('paymentInstructions') || options.paymentInstructions,
    statusOverride: PAID.has(status) ? 'paid' : status === 'draft' ? 'draft' : undefined,
    paidOn: PAID.has(status) ? paidOn : undefined,
  };
  if (invoice.customerPhone && !whatsappNumber(invoice.customerPhone)) {
    invoice.customerPhone = undefined;
    left.push('Phone left out: it isn’t a full number.');
  }
  const { customerEmail, ...rest } = validateInvoice(invoice);
  if (customerEmail) {
    invoice.customerEmail = undefined;
    left.push('Email left out: it isn’t one full address.');
  }
  const wrong = Object.values(rest);
  if (wrong.length) return { row, customer, number, state: 'problem', problems: wrong, left };

  const payment: PaymentInput | undefined = paid === 0 ? undefined : {
    on: paidOn ?? (issueDate < today ? issueDate : today), receivedMinor: receivedMinor ?? 0, tdsMinor: tdsMinor ?? 0,
    note: paidOn ? 'From an imported file.' : 'From an imported file with no payment date, so the issue date is used.',
  };
  return { row, customer, number, state: 'ready', item: { invoice, ...(payment && { payment }) }, problems, left };
}

/** Works out what every row below the header would become. Nothing is saved. */
export function planImport(rows: string[][], header: number, options: Options, existing: Invoice[], today: string): PlannedRow[] {
  const seen = new Set(existing.map(duplicateKey));
  const planned: PlannedRow[] = [];
  rows.forEach((cells, index) => {
    if (index <= header || isBlank(cells)) return;
    const result = planRow(cells, index + 1, options, today);
    if (result.item) {
      const key = duplicateKey(result.item.invoice);
      if (seen.has(key)) result.state = 'duplicate';
      seen.add(key);
    }
    planned.push(result);
  });
  return planned;
}
