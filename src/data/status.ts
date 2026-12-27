import { addDays, daysBetween, formatDate, localDateOf } from './dates';
import { lastPaidOn, listedAmount } from './payments';
import type {
  Activity, ActivityKind, Invoice, InvoiceStatus, MoneyTotal, NextAction, Overview, OverviewGroup, ReminderStage,
} from './types';

export const DUE_SOON_DAYS = 7;
export const RECENTLY_PAID_DAYS = 30;

/** Remind this many days before the due date. */
const REMIND_BEFORE_DAYS = 3;
/** Leave this many days between follow-ups. */
const FOLLOW_UP_GAP_DAYS = 7;
/** An invoice overdue for longer than this gets the later follow-up wording. */
const SHORTLY_AFTER_DAYS = 14;

/** Only what the user recorded as contact. Preparing a reminder is not contact. */
const CONTACT_KINDS: ReadonlySet<ActivityKind> = new Set(['call', 'reply', 'promise', 'contact-recorded']);
export const isContact = (kind: ActivityKind): boolean => CONTACT_KINDS.has(kind);

export function derivedStatus(dueDate: string, today: string): InvoiceStatus {
  if (today < dueDate) return 'upcoming';
  return today === dueDate ? 'due' : 'overdue';
}

export function statusOf(invoice: Invoice, today: string): InvoiceStatus {
  const { statusOverride, statusSetOn, dueDate } = invoice;
  if (!statusOverride) return derivedStatus(dueDate, today);
  // An "upcoming" or "due" set before the due date must not hide that the date has since passed.
  const lapsed = (statusOverride === 'upcoming' || statusOverride === 'due')
    && statusSetOn !== undefined && statusSetOn <= dueDate && today > dueDate;
  return lapsed ? 'overdue' : statusOverride;
}

function lastContactEntry(invoiceId: string, activity: Activity[]): Activity | undefined {
  let last: Activity | undefined;
  for (const entry of activity) {
    if (entry.invoiceId === invoiceId && isContact(entry.kind) && (!last || entry.at >= last.at)) last = entry;
  }
  return last;
}

export function lastContact(invoiceId: string, activity: Activity[]): string | undefined {
  return lastContactEntry(invoiceId, activity)?.at;
}

export function suggestedFollowUp(invoice: Invoice, activity: Activity[], today: string): string | undefined {
  const status = statusOf(invoice, today);
  if (invoice.archived || status === 'draft' || status === 'paid') return undefined;
  if (invoice.nextFollowUp) return invoice.nextFollowUp;

  const { dueDate } = invoice;
  const firstReminder = addDays(dueDate, -REMIND_BEFORE_DAYS);
  const contact = lastContact(invoice.id, activity);
  // Money that came in is as good a reason to wait as a conversation.
  const contactedOn = [contact && localDateOf(contact), lastPaidOn(invoice, { moneyOnly: true })]
    .reduce((a, b) => (!a || (b && b > a) ? b : a));

  let date = firstReminder;
  if (contactedOn && contactedOn >= dueDate) date = addDays(contactedOn, FOLLOW_UP_GAP_DAYS);
  else if (contactedOn && contactedOn >= firstReminder) date = addDays(dueDate, 1);
  return date < today ? today : date;
}

function reminderStage(invoice: Invoice, activity: Activity[], today: string): ReminderStage {
  if (statusOf(invoice, today) !== 'overdue') return 'before-due';
  const contact = lastContact(invoice.id, activity);
  const contactedSinceDue = contact !== undefined && localDateOf(contact) > invoice.dueDate;
  const longOverdue = daysBetween(invoice.dueDate, today) > SHORTLY_AFTER_DAYS;
  return contactedSinceDue || longOverdue ? 'later' : 'after-due';
}

const REMIND_LABELS: Record<ReminderStage, string> = {
  'before-due': 'Prepare a reminder',
  'after-due': 'Prepare a follow-up',
  later: 'Prepare another follow-up',
};

export function nextAction(invoice: Invoice, activity: Activity[], today: string): NextAction {
  if (invoice.archived) return { kind: 'none', label: 'Archived', now: false };
  const status = statusOf(invoice, today);
  if (status === 'paid') return { kind: 'none', label: 'Nothing to do', now: false };
  if (status === 'draft') return { kind: 'finish-draft', label: 'Finish this draft', now: true };

  const on = suggestedFollowUp(invoice, activity, today) ?? today;
  const stage = reminderStage(invoice, activity, today);
  if (on > today) return { kind: 'wait', label: `Follow up on ${formatDate(on)}`, now: false, on, stage };
  const contact = lastContactEntry(invoice.id, activity);
  const answered = contact && (lastPaidOn(invoice, { moneyOnly: true }) ?? '') >= localDateOf(contact.at);
  if (contact?.kind === 'promise' && !answered) {
    return { kind: 'check-promise', label: 'Check the promised payment', now: true, on, stage };
  }
  return { kind: 'remind', label: REMIND_LABELS[stage], now: true, on, stage };
}

export function isDueSoon(invoice: Invoice, today: string): boolean {
  if (invoice.archived) return false;
  const status = statusOf(invoice, today);
  const days = daysBetween(today, invoice.dueDate);
  return (status === 'upcoming' || status === 'due') && days >= 0 && days <= DUE_SOON_DAYS;
}

export function isRecentlyPaid(invoice: Invoice, today: string): boolean {
  if (invoice.archived || !invoice.paidOn || statusOf(invoice, today) !== 'paid') return false;
  const days = daysBetween(invoice.paidOn, today);
  return days >= 0 && days <= RECENTLY_PAID_DAYS;
}

function group(invoices: Invoice[]): OverviewGroup {
  const byCurrency = new Map<string, number>();
  for (const { currency, amountMinor } of invoices.map(listedAmount)) {
    byCurrency.set(currency, (byCurrency.get(currency) ?? 0) + amountMinor);
  }
  const totals: MoneyTotal[] = [...byCurrency]
    .map(([currency, amountMinor]) => ({ currency, amountMinor }))
    .sort((a, b) => b.amountMinor - a.amountMinor);
  return { count: invoices.length, totals, ids: invoices.map((invoice) => invoice.id) };
}

export function overview(invoices: Invoice[], today: string): Overview {
  return {
    overdue: group(invoices.filter((invoice) => !invoice.archived && statusOf(invoice, today) === 'overdue')),
    dueSoon: group(invoices.filter((invoice) => isDueSoon(invoice, today))),
    recentlyPaid: group(invoices.filter((invoice) => isRecentlyPaid(invoice, today))),
  };
}
