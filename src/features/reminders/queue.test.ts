import { describe, expect, it } from 'vitest';
import type { Invoice } from '../../data';
import { reminderQueue } from './queue';

const TODAY = '2026-12-26';
const make = (id: string, patch: Partial<Invoice> = {}): Invoice => ({
  id, customerName: id, number: id, amountMinor: 5000, currency: 'INR', issueDate: '2026-11-20', dueDate: '2026-12-20',
  notes: '', paymentInstructions: '', archived: false, isSample: false,
  createdAt: '2026-11-20T09:00:00Z', updatedAt: '2026-11-20T09:00:00Z', ...patch,
});

describe('reminderQueue', () => {
  const all = [
    make('late'), make('upcoming', { dueDate: '2027-01-05' }), make('draft', { statusOverride: 'draft' }),
    make('paid', { statusOverride: 'paid' }), make('old', { archived: true }),
  ];
  it('keeps only invoices that can be reminded, in the order picked', () => {
    expect(reminderQueue(all, ['upcoming', 'draft', 'paid', 'old', 'late', 'gone'], TODAY)).toEqual(['upcoming', 'late']);
  });
  it('lists each invoice once', () => {
    expect(reminderQueue(all, ['late', 'late'], TODAY)).toEqual(['late']);
  });
});
