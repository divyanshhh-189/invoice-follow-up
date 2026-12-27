import { daysBetween, formatDate, type Invoice, type InvoiceStatus } from '../../data';

const days = (count: number) => `${count} ${count === 1 ? 'day' : 'days'}`;

/** How the due date relates to today, in a few words. Paid invoices say when they were paid. */
export function dueTiming(invoice: Invoice, status: InvoiceStatus, today: string): string {
  if (status === 'paid') return invoice.paidOn ? `Paid ${formatDate(invoice.paidOn)}` : 'Paid';
  const away = daysBetween(today, invoice.dueDate);
  if (status === 'draft') return 'Not issued yet';
  if (away === 0) return 'Today';
  if (away === 1) return 'Tomorrow';
  return away > 0 ? `In ${days(away)}` : `${days(-away)} late`;
}
