import { localDateOf, todayLocal } from './dates';
import { toAmountText } from './money';
import { balanceOf, paidSoFar } from './payments';
import { listActivity, listInvoices } from './records';
import { lastContact, statusOf } from './status';

const HEADER = [
  'Customer', 'Email', 'Invoice number', 'Amount', 'Currency', 'Issue date', 'Due date', 'Status', 'Paid on',
  'Next follow-up', 'Last contact', 'Archived', 'Notes', 'Payment instructions',
  // Newer columns go last, so spreadsheets built on an earlier export keep working.
  'Phone', 'Received', 'TDS deducted', 'Balance due',
];

/** A leading apostrophe stops spreadsheets from running text as a formula. */
function cell(text: string): string {
  const safe = /^\s*[=+\-@]/.test(text) || /^[\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export async function exportCsv(ids?: string[]): Promise<Blob> {
  const chosen = ids && new Set(ids);
  const today = todayLocal();
  const activity = await listActivity();
  const rows = (await listInvoices())
    .filter((invoice) => !chosen || chosen.has(invoice.id))
    .map((invoice) => {
      const contact = lastContact(invoice.id, activity);
      const { receivedMinor, tdsMinor } = paidSoFar(invoice);
      const money = (minor: number) => toAmountText(minor, invoice.currency);
      return [
        invoice.customerName, invoice.customerEmail ?? '', invoice.number,
        money(invoice.amountMinor), invoice.currency, invoice.issueDate, invoice.dueDate,
        statusOf(invoice, today), invoice.paidOn ?? '', invoice.nextFollowUp ?? '', contact ? localDateOf(contact) : '',
        invoice.archived ? 'yes' : 'no', invoice.notes, invoice.paymentInstructions,
        invoice.customerPhone ?? '', money(receivedMinor), money(tdsMinor), money(balanceOf(invoice)),
      ];
    });
  const text = [HEADER, ...rows].map((row) => row.map(cell).join(',')).join('\r\n');
  // The byte order mark makes Excel read accented letters correctly.
  return new Blob(['\uFEFF', text, '\r\n'], { type: 'text/csv;charset=utf-8' });
}
