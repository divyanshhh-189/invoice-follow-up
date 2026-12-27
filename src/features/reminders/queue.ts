import { statusOf, type Invoice } from '../../data';

/** The picked invoices that a reminder makes sense for: not paid, not a draft, not archived. Order is kept. */
export function reminderQueue(invoices: Invoice[], picked: string[], today: string): string[] {
  const byId = new Map(invoices.map((invoice) => [invoice.id, invoice]));
  return [...new Set(picked)].filter((id) => {
    const invoice = byId.get(id);
    if (!invoice || invoice.archived) return false;
    const status = statusOf(invoice, today);
    return status !== 'paid' && status !== 'draft';
  });
}
