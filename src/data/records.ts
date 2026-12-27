import { formatDate, isValidDate, localDateOf, todayLocal } from './dates';
import { InvalidInvoiceError, InvalidPaymentError, NotFoundError } from './errors';
import { formatMoney } from './money';
import { nameKey } from './names';
import { isCovered, isValidPayment, lastPaidOn, uncovered } from './payments';
import { derivedStatus, isContact, statusOf } from './status';
import type {
  Activity, ActivityInput, ActivityKind, ImportItem, Invoice, InvoiceErrors, InvoiceInput, InvoiceStatus, Payment, PaymentInput,
} from './types';
import { validateInvoice } from './validate';
import { change } from './undo';
import { openRecords, type Records } from './vault';

let lastStamp = 0;
/** The current time, always later than the one before, so entries made together keep their order. */
export function stamp(): string {
  lastStamp = Math.max(Date.now(), lastStamp + 1);
  return new Date(lastStamp).toISOString();
}

export function logEntry(invoiceId: string, kind: ActivityKind, text: string, at = stamp()): Activity {
  return { id: crypto.randomUUID(), invoiceId, at, kind, text };
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const activityFor = (records: Records, invoiceIds: ReadonlySet<string>): string[] => (
  [...records.activity.values()].filter((entry) => invoiceIds.has(entry.invoiceId)).map((entry) => entry.id)
);

const filesOf = (records: Records, invoiceIds: ReadonlySet<string>): string[] => (
  [...records.items.values()].filter((item) => item.kind === 'attachment' && invoiceIds.has(item.invoiceId)).map(({ id }) => id)
);

const OPTIONAL = ['customerEmail', 'customerPhone', 'statusOverride', 'statusSetOn', 'paidOn', 'nextFollowUp'] as const;

/** Leaves out empty optional fields, so records compare and store cleanly. */
export function compact(invoice: Invoice): Invoice {
  const result = { ...invoice };
  for (const field of OPTIONAL) if (!result[field]) delete result[field];
  if (!result.payments?.length) delete result.payments;
  if (!result.lines || !result.tax) {
    delete result.lines;
    delete result.tax;
  }
  return result;
}

/** What callers get: changing it does not change the record. */
const copyOf = (invoice: Invoice): Invoice => structuredClone(invoice);

/** Applies a status choice, keeping `statusSetOn` and `paidOn` in step with it. */
function withStatus(invoice: Invoice, status: InvoiceStatus | undefined, setOn: string, today: string): Invoice {
  const byDates = status !== 'draft' && status !== 'paid' && status === derivedStatus(invoice.dueDate, today);
  const override = byDates ? undefined : status;
  return compact({
    ...invoice,
    statusOverride: override,
    statusSetOn: override && setOn,
    paidOn: override === 'paid' ? invoice.paidOn || today : undefined,
  });
}

/** An invoice whose payments cover it is paid, on the date of the last one. */
function settle(invoice: Invoice, today: string): Invoice {
  if (!isCovered(invoice)) return invoice;
  const setOn = (invoice.statusOverride === 'paid' && invoice.statusSetOn) || today;
  return withStatus({ ...invoice, paidOn: lastPaidOn(invoice) }, 'paid', setOn, today);
}

export async function listInvoices(): Promise<Invoice[]> {
  return [...openRecords().invoices.values()]
    .sort((a, b) => compare(a.createdAt, b.createdAt) || compare(a.id, b.id))
    .map(copyOf);
}

export async function getInvoice(id: string): Promise<Invoice | undefined> {
  const invoice = openRecords().invoices.get(id);
  return invoice && copyOf(invoice);
}

export async function listActivity(invoiceId?: string): Promise<Activity[]> {
  return [...openRecords().activity.values()]
    .filter((entry) => invoiceId === undefined || entry.invoiceId === invoiceId)
    .sort((a, b) => compare(a.at, b.at) || compare(a.id, b.id))
    .map((entry) => ({ ...entry }));
}

export function applyEdit(input: InvoiceInput, previous: Invoice | undefined, now: string, imported = false): Invoice {
  const today = todayLocal();
  const invoice: Invoice = {
    id: previous?.id ?? crypto.randomUUID(),
    customerName: input.customerName.trim(),
    customerEmail: input.customerEmail?.trim(),
    customerPhone: input.customerPhone?.trim(),
    number: input.number.trim(),
    amountMinor: input.amountMinor,
    currency: input.currency,
    issueDate: input.issueDate,
    dueDate: input.dueDate,
    notes: input.notes.trim(),
    paymentInstructions: input.paymentInstructions.trim(),
    paidOn: input.paidOn,
    payments: previous?.payments,
    lines: structuredClone(input.lines),
    tax: structuredClone(input.tax),
    nextFollowUp: input.nextFollowUp,
    archived: input.archived ?? previous?.archived ?? false,
    isSample: previous?.isSample ?? false,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
  };
  let status = input.statusOverride;
  const sameStatus = status === previous?.statusOverride;
  // A new due date is fresher news than an earlier hand-set "upcoming", "due" or "overdue".
  if (previous && sameStatus && previous.dueDate !== invoice.dueDate && status !== 'draft' && status !== 'paid') {
    status = undefined;
  }
  // A higher amount leaves something to pay again, unless the user marked the invoice paid by hand.
  if (previous && isCovered(previous) && !isCovered(invoice) && status === 'paid') status = undefined;
  const next = settle(withStatus(invoice, status, (sameStatus && previous?.statusSetOn) || today, today), today);
  // An imported invoice may be paid without anyone knowing when. Don't make up a date for it.
  const undated = status === 'paid' && !input.paidOn && !isCovered(next)
    && (previous ? sameStatus && !previous.paidOn : imported);
  return undated ? compact({ ...next, paidOn: undefined }) : next;
}

/** What an edit may not change once payments are recorded. */
function checkAgainstPayments(input: InvoiceInput, previous: Invoice): void {
  if (!previous.payments?.length) return;
  const errors: InvoiceErrors = {};
  const paid = previous.amountMinor - uncovered(previous);
  if (input.currency !== previous.currency) errors.currency = 'Payments are recorded in the old currency. Remove them first.';
  else if (input.amountMinor < paid) {
    errors.amountMinor = `${formatMoney(paid, previous.currency)} is already recorded as paid. Enter at least that.`;
  }
  if (Object.keys(errors).length) throw new InvalidInvoiceError(errors);
}

export async function saveInvoice(input: InvoiceInput): Promise<Invoice> {
  const errors = validateInvoice(input);
  if (Object.keys(errors).length) throw new InvalidInvoiceError(errors);
  const now = stamp();
  return change((records) => {
    const previous = input.id === undefined ? undefined : records.invoices.get(input.id);
    if (input.id !== undefined && !previous) throw new NotFoundError();
    if (previous) checkAgainstPayments(input, previous);
    const invoice = applyEdit(input, previous, now);
    if (!previous) {
      return { invoices: [invoice], activity: [logEntry(invoice.id, 'created', 'Invoice added', now)], result: copyOf(invoice) };
    }
    const keys = new Set([...Object.keys(previous), ...Object.keys(invoice)]) as Set<keyof Invoice>;
    keys.delete('updatedAt');
    if ([...keys].every((key) => JSON.stringify(previous[key]) === JSON.stringify(invoice[key]))) return { result: copyOf(previous) };
    return { invoices: [invoice], activity: [logEntry(invoice.id, 'edited', 'Details edited')], result: copyOf(invoice) };
  });
}

function describePayment({ on, receivedMinor, tdsMinor, note }: Payment, currency: string, today: string): string {
  const parts = [
    receivedMinor > 0 && `${formatMoney(receivedMinor, currency)} received`,
    tdsMinor > 0 && `${formatMoney(tdsMinor, currency)} TDS deducted`,
  ].filter(Boolean).join(', ');
  return `${parts}${on === today ? '' : ` on ${formatDate(on)}`}.${note ? ` ${note}` : ''}`;
}

/** Adds a payment and says what it leaves to pay. Throws if it does not fit. */
function withPayment(invoice: Invoice, input: PaymentInput, today: string): { invoice: Invoice; text: string } {
  if (!isValidPayment(input) || input.receivedMinor + input.tdsMinor > uncovered(invoice)) throw new InvalidPaymentError();
  const { on, receivedMinor, tdsMinor, note } = input;
  const payment: Payment = { id: crypto.randomUUID(), on, receivedMinor, tdsMinor, note: note.trim() };
  const met = receivedMinor > 0 && invoice.nextFollowUp !== undefined && invoice.nextFollowUp <= on;
  const payments = [...invoice.payments ?? [], payment].sort((a, b) => compare(a.on, b.on));
  const next = settle(compact({ ...invoice, payments, ...(met && { nextFollowUp: undefined }) }), today);
  const left = uncovered(next);
  const outcome = left > 0 ? `${formatMoney(left, invoice.currency)} left to pay.` : 'Nothing left to pay.';
  return { invoice: next, text: `${describePayment(payment, invoice.currency, today)}\n${outcome}` };
}

export async function addPayment(invoiceId: string, input: PaymentInput): Promise<Invoice> {
  return change((records) => {
    const previous = records.invoices.get(invoiceId);
    if (!previous) throw new NotFoundError();
    const now = stamp();
    const { invoice, text } = withPayment(previous, input, todayLocal());
    const saved = { ...invoice, updatedAt: now };
    return { invoices: [saved], activity: [logEntry(invoiceId, 'payment', text, now)], result: copyOf(saved) };
  });
}

export async function removePayment(invoiceId: string, paymentId: string): Promise<Invoice> {
  const today = todayLocal();
  return change((records) => {
    const previous = records.invoices.get(invoiceId);
    const payment = previous?.payments?.find(({ id }) => id === paymentId);
    if (!previous || !payment) throw new NotFoundError();
    const now = stamp();
    const rest = compact({ ...previous, payments: previous.payments?.filter(({ id }) => id !== paymentId), updatedAt: now });
    const saved = isCovered(previous) ? withStatus(rest, undefined, today, today) : rest;
    const text = `Removed: ${describePayment(payment, previous.currency, today)}`;
    return { invoices: [saved], activity: [logEntry(invoiceId, 'payment', text, now)], result: copyOf(saved) };
  });
}

export async function importInvoices(items: ImportItem[]): Promise<number> {
  for (const { invoice } of items) {
    const errors = validateInvoice(invoice);
    if (Object.keys(errors).length) throw new InvalidInvoiceError(errors);
  }
  const today = todayLocal();
  return change(() => {
    const invoices: Invoice[] = [];
    const activity: Activity[] = [];
    for (const { invoice: input, payment } of items) {
      const added = stamp();
      let invoice = applyEdit({ ...input, id: undefined }, undefined, added, true);
      activity.push(logEntry(invoice.id, 'created', 'From an imported file', added));
      if (payment) {
        const paid = withPayment(invoice, payment, today);
        invoice = paid.invoice;
        activity.push(logEntry(invoice.id, 'payment', paid.text));
      }
      invoices.push(invoice);
    }
    return { invoices, activity, result: invoices.length };
  });
}

export async function deleteInvoice(id: string): Promise<void> {
  await change((records) => {
    if (!records.invoices.has(id)) return { result: undefined };
    const files = filesOf(records, new Set([id]));
    return { remove: [id, ...activityFor(records, new Set([id])), ...files], removeFiles: files, result: undefined };
  });
}

export async function deleteSamples(): Promise<void> {
  await change((records) => {
    const ids = new Set([...records.invoices.values()].filter((invoice) => invoice.isSample).map((invoice) => invoice.id));
    const files = filesOf(records, ids);
    return { remove: [...ids, ...activityFor(records, ids), ...files], removeFiles: files, result: undefined };
  });
}

export async function addActivity({ invoiceId, kind, text, at, promisedFor }: ActivityInput): Promise<Activity> {
  const when = at && !Number.isNaN(Date.parse(at)) ? new Date(at).toISOString() : stamp();
  const dated = kind === 'promise' && isValidDate(promisedFor);
  const entry: Activity = { ...logEntry(invoiceId, kind, text.trim(), when), ...(dated && { promisedFor }) };
  return change((records) => {
    const invoice = records.invoices.get(invoiceId);
    if (!invoice) throw new NotFoundError();
    const met = isContact(kind) && invoice.nextFollowUp !== undefined && invoice.nextFollowUp <= localDateOf(when);
    return {
      invoices: met ? [compact({ ...invoice, nextFollowUp: undefined, updatedAt: stamp() })] : [],
      activity: [entry],
      result: { ...entry },
    };
  });
}

const STATUS_NAMES: Record<InvoiceStatus, string> = {
  draft: 'Draft', upcoming: 'Upcoming', due: 'Due', overdue: 'Overdue', paid: 'Paid',
};

export async function setStatus(ids: string[], status: InvoiceStatus | 'auto'): Promise<{ keptPaid: number }> {
  const today = todayLocal();
  return change((records) => {
    const invoices: Invoice[] = [];
    const activity: Activity[] = [];
    let keptPaid = 0;
    for (const id of new Set(ids)) {
      const previous = records.invoices.get(id);
      if (!previous) continue;
      if (isCovered(previous)) {
        if (status !== 'paid') keptPaid++;
        continue;
      }
      const before = statusOf(previous, today);
      if (status === 'auto' ? !previous.statusOverride : status === before) continue;
      const now = stamp();
      const invoice = { ...withStatus(previous, status === 'auto' ? undefined : status, today, today), updatedAt: now };
      invoices.push(invoice);
      activity.push(logEntry(id, 'status', `${STATUS_NAMES[before]} to ${STATUS_NAMES[statusOf(invoice, today)]}`, now));
    }
    return { invoices, activity, result: { keptPaid } };
  });
}

export async function setArchived(ids: string[], archived: boolean): Promise<void> {
  await change((records) => {
    const changing = [...new Set(ids)]
      .map((id) => records.invoices.get(id))
      .filter((invoice): invoice is Invoice => invoice !== undefined && invoice.archived !== archived);
    return {
      invoices: changing.map((invoice) => ({ ...invoice, archived, updatedAt: stamp() })),
      activity: changing.map(({ id }) => logEntry(id, 'archived', archived ? 'Archived' : 'Moved back from the archive')),
      result: undefined,
    };
  });
}

export const duplicateKey = ({ customerName, number }: Pick<Invoice, 'customerName' | 'number'>): string => (
  JSON.stringify([nameKey(customerName), nameKey(number)])
);

export async function findDuplicate(
  { id, customerName, number }: Pick<Invoice, 'customerName' | 'number'> & { id?: string },
): Promise<Invoice | undefined> {
  const wanted = duplicateKey({ customerName, number });
  const found = [...openRecords().invoices.values()].find((invoice) => invoice.id !== id && duplicateKey(invoice) === wanted);
  return found && copyOf(found);
}
