import { describe, expect, it } from 'vitest';
import type { Invoice } from '../../data';
import { findHeader, guessDateOrder, guessMapping, parseDate, planImport, type Options } from './importModel';

const TODAY = '2026-12-27';
const HEADER = ['Customer', 'Invoice No.', 'Amount', 'Invoice Date', 'Due Date'];
const plan = (header: string[], row: string[], patch: Partial<Options> = {}, existing: Invoice[] = []) => (
  planImport([header, row], 0, { mapping: guessMapping(header), order: 'dmy', currency: 'INR', termDays: 30, paymentInstructions: '', ...patch }, existing, TODAY)[0]!
);
const base = ['Asha Traders', 'A-1', '1,25,000.50', '01/12/2026', '15/12/2026'];

describe('finding columns', () => {
  it('skips title rows above the header, as in accounting exports', () => {
    expect(findHeader([['My Company'], ['Bills Receivable'], [''], ['Date', 'Ref. No.', "Party's Name", 'Pending Amount', 'Due on'], ['1']])).toBe(3);
  });
  it('uses the first filled row when no name is familiar', () => {
    expect(findHeader([[''], ['foo', 'bar'], ['1', '2']])).toBe(1);
  });
  it('matches common names once each', () => {
    expect(guessMapping(['Date', 'Ref. No.', "Party's Name", 'Pending Amount', 'Due on', 'Mobile', 'Amount received', 'TDS']))
      .toEqual({ issueDate: 0, number: 1, customerName: 2, amount: 3, dueDate: 4, customerPhone: 5, received: 6, tds: 7 });
  });
  it('prefers the invoice amount to other money columns', () => {
    expect(guessMapping(['Balance', 'Amount', 'Customer']).amount).toBe(1);
  });
  it('knows every column of this app’s own export', () => {
    const mapping = guessMapping(['Customer', 'Email', 'Invoice number', 'Amount', 'Currency', 'Issue date', 'Due date', 'Status', 'Paid on',
      'Next follow-up', 'Last contact', 'Archived', 'Notes', 'Payment instructions', 'Phone', 'Received', 'TDS deducted', 'Balance due']);
    expect(mapping).toEqual({ customerName: 0, customerEmail: 1, number: 2, amount: 3, currency: 4, issueDate: 5, dueDate: 6, status: 7,
      paidOn: 8, notes: 12, paymentInstructions: 13, customerPhone: 14, received: 15, tds: 16 });
  });
});

describe('dates', () => {
  it.each([
    ['2026-12-01', '2026-12-01'], ['1/12/2026', '2026-12-01'], ['01-12-26', '2026-12-01'], ['1.12.2026', '2026-12-01'],
    ['1-Dec-2026', '2026-12-01'], ['1 December 2026', '2026-12-01'], ['Dec 1, 2026', '2026-12-01'], ['2026/12/01', '2026-12-01'],
    ['2026-12-01 00:00:00', '2026-12-01'], ['1-Sept-26', '2026-09-01'],
  ])('reads %s', (text, expected) => expect(parseDate(text, 'dmy')).toBe(expected));
  it.each(['', '31/02/2026', '46022', 'soon', '1-Foo-2026'])('refuses "%s"', (text) => expect(parseDate(text, 'dmy')).toBeUndefined());
  it('follows the order given', () => expect(parseDate('01/12/2026', 'mdy')).toBe('2026-01-12'));
  it('works out the order when the dates show it, and otherwise says so', () => {
    expect(guessDateOrder(['01/02/2026', '12/25/2026'])).toEqual({ order: 'mdy', certain: true });
    expect(guessDateOrder(['01/02/2026', '25/12/2026'])).toEqual({ order: 'dmy', certain: true });
    expect(guessDateOrder(['01/02/2026'])).toEqual({ order: 'dmy', certain: false });
    expect(guessDateOrder(['2026-02-01', '3-Mar-2026'])).toEqual({ order: 'dmy', certain: true });
  });
});

describe('planning rows', () => {
  it('turns a row into an invoice', () => {
    expect(plan(HEADER, base)).toMatchObject({
      row: 2, state: 'ready',
      item: { invoice: { customerName: 'Asha Traders', number: 'A-1', amountMinor: 12500050, currency: 'INR', issueDate: '2026-12-01', dueDate: '2026-12-15' } },
    });
  });
  it('works out a missing due date from the payment terms', () => {
    expect(plan(HEADER, [...base.slice(0, 4), '']).item?.invoice.dueDate).toBe('2026-12-31');
    expect(plan(HEADER, [...base.slice(0, 4), 'soon'])).toMatchObject({ state: 'problem' });
  });
  it.each([
    ['₹ 500', 50000, 'INR'], ['Rs. 500/-', 50000, 'INR'], ['?500.00', 50000, 'INR'], ['500.0000', 50000, 'INR'], ['500 Dr', 50000, 'INR'],
    ['$500', 50000, 'USD'], ['EUR 500', 50000, 'EUR'],
  ])('reads the amount %s', (amount, amountMinor, currency) => {
    expect(plan(HEADER, [base[0]!, 'A-1', amount, ...base.slice(3)]).item?.invoice).toMatchObject({ amountMinor, currency });
  });
  it.each(['', '-500', '(500)', '1.250,50', 'abc', '500 Cr', '0'])('reports the amount "%s"', (amount) => {
    const row = plan(HEADER, [base[0]!, 'A-1', amount, ...base.slice(3)]);
    expect(row).toMatchObject({ state: 'problem', problems: [expect.stringMatching(/amount/i)] });
    expect(row).not.toHaveProperty('item');
  });
  it('records what was already paid', () => {
    const header = [...HEADER, 'Received', 'TDS', 'Paid on'];
    expect(plan(header, [...base, '1,00,000', '12,500.05', '10/12/2026']).item?.payment)
      .toMatchObject({ on: '2026-12-10', receivedMinor: 10000000, tdsMinor: 1250005 });
    expect(plan(header, [...base, '', '-', '']).item).not.toHaveProperty('payment');
    expect(plan(header, [...base, '500', '', '']).item?.payment).toMatchObject({ on: '2026-12-01', note: expect.stringContaining('no payment date') });
    expect(plan(header, [...base, '1,25,001', '', ''])).toMatchObject({ state: 'problem' });
    expect(plan(header, [...base, '500', '', '10/12/2027'])).toMatchObject({ state: 'problem' });
  });
  it('reads paid, draft and cancelled, and leaves the rest to the dates', () => {
    const header = [...HEADER, 'Status'];
    expect(plan(header, [...base, 'PAID']).item?.invoice).toMatchObject({ statusOverride: 'paid' });
    expect(plan(header, [...base, 'Draft']).item?.invoice).toMatchObject({ statusOverride: 'draft' });
    expect(plan(header, [...base, 'Unpaid']).item?.invoice.statusOverride).toBeUndefined();
    expect(plan(header, [...base, 'Cancelled'])).toMatchObject({ state: 'problem' });
  });
  it('leaves out an unusable email or phone and says so', () => {
    const row = plan([...HEADER, 'Email', 'Mobile'], [...base, 'a@x.example; b@x.example', '9.19E+11']);
    expect(row.state).toBe('ready');
    expect(row.left).toHaveLength(2);
    expect(row.item?.invoice).toMatchObject({ customerEmail: undefined, customerPhone: undefined });
  });
  it('skips invoices already in the app or repeated in the file', () => {
    const existing = { customerName: 'asha  traders', number: 'a-1' } as Invoice;
    expect(plan(HEADER, base, {}, [existing]).state).toBe('duplicate');
    const rows = planImport([HEADER, base, [''], base], 0, { mapping: guessMapping(HEADER), order: 'dmy', currency: 'INR', termDays: 30, paymentInstructions: '' }, [], TODAY);
    expect(rows.map(({ row, state }) => [row, state])).toEqual([[2, 'ready'], [4, 'duplicate']]);
  });
  it('names each missing column value', () => {
    expect(plan(HEADER, ['', '', '5', '', '']).problems).toHaveLength(3);
  });
  it('uses the instructions given when the file has none', () => {
    expect(plan(HEADER, base, { paymentInstructions: 'UPI' }).item?.invoice.paymentInstructions).toBe('UPI');
  });
});
