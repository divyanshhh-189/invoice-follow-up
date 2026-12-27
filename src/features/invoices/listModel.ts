import {
  isDueSoon, isRecentlyPaid, lastContact, listedAmount, localDateOf, nextAction, statusOf,
  DUE_SOON_DAYS, RECENTLY_PAID_DAYS,
  type Activity, type Invoice, type InvoiceStatus, type NextAction,
} from '../../data';

export type ListFilter = 'open' | 'all' | InvoiceStatus | 'due-soon' | 'recently-paid' | 'archived';
export type SortKey = 'due' | 'amount' | 'customer' | 'follow-up';
export type SortDirection = 'asc' | 'desc';

export interface ListState {
  filter: ListFilter;
  search: string;
  sort: SortKey;
  direction: SortDirection;
}

export const INITIAL_LIST: ListState = { filter: 'open', search: '', sort: 'due', direction: 'asc' };

/** The filters that are always on show, in the order they need attention. */
export const FILTER_TABS: { value: ListFilter; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'due', label: 'Due' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'draft', label: 'Draft' },
  { value: 'paid', label: 'Paid' },
  { value: 'all', label: 'All' },
  { value: 'archived', label: 'Archived' },
];

/** Filters reached from the overview. They show as a tab only while in use. */
export const PRESET_LABELS: Partial<Record<ListFilter, string>> = {
  'due-soon': `Due within ${DUE_SOON_DAYS} days`,
  'recently-paid': `Paid in the last ${RECENTLY_PAID_DAYS} days`,
};

/** The direction that is most useful when a sort is first picked. */
export const DEFAULT_DIRECTION: Record<SortKey, SortDirection> = {
  due: 'asc', amount: 'desc', customer: 'asc', 'follow-up': 'asc',
};

export interface InvoiceRow {
  invoice: Invoice;
  status: InvoiceStatus;
  action: NextAction;
  /** Local date of the last contact the user recorded. */
  lastFollowUp?: string;
  /** Timestamp behind `lastFollowUp`, for sorting. */
  lastFollowUpAt?: string;
}

export function buildRows(invoices: Invoice[], activity: Activity[], today: string): InvoiceRow[] {
  const byInvoice = new Map<string, Activity[]>();
  for (const entry of activity) {
    const list = byInvoice.get(entry.invoiceId);
    if (list) list.push(entry);
    else byInvoice.set(entry.invoiceId, [entry]);
  }
  return invoices.map((invoice) => {
    const own = byInvoice.get(invoice.id) ?? [];
    const lastFollowUpAt = lastContact(invoice.id, own);
    return {
      invoice,
      status: statusOf(invoice, today),
      action: nextAction(invoice, own, today),
      lastFollowUpAt,
      lastFollowUp: lastFollowUpAt && localDateOf(lastFollowUpAt),
    };
  });
}

export function matchesFilter(row: InvoiceRow, filter: ListFilter, today: string): boolean {
  if (filter === 'archived') return row.invoice.archived;
  if (row.invoice.archived) return false;
  switch (filter) {
    case 'all': return true;
    case 'open': return row.status !== 'paid';
    case 'due-soon': return isDueSoon(row.invoice, today);
    case 'recently-paid': return isRecentlyPaid(row.invoice, today);
    default: return row.status === filter;
  }
}

/** Lower case, without accents, so "jose" finds "José". */
function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** Every word must appear in the customer, invoice number or notes. */
export function matchesSearch(invoice: Invoice, search: string): boolean {
  const words = fold(search).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const text = fold(`${invoice.customerName}\n${invoice.number}\n${invoice.notes}`);
  return words.every((word) => text.includes(word));
}

const byText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });

export function sortRows(rows: InvoiceRow[], sort: SortKey, direction: SortDirection): InvoiceRow[] {
  const sign = direction === 'asc' ? 1 : -1;
  const tieBreak = (a: InvoiceRow, b: InvoiceRow) =>
    byText(a.invoice.dueDate, b.invoice.dueDate)
    || byText(a.invoice.customerName, b.invoice.customerName)
    || byText(a.invoice.number, b.invoice.number);

  return [...rows].sort((a, b) => {
    let order = 0;
    switch (sort) {
      case 'due':
        order = sign * byText(a.invoice.dueDate, b.invoice.dueDate);
        break;
      case 'customer':
        order = sign * byText(a.invoice.customerName, b.invoice.customerName);
        break;
      case 'amount':
        // Amounts in different currencies can't be compared, so currencies stay grouped.
        order = byText(a.invoice.currency, b.invoice.currency)
          || sign * (listedAmount(a.invoice).amountMinor - listedAmount(b.invoice).amountMinor);
        break;
      case 'follow-up': {
        // Never contacted counts as the longest ago.
        const left = a.lastFollowUpAt ? Date.parse(a.lastFollowUpAt) : 0;
        const right = b.lastFollowUpAt ? Date.parse(b.lastFollowUpAt) : 0;
        order = sign * (left - right);
        break;
      }
    }
    return order || tieBreak(a, b);
  });
}

export function visibleRows(rows: InvoiceRow[], state: ListState, today: string): InvoiceRow[] {
  return sortRows(
    rows.filter((row) => matchesFilter(row, state.filter, today) && matchesSearch(row.invoice, state.search)),
    state.sort,
    state.direction,
  );
}

export function countByFilter(rows: InvoiceRow[], filters: ListFilter[], today: string): Map<ListFilter, number> {
  return new Map(filters.map((filter) => [filter, rows.filter((row) => matchesFilter(row, filter, today)).length]));
}
