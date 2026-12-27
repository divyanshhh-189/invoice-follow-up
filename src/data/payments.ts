import { isValidDate } from './dates';
import type { Invoice, MoneyTotal, Payment, PaymentInput } from './types';

const MAX_NOTE = 1000;

/** Everything recorded against an invoice, whatever its status. */
export function paidSoFar(invoice: Invoice): { receivedMinor: number; tdsMinor: number } {
  const totals = { receivedMinor: 0, tdsMinor: 0 };
  for (const { receivedMinor, tdsMinor } of invoice.payments ?? []) {
    totals.receivedMinor += receivedMinor;
    totals.tdsMinor += tdsMinor;
  }
  return totals;
}

/** The part of the amount that no payment covers, even if the invoice was marked paid by hand. */
export function uncovered(invoice: Invoice): number {
  const { receivedMinor, tdsMinor } = paidSoFar(invoice);
  return invoice.amountMinor - receivedMinor - tdsMinor;
}

/** What the customer still owes. */
export function balanceOf(invoice: Invoice): number {
  return invoice.statusOverride === 'paid' ? 0 : uncovered(invoice);
}

/** True when recorded payments cover the whole amount. */
export const isCovered = (invoice: Invoice): boolean => Boolean(invoice.payments?.length) && uncovered(invoice) <= 0;

/** The figure to list an invoice under: what is owed while it is open, the full amount once paid. */
export function listedAmount(invoice: Invoice): MoneyTotal {
  return { currency: invoice.currency, amountMinor: balanceOf(invoice) || invoice.amountMinor };
}

/** Date of the latest entry; with `moneyOnly`, of the latest that brought in money and not just TDS. */
export function lastPaidOn(invoice: Invoice, { moneyOnly = false } = {}): string | undefined {
  return (invoice.payments ?? [])
    .filter((payment) => !moneyOnly || payment.receivedMinor > 0)
    .reduce<string | undefined>((latest, { on }) => (!latest || on > latest ? on : latest), undefined);
}

export function isValidPayment(payment: PaymentInput): boolean {
  const amounts = [payment.receivedMinor, payment.tdsMinor];
  return amounts.every((amount) => Number.isSafeInteger(amount) && amount >= 0) && amounts.some((amount) => amount > 0)
    && isValidDate(payment.on) && typeof payment.note === 'string' && payment.note.length <= MAX_NOTE;
}

/** For records from a file: every payment is sound and together they do not exceed the amount. */
export function hasValidPayments(invoice: Invoice): boolean {
  const { payments } = invoice;
  if (payments === undefined) return true;
  return Array.isArray(payments)
    && payments.every((payment: Payment | null) => typeof payment?.id === 'string' && isValidPayment(payment))
    && uncovered(invoice) >= 0;
}
