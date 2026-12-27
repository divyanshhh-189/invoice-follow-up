import { addDays, daysBetween, localDateOf } from './dates';
import { nameKey } from './names';
import { balanceOf, uncovered } from './payments';
import { statusOf } from './status';
import type {
  Activity, AgeingRow, Customer, CustomerSummary, Forecast, ForecastGroup, Invoice, LateFeeTerms, MoneyTotal, Statement, StatementEntry,
} from './types';

/** Invoices a customer owes money on. */
function isOwed(invoice: Invoice, today: string): boolean {
  const status = statusOf(invoice, today);
  return !invoice.archived && status !== 'draft' && status !== 'paid';
}

function addTo(totals: MoneyTotal[], currency: string, amountMinor: number): void {
  const found = totals.find((total) => total.currency === currency);
  if (found) found.amountMinor += amountMinor;
  else totals.push({ currency, amountMinor });
}

/** Upper ends of the age groups, in days after the due date. The last group has no end. */
const AGES = [0, 30, 60, 90];
export const AGE_LABELS = ['Not yet late', '1–30 days', '31–60 days', '61–90 days', 'Over 90 days'] as const;

export function ageing(invoices: Invoice[], today: string): AgeingRow[] {
  const rows = new Map<string, AgeingRow>();
  for (const invoice of invoices.filter((one) => isOwed(one, today))) {
    const key = `${invoice.currency} ${nameKey(invoice.customerName)}`;
    const row = rows.get(key)
      ?? { customer: invoice.customerName, currency: invoice.currency, buckets: [0, 0, 0, 0, 0], totalMinor: 0 };
    const late = daysBetween(invoice.dueDate, today);
    const found = AGES.findIndex((end) => late <= end);
    const balance = balanceOf(invoice);
    row.buckets[found < 0 ? AGES.length : found]! += balance;
    row.totalMinor += balance;
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => b.totalMinor - a.totalMinor);
}

/** Below this many paid invoices there is no telling what is usual. */
const ENOUGH_PAID = 2;
/** Usually this late or later earns a mark. */
const PAYS_LATE_DAYS = 7;

/** The middle value, so that one odd invoice does not decide it. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const value = sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
  return Math.sign(value) * Math.round(Math.abs(value));
}

function usualDaysLate(invoices: Invoice[]): number | undefined {
  const late = invoices.filter((invoice) => invoice.statusOverride === 'paid' && invoice.paidOn)
    .map((invoice) => daysBetween(invoice.dueDate, invoice.paidOn!));
  return late.length >= ENOUGH_PAID ? median(late) : undefined;
}

function isBroken({ at, promisedFor }: Activity, invoice: Invoice, today: string): boolean {
  if (!promisedFor || promisedFor >= today) return false;
  if (invoice.statusOverride === 'paid' && (!invoice.paidOn || invoice.paidOn <= promisedFor)) return false;
  const madeOn = localDateOf(at);
  return !invoice.payments?.some(({ on, receivedMinor }) => receivedMinor > 0 && on >= madeOn && on <= promisedFor);
}

/** Everyone with an invoice or a saved entry, by name. */
export function customerSummaries(
  invoices: Invoice[], customers: readonly Customer[], activity: Activity[], today: string,
): CustomerSummary[] {
  const groups = new Map<string, { name: string; details?: Customer; invoices: Invoice[] }>();
  for (const details of customers) groups.set(nameKey(details.name), { name: details.name, details, invoices: [] });
  for (const invoice of invoices) {
    const key = nameKey(invoice.customerName);
    const group = groups.get(key) ?? { name: invoice.customerName, invoices: [] };
    group.invoices.push(invoice);
    groups.set(key, group);
  }
  const promises = Map.groupBy(activity.filter(({ promisedFor }) => promisedFor), ({ invoiceId }) => invoiceId);
  return [...groups].map(([key, group]): CustomerSummary => {
    const owed: MoneyTotal[] = [];
    const overdue: MoneyTotal[] = [];
    let brokenPromises = 0;
    for (const invoice of group.invoices) {
      brokenPromises += (promises.get(invoice.id) ?? []).filter((promise) => isBroken(promise, invoice, today)).length;
      if (!isOwed(invoice, today)) continue;
      addTo(owed, invoice.currency, balanceOf(invoice));
      if (statusOf(invoice, today) === 'overdue') addTo(overdue, invoice.currency, balanceOf(invoice));
    }
    const usual = usualDaysLate(group.invoices);
    return {
      key, name: group.name, ...(group.details && { details: group.details }), invoiceCount: group.invoices.length,
      owed, overdue, ...(usual !== undefined && { usualDaysLate: usual }), paysLate: (usual ?? 0) >= PAYS_LATE_DAYS, brokenPromises,
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

const FORECAST_WEEKS = 6;

/**
 * When open invoices may be paid: on the date the customer last promised, else on the due date moved by how late
 * they usually are. Money whose expected date has gone by is listed apart, as nothing says when it will come.
 */
export function forecast(invoices: Invoice[], activity: Activity[], today: string): Forecast {
  const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  const monday = addDays(today, -weekday);
  const weeks = Array.from({ length: FORECAST_WEEKS }, (_, week) => ({
    from: week ? addDays(monday, week * 7) : today, to: addDays(monday, week * 7 + 6), totals: [] as MoneyTotal[], ids: [] as string[],
  }));
  const undated: ForecastGroup = { totals: [], ids: [] };
  const later: ForecastGroup = { totals: [], ids: [] };
  const habits = new Map([...Map.groupBy(invoices, ({ customerName }) => nameKey(customerName))]
    .map(([key, group]) => [key, Math.max(0, usualDaysLate(group) ?? 0)]));
  const promised = new Map<string, Activity>();
  for (const entry of activity) {
    const last = promised.get(entry.invoiceId);
    if (entry.promisedFor && (!last || entry.at >= last.at)) promised.set(entry.invoiceId, entry);
  }
  for (const invoice of invoices.filter((one) => isOwed(one, today))) {
    const promise = promised.get(invoice.id)?.promisedFor;
    const expected = promise && promise >= today ? promise : addDays(invoice.dueDate, habits.get(nameKey(invoice.customerName)) ?? 0);
    const group = expected < today ? undated : weeks.find(({ to }) => expected <= to) ?? later;
    addTo(group.totals, invoice.currency, balanceOf(invoice));
    group.ids.push(invoice.id);
  }
  return { weeks, undated, later };
}

/** Simple interest from the due date on what was still owed each day. Never added to the invoice itself. */
export function lateFee(invoice: Invoice, { percentPerYear, graceDays }: LateFeeTerms, today: string): number {
  if (!isOwed(invoice, today) || daysBetween(invoice.dueDate, today) <= graceDays) return 0;
  let owed = invoice.amountMinor;
  let from = invoice.dueDate;
  let minorDays = 0;
  for (const { on, receivedMinor, tdsMinor } of [...invoice.payments ?? []].sort((a, b) => (a.on < b.on ? -1 : 1))) {
    if (on > from && on <= today) {
      minorDays += owed * daysBetween(from, on);
      from = on;
    }
    owed -= receivedMinor + tdsMinor;
  }
  minorDays += owed * daysBetween(from, today);
  return Math.round((minorDays * percentPerYear) / 36_500);
}

/** What was charged and paid between two dates, for each currency. Drafts are left out. */
export function statement(invoices: Invoice[], from: string, to: string): Statement[] {
  const byCurrency = new Map<string, Omit<StatementEntry, 'balanceMinor'>[]>();
  for (const invoice of invoices) {
    if (invoice.statusOverride === 'draft') continue;
    const { number, currency, amountMinor, issueDate } = invoice;
    const entries = byCurrency.get(currency) ?? [];
    byCurrency.set(currency, entries);
    entries.push({ on: issueDate, text: `Invoice ${number}`, chargeMinor: amountMinor, creditMinor: 0 });
    for (const { on, receivedMinor, tdsMinor } of invoice.payments ?? []) {
      if (receivedMinor) entries.push({ on, text: `Payment for ${number}`, chargeMinor: 0, creditMinor: receivedMinor });
      if (tdsMinor) entries.push({ on, text: `TDS deducted on ${number}`, chargeMinor: 0, creditMinor: tdsMinor });
    }
    const rest = uncovered(invoice);
    if (invoice.statusOverride === 'paid' && rest > 0) {
      const text = `${number} marked paid${invoice.paidOn ? '' : ' (date not recorded)'}`;
      entries.push({ on: invoice.paidOn ?? issueDate, text, chargeMinor: 0, creditMinor: rest });
    }
  }
  return [...byCurrency].map(([currency, all]): Statement => {
    let balanceMinor = 0;
    for (const { on, chargeMinor, creditMinor } of all) if (on < from) balanceMinor += chargeMinor - creditMinor;
    const openingMinor = balanceMinor;
    const entries = all.filter(({ on }) => on >= from && on <= to)
      .sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : Number(b.chargeMinor > 0) - Number(a.chargeMinor > 0)))
      .map((entry) => ({ ...entry, balanceMinor: balanceMinor += entry.chargeMinor - entry.creditMinor }));
    return { currency, openingMinor, entries, closingMinor: balanceMinor };
  }).filter(({ openingMinor, entries }) => openingMinor !== 0 || entries.length > 0);
}
