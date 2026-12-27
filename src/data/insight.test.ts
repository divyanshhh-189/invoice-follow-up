import { describe, expect, it } from 'vitest';
import { ageing, customerSummaries, forecast, lateFee, statement, type Activity, type Payment } from './index';
import { makeActivity, makeInvoice } from './test-utils';

const today = '2026-07-15';
const pay = (on: string, receivedMinor: number, tdsMinor = 0): Payment => ({ id: on, on, receivedMinor, tdsMinor, note: '' });
const promise = (date: string, promisedFor: string, invoiceId = 'inv-1'): Activity => ({ ...makeActivity(date, 'promise', invoiceId), promisedFor });

describe('ageing', () => {
  it('sorts what is owed by days late, per customer and currency', () => {
    const rows = ageing([
      makeInvoice({ id: 'a', amountMinor: 100, dueDate: '2026-07-15' }),
      makeInvoice({ id: 'b', amountMinor: 200, dueDate: '2026-07-14' }),
      makeInvoice({ id: 'c', amountMinor: 300, dueDate: '2026-06-15', payments: [pay('2026-06-20', 50)] }),
      makeInvoice({ id: 'd', amountMinor: 400, dueDate: '2026-06-14', customerName: 'MARROW  & Pine' }),
      makeInvoice({ id: 'e', amountMinor: 500, dueDate: '2026-04-15' }),
      makeInvoice({ id: 'f', amountMinor: 9, dueDate: '2026-04-15', currency: 'EUR' }),
      makeInvoice({ id: 'g', statusOverride: 'paid' }), makeInvoice({ id: 'h', statusOverride: 'draft' }), makeInvoice({ id: 'i', archived: true }),
    ], today);
    expect(rows).toEqual([
      { customer: 'Marrow & Pine', currency: 'EUR', buckets: [0, 0, 0, 0, 9], totalMinor: 9 },
      { customer: 'Marrow & Pine', currency: 'USD', buckets: [100, 200 + 250, 400, 0, 500], totalMinor: 1450 },
    ].sort((a, b) => b.totalMinor - a.totalMinor));
  });
});

describe('customer habits', () => {
  const paid = (id: string, paidOn: string) => makeInvoice({ id, statusOverride: 'paid', paidOn });
  const only = (...args: Parameters<typeof customerSummaries>) => customerSummaries(...args)[0]!;
  it('says how late a customer usually pays, once there is enough to go on', () => {
    expect(only([paid('a', '2026-06-30'), paid('b', '2026-06-25')], [], [], today).usualDaysLate).toBe(13);
    expect(only([paid('a', '2026-06-30')], [], [], today).usualDaysLate).toBeUndefined();
    expect(only([paid('a', '2026-06-10'), paid('b', '2026-06-01')], [], [], today).usualDaysLate).toBe(-10);
  });
  it('counts a promise as broken only when its date passed without any payment', () => {
    const count = (activity: Activity[], payments?: Payment[]) => only([makeInvoice({ payments })], [], activity, today).brokenPromises;
    expect(count([promise('2026-07-01', '2026-07-10')])).toBe(1);
    expect(count([promise('2026-07-01', '2026-07-15')])).toBe(0);
    expect(count([promise('2026-07-01', '2026-07-10')], [pay('2026-07-09', 5)])).toBe(0);
    expect(count([promise('2026-07-01', '2026-07-10')], [pay('2026-06-20', 5)])).toBe(1);
    expect(count([makeActivity('2026-07-01', 'promise')])).toBe(0);
  });
  it('includes saved customers without invoices, and totals what is owed', () => {
    const customer = { kind: 'customer', id: 'c', updatedAt: '', name: 'New Co', email: '', phone: '', address: '', gstin: '', stateCode: '', notes: '' } as const;
    const all = customerSummaries([makeInvoice({ amountMinor: 70, dueDate: '2026-07-01' })], [customer], [], today);
    expect(all.map(({ name }) => name)).toEqual(['Marrow & Pine', 'New Co']);
    expect(all[0]).toMatchObject({ owed: [{ currency: 'USD', amountMinor: 70 }], overdue: [{ currency: 'USD', amountMinor: 70 }] });
    expect(all[1]!.details).toBe(customer);
  });
});

describe('forecast', () => {
  it('uses a promise first, then the due date moved by the customer’s habit, and never guesses for overdue money', () => {
    const { weeks, undated, later } = forecast([
      makeInvoice({ id: 'promised', amountMinor: 1, dueDate: '2026-07-01' }),
      makeInvoice({ id: 'soon', amountMinor: 2, dueDate: '2026-07-20', customerName: 'Prompt' }),
      makeInvoice({ id: 'slow', amountMinor: 4, dueDate: '2026-07-20', customerName: 'Slow' }),
      ...['x', 'y'].map((id) => makeInvoice({ id, customerName: 'Slow', statusOverride: 'paid', paidOn: '2026-06-25' })),
      makeInvoice({ id: 'late', amountMinor: 8, dueDate: '2026-07-01', customerName: 'Other' }),
      makeInvoice({ id: 'far', amountMinor: 16, dueDate: '2027-07-01', customerName: 'Other' }),
    ], [promise('2026-07-10', '2026-07-17', 'promised')], today);
    expect(weeks).toHaveLength(6);
    expect(weeks[0]).toMatchObject({ from: '2026-07-15', to: '2026-07-19', totals: [{ currency: 'USD', amountMinor: 1 }] });
    expect(weeks[1]).toMatchObject({ from: '2026-07-20', to: '2026-07-26', totals: [{ currency: 'USD', amountMinor: 2 }] });
    expect(weeks[2]).toMatchObject({ totals: [{ currency: 'USD', amountMinor: 4 }] });
    expect(undated.totals).toEqual([{ currency: 'USD', amountMinor: 8 }]);
    expect(later.totals).toEqual([{ currency: 'USD', amountMinor: 16 }]);
  });
});

describe('late fee', () => {
  const terms = { percentPerYear: 36.5, graceDays: 0 };
  it('is simple interest on what was still owed each day', () => {
    const invoice = makeInvoice({ amountMinor: 100000, dueDate: '2026-07-05' });
    expect(lateFee(invoice, terms, today)).toBe(1000);
    expect(lateFee({ ...invoice, payments: [pay('2026-07-10', 50000)] }, terms, today)).toBe(750);
    expect(lateFee({ ...invoice, payments: [pay('2026-07-01', 50000)] }, terms, today)).toBe(500);
  });
  it('waits for the days of grace, then counts from the due date', () => {
    const invoice = makeInvoice({ amountMinor: 100000, dueDate: '2026-07-05' });
    expect(lateFee(invoice, { ...terms, graceDays: 10 }, today)).toBe(0);
    expect(lateFee(invoice, { ...terms, graceDays: 9 }, today)).toBe(1000);
  });
  it('is nothing for paid, draft and archived invoices', () => {
    for (const patch of [{ statusOverride: 'paid' }, { statusOverride: 'draft' }, { archived: true }] as const) {
      expect(lateFee(makeInvoice({ dueDate: '2026-07-01', ...patch }), terms, today)).toBe(0);
    }
  });
});

describe('statement', () => {
  it('runs from an opening balance to a closing one, in one currency at a time', () => {
    const [usd, eur] = statement([
      makeInvoice({ id: 'a', number: 'A', amountMinor: 100, issueDate: '2026-05-01', payments: [pay('2026-05-20', 30), pay('2026-06-05', 10, 5)] }),
      makeInvoice({ id: 'b', number: 'B', amountMinor: 200, issueDate: '2026-06-10', statusOverride: 'paid', paidOn: '2026-06-20' }),
      makeInvoice({ id: 'c', amountMinor: 7, issueDate: '2026-06-10', currency: 'EUR' }),
      makeInvoice({ id: 'd', amountMinor: 9, issueDate: '2026-06-10', statusOverride: 'draft' }),
    ], '2026-06-01', '2026-06-30');
    expect(usd).toMatchObject({ currency: 'USD', openingMinor: 70, closingMinor: 55 });
    expect(usd!.entries.map(({ on, text, chargeMinor, creditMinor, balanceMinor }) => [on, text, chargeMinor, creditMinor, balanceMinor])).toEqual([
      ['2026-06-05', 'Payment for A', 0, 10, 60], ['2026-06-05', 'TDS deducted on A', 0, 5, 55],
      ['2026-06-10', 'Invoice B', 200, 0, 255], ['2026-06-20', 'B marked paid', 0, 200, 55],
    ]);
    expect(eur).toMatchObject({ currency: 'EUR', openingMinor: 0, closingMinor: 7 });
  });
});
