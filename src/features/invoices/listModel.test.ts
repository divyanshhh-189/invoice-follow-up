import { describe, expect, it } from 'vitest';
import type { Activity, Invoice } from '../../data';
import { INITIAL_LIST, buildRows, countByFilter, matchesSearch, visibleRows, type ListState } from './listModel';

const TODAY = '2026-12-26';

const invoice = (id: string, patch: Partial<Invoice> = {}): Invoice => ({
  id, customerName: `Customer ${id}`, number: id, amountMinor: 10000, currency: 'USD',
  issueDate: '2026-11-01', dueDate: TODAY, notes: '', paymentInstructions: '',
  archived: false, isSample: false, createdAt: '2026-11-01T09:00:00Z', updatedAt: '2026-11-01T09:00:00Z', ...patch,
});
const call = (invoiceId: string, at: string): Activity => ({ id: `${invoiceId}-${at}`, invoiceId, at, kind: 'call', text: '' });

const invoices = [
  invoice('late', { dueDate: '2026-12-10', amountMinor: 500 }),
  invoice('today'),
  invoice('soon', { dueDate: '2026-12-30', amountMinor: 90000, currency: 'JPY' }),
  invoice('far', { dueDate: '2027-02-10', amountMinor: 20000, currency: 'JPY' }),
  invoice('draft', { statusOverride: 'draft' }),
  invoice('paid', { statusOverride: 'paid', paidOn: '2026-12-20', dueDate: '2026-12-15' }),
  invoice('old-paid', { statusOverride: 'paid', paidOn: '2026-06-20', dueDate: '2026-06-15' }),
  invoice('archived', { archived: true, dueDate: '2026-12-01' }),
];
const rows = buildRows(invoices, [call('today', '2026-12-20T10:00:00Z'), call('late', '2026-12-22T10:00:00Z')], TODAY);
const ids = (patch: Partial<ListState>) => visibleRows(rows, { ...INITIAL_LIST, ...patch }, TODAY).map((row) => row.invoice.id);

describe('filters', () => {
  it('opens on unpaid invoices, earliest due date first', () => {
    expect(ids({})).toEqual(['late', 'draft', 'today', 'soon', 'far']);
  });
  it.each([
    ['overdue', ['late']], ['due', ['today']], ['upcoming', ['soon', 'far']], ['draft', ['draft']],
    ['paid', ['old-paid', 'paid']], ['recently-paid', ['paid']], ['due-soon', ['today', 'soon']], ['archived', ['archived']],
  ] as const)('%s', (filter, expected) => {
    expect(ids({ filter })).toEqual(expected);
  });
  it('counts match what each filter shows', () => {
    const counts = countByFilter(rows, ['all', 'open', 'archived'], TODAY);
    expect([counts.get('all'), counts.get('open'), counts.get('archived')]).toEqual([7, 5, 1]);
  });
});

describe('sorting', () => {
  it('never ranks amounts in different currencies against each other', () => {
    expect(ids({ sort: 'amount', direction: 'desc', filter: 'open' })).toEqual(['soon', 'far', 'draft', 'today', 'late']);
  });
  it('puts invoices without a follow-up first, then the longest ago', () => {
    expect(ids({ sort: 'follow-up' }).slice(-2)).toEqual(['today', 'late']);
  });
});

describe('search', () => {
  const target = invoice('x', { customerName: 'José Marín', number: 'INV-204', notes: 'Ask for Priya' });
  it.each(['jose', 'inv-204', 'PRIYA', 'marin 204', '  '])('finds "%s"', (text) => expect(matchesSearch(target, text)).toBe(true));
  it('needs every word', () => expect(matchesSearch(target, 'jose 999')).toBe(false));
});
