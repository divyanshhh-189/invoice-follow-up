import { isValidDate } from './dates';
import { isGstNumber, linesProblem, taxSummary } from './gst';
import { whatsappNumber } from './phone';
import type { InvoiceErrors, InvoiceInput } from './types';

const MAX_LINE = 200;
const MAX_TEXT = 10_000;

export function validateInvoice(invoice: InvoiceInput): InvoiceErrors {
  const errors: InvoiceErrors = {};

  if (!invoice.customerName.trim()) errors.customerName = 'Enter the customer’s name.';
  else if (invoice.customerName.length > MAX_LINE) errors.customerName = `Use ${MAX_LINE} characters or fewer.`;

  const email = invoice.customerEmail?.trim();
  if (email && (email.length > 254 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email))) {
    errors.customerEmail = 'Enter a full email address, such as name@example.com, or leave it empty.';
  }

  const phone = invoice.customerPhone?.trim();
  if (phone && !whatsappNumber(phone)) {
    errors.customerPhone = 'Enter all ten digits, or start with + and the country code. You can also leave it empty.';
  }

  if (!invoice.number.trim()) errors.number = 'Enter the invoice number.';
  else if (invoice.number.length > MAX_LINE) errors.number = `Use ${MAX_LINE} characters or fewer.`;

  if (!Number.isSafeInteger(invoice.amountMinor) || invoice.amountMinor <= 0) {
    errors.amountMinor = 'Enter an amount above zero.';
  }
  if (!/^[A-Z]{3}$/.test(invoice.currency)) errors.currency = 'Choose a currency.';

  if (!isValidDate(invoice.issueDate)) errors.issueDate = 'Enter the issue date.';
  if (!isValidDate(invoice.dueDate)) errors.dueDate = 'Enter the due date.';
  else if (!errors.issueDate && invoice.dueDate < invoice.issueDate) {
    errors.dueDate = 'The due date can’t be before the issue date.';
  }
  if (invoice.nextFollowUp && !isValidDate(invoice.nextFollowUp)) errors.nextFollowUp = 'Enter a valid date.';
  if (invoice.paidOn && !isValidDate(invoice.paidOn)) errors.paidOn = 'Enter a valid date.';

  if (invoice.notes.length > MAX_TEXT) errors.notes = `Use ${MAX_TEXT} characters or fewer.`;
  if (invoice.paymentInstructions.length > MAX_TEXT) {
    errors.paymentInstructions = `Use ${MAX_TEXT} characters or fewer.`;
  }

  const problem = linesProblem(invoice.lines, invoice.tax);
  if (problem) errors.lines = problem;
  else if (invoice.lines && invoice.tax) {
    if (invoice.currency !== 'INR') errors.currency = 'GST invoices are in Indian rupees.';
    if (invoice.tax.seller.gstin && !errors.number && !isGstNumber(invoice.number)) {
      errors.number = 'GST allows up to 16 letters, digits, hyphens and slashes, without spaces.';
    }
    if (taxSummary(invoice.lines, invoice.tax).totalMinor !== invoice.amountMinor && !errors.amountMinor) {
      errors.amountMinor = 'The amount doesn’t match the items.';
    }
  }
  return errors;
}
