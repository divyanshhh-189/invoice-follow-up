import { addDays, isValidDate } from './dates';
import { CustomerExistsError, InvalidFileError, InvalidItemError, NotFoundError } from './errors';
import { isGstin, linesProblem, STATES, taxSummary } from './gst';
import { nameKey } from './names';
import { applyEdit, logEntry, stamp } from './records';
import type {
  Activity, Attachment, Customer, FormDraft, Invoice, ItemInput, ItemKind, ItemOf, RepeatEvery, RepeatingInvoice, StoredItem,
} from './types';
import { change } from './undo';
import { validateInvoice } from './validate';
import { mutate, openRecords, readFile, type Records } from './vault';

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
/** Keeps a backup, which holds every file, small enough for a browser to read. */
const MAX_ALL_FILES_BYTES = 60 * 1024 * 1024;
export const FILE_TYPES: readonly string[] = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];

const isText = (value: unknown, max = 200): value is string => typeof value === 'string' && value.length <= max;
const isDays = (value: unknown): boolean => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 365;
const isTaxId = (gstin: string, stateCode: string): boolean => (
  isText(gstin) && isText(stateCode) && (!gstin || isGstin(gstin)) && (!stateCode || stateCode in STATES)
);
const EVERY: readonly RepeatEvery[] = ['week', 'month', 'quarter', 'year'];

/** Also applied to backups, so nothing about the item's shape is taken on trust. */
export function itemProblem(item: ItemInput | StoredItem): string | undefined {
  const bad = 'Some details need attention.';
  switch (item.kind) {
    case 'customer': {
      if (!isText(item.name) || !item.name.trim()) return 'Enter the customer’s name.';
      if (![item.email, item.phone].every((text) => isText(text)) || !isText(item.address, 1000) || !isText(item.notes, 10_000)) return bad;
      if (!isTaxId(item.gstin, item.stateCode)) return 'That GSTIN isn’t valid. Check it, or leave it empty.';
      if (item.termDays !== undefined && !isDays(item.termDays)) return 'Enter payment terms from 0 to 365 days.';
      const errors = validateInvoice({
        customerName: item.name, customerEmail: item.email, customerPhone: item.phone, number: '1', amountMinor: 1, currency: 'INR',
        issueDate: '2026-01-01', dueDate: '2026-01-01', notes: '', paymentInstructions: '',
      });
      return Object.values(errors)[0];
    }
    case 'template':
      if (!isText(item.name, 60) || !item.name.trim()) return 'Give the template a name of up to 60 characters.';
      if (!isText(item.body, 10_000) || !item.body.trim()) return 'Write the message.';
      return isText(item.subject) && ['before-due', 'after-due', 'later'].includes(item.stage) ? undefined : bad;
    case 'business':
      if (!isText(item.name) || !isText(item.address, 1000) || !isText(item.paymentInstructions, 10_000)) return bad;
      if (!isTaxId(item.gstin, item.stateCode)) return 'That GSTIN isn’t valid. Check it, or leave it empty.';
      if (!isText(item.upiId) || (item.upiId && !isUpiId(item.upiId))) return 'Enter the UPI ID in full, such as name@bank.';
      if (item.lateFee && !(item.lateFee.percentPerYear > 0 && item.lateFee.percentPerYear <= 100 && isDays(item.lateFee.graceDays))) {
        return 'Enter interest up to 100% a year, and 0 to 365 days of grace.';
      }
      return undefined;
    case 'repeat': {
      if (!EVERY.includes(item.every) || !isValidDate(item.nextOn) || !Number.isInteger(item.day) || item.day < 1 || item.day > 31
        || typeof item.active !== 'boolean') return 'Choose how often and from when.';
      if (!isDays(item.termDays)) return 'Enter payment terms from 0 to 365 days.';
      if (!isText(item.numberPrefix, 40)) return 'Use a shorter number prefix.';
      if (typeof item.invoice !== 'object' || !item.invoice) return bad;
      if (item.invoice.lines && item.invoice.tax && !linesProblem(item.invoice.lines, item.invoice.tax)
        && taxSummary(item.invoice.lines, item.invoice.tax).totalMinor !== item.invoice.amountMinor) return bad;
      return Object.values(validateInvoice({ ...item.invoice, number: `${item.numberPrefix}1`, issueDate: item.nextOn, dueDate: item.nextOn }))[0];
    }
    case 'attachment':
      return isText(item.invoiceId) && isText(item.name) && FILE_TYPES.includes(item.type) && Number.isInteger(item.size) ? undefined : bad;
    case 'draft':
      return isText(item.form) ? undefined : bad;
    default:
      return bad;
  }
}

export const isUpiId = (text: string): boolean => /^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9.-]{1,63}$/.test(text.trim());

const byAge = (a: StoredItem, b: StoredItem): number => (a.updatedAt < b.updatedAt ? -1 : 1);
const ofKind = <K extends ItemKind>(records: Records, kind: K): ItemOf<K>[] => (
  [...records.items.values()].filter((item): item is ItemOf<K> => item.kind === kind).sort(byAge)
);

export async function listItems<K extends ItemKind>(kind: K): Promise<ItemOf<K>[]> {
  return structuredClone(ofKind(openRecords(), kind));
}

function prepare<T extends ItemInput>(input: T, id: string): ItemOf<T['kind']> {
  const problem = itemProblem(input);
  if (problem) throw new InvalidItemError(problem);
  return { ...structuredClone(input), id, updatedAt: stamp() } as unknown as ItemOf<T['kind']>;
}

function checkNameFree(records: Records, name: string, id: string): void {
  const taken = ofKind(records, 'customer').some((other) => other.id !== id && nameKey(other.name) === nameKey(name));
  if (taken) throw new CustomerExistsError();
}

export async function saveItem<T extends ItemInput>(input: T): Promise<ItemOf<T['kind']>> {
  return change((records) => {
    const only = input.kind === 'business' ? ofKind(records, 'business')[0]?.id : undefined;
    const id = input.id ?? only ?? crypto.randomUUID();
    const item = prepare(input, id);
    if (input.kind === 'customer') checkNameFree(records, input.name, id);
    return { items: [item], result: structuredClone(item) };
  });
}

export async function saveCustomer(
  input: Omit<Customer, 'id' | 'updatedAt'> & Partial<Customer>, oldName: string,
): Promise<Customer> {
  return change((records) => {
    const customer: Customer = prepare({ ...input, name: input.name.trim() }, input.id ?? crypto.randomUUID());
    checkNameFree(records, customer.name, customer.id);
    const renamed = oldName.trim() && oldName !== customer.name ? nameKey(oldName) : undefined;
    const invoices = [...records.invoices.values()]
      .filter(({ customerName }) => nameKey(customerName) === renamed)
      .map((invoice) => ({ ...invoice, customerName: customer.name, updatedAt: stamp() }));
    const repeats = ofKind(records, 'repeat')
      .filter(({ invoice }) => nameKey(invoice.customerName) === renamed)
      .map((repeat) => ({ ...repeat, invoice: { ...repeat.invoice, customerName: customer.name }, updatedAt: stamp() }));
    return { invoices, items: [customer, ...repeats], result: structuredClone(customer) };
  });
}

export async function deleteItem(id: string): Promise<void> {
  await change((records) => {
    const item = records.items.get(id);
    if (!item) return { result: undefined };
    return { remove: [id], removeFiles: item.kind === 'attachment' ? [id] : [], result: undefined };
  });
}

// --- Repeating invoices ---

const MONTHS: Record<Exclude<RepeatEvery, 'week'>, number> = { month: 1, quarter: 3, year: 12 };
/** Stops a start date typed years too early from filling the list. */
const MAX_AT_ONCE = 60;

export function nextRepeat(from: string, every: RepeatEvery, day: number): string {
  if (every === 'week') return addDays(from, 7);
  const [year = 0, month = 1] = from.split('-').map(Number);
  const last = new Date(Date.UTC(year, month - 1 + MONTHS[every] + 1, 0));
  last.setUTCDate(Math.min(day, last.getUTCDate()));
  return last.toISOString().slice(0, 10);
}

/** One more than the highest number in use with this prefix. */
function nextNumber(numbers: string[], prefix: string): number {
  const start = nameKey(prefix);
  const used = numbers.map(nameKey).filter((number) => number.startsWith(start))
    .map((number) => number.slice(start.length)).filter((rest) => /^\d{1,9}$/.test(rest)).map(Number);
  return Math.max(0, ...used) + 1;
}

export async function createRepeats(today: string): Promise<number> {
  const due = (repeat: RepeatingInvoice): boolean => repeat.active && repeat.nextOn <= today;
  if (!ofKind(openRecords(), 'repeat').some(due)) return 0;
  return mutate((records) => {
    const invoices: Invoice[] = [];
    const activity: Activity[] = [];
    const items: StoredItem[] = [];
    const numbers = [...records.invoices.values()].map(({ number }) => number);
    for (const repeat of ofKind(records, 'repeat').filter(due)) {
      let { nextOn } = repeat;
      for (let made = 0; nextOn <= today && made < MAX_AT_ONCE; made++) {
        const now = stamp();
        const number = `${repeat.numberPrefix}${nextNumber(numbers, repeat.numberPrefix)}`;
        const invoice = applyEdit({
          ...repeat.invoice, number, issueDate: nextOn, dueDate: addDays(nextOn, repeat.termDays), statusOverride: 'draft',
        }, undefined, now);
        numbers.push(number);
        invoices.push(invoice);
        activity.push(logEntry(invoice.id, 'created', 'From a repeating invoice', now));
        nextOn = nextRepeat(nextOn, repeat.every, repeat.day);
      }
      items.push({ ...repeat, nextOn, updatedAt: stamp() });
    }
    return { invoices, activity, items, result: invoices.length };
  });
}

// --- Unsaved forms ---

export async function saveDraft(form: string, values: unknown): Promise<void> {
  await change((records) => {
    const id = ofKind(records, 'draft').find((draft) => draft.form === form)?.id ?? crypto.randomUUID();
    const draft: FormDraft = { kind: 'draft', id, form, values: structuredClone(values), updatedAt: stamp() };
    return { items: [draft], quiet: true, result: undefined };
  });
}

export async function dropDraft(form: string): Promise<void> {
  await change((records) => (
    { remove: ofKind(records, 'draft').filter((draft) => draft.form === form).map(({ id }) => id), quiet: true, result: undefined }
  ));
}

// --- Attached files ---

export async function addAttachment(
  invoiceId: string, { name, type, bytes }: { name: string; type: string; bytes: ArrayBuffer },
): Promise<Attachment> {
  if (!FILE_TYPES.includes(type)) throw new InvalidFileError('Choose a PDF, PNG, JPEG or WebP file.');
  if (bytes.byteLength > MAX_FILE_BYTES) throw new InvalidFileError('Choose a file of up to 5 MB.');
  if (!bytes.byteLength) throw new InvalidFileError('That file is empty.');
  return change((records) => {
    if (!records.invoices.has(invoiceId)) throw new NotFoundError();
    const used = ofKind(records, 'attachment').reduce((sum, { size }) => sum + size, 0);
    if (used + bytes.byteLength > MAX_ALL_FILES_BYTES) {
      throw new InvalidFileError('Attached files may take up 60 MB in all. Remove some first.');
    }
    const item: Attachment = {
      kind: 'attachment', id: crypto.randomUUID(), invoiceId, name: name.slice(0, 200), type, size: bytes.byteLength, updatedAt: stamp(),
    };
    return { items: [item], files: [{ id: item.id, bytes }], result: { ...item } };
  });
}

export async function readAttachment(id: string): Promise<ArrayBuffer> {
  const bytes = await readFile(id);
  if (!bytes) throw new NotFoundError('That file is no longer here.');
  return bytes;
}
