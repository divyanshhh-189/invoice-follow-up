import { describe, expect, it } from 'vitest';
import type { Invoice } from '../../data';
import { isDirty, newValues, toInput, validateValues, valuesOf } from './formModel';

const TODAY = '2026-12-26';
const existing: Invoice = {
  id: 'a', customerName: 'Larkfield Joinery', number: 'LJ-1', amountMinor: 125050, currency: 'GBP',
  issueDate: '2026-12-01', dueDate: '2026-12-31', notes: 'n', paymentInstructions: 'Bank transfer',
  nextFollowUp: '2027-01-02', archived: false, isSample: false,
  createdAt: '2026-12-01T09:00:00Z', updatedAt: '2026-12-01T09:00:00Z',
};
const filled = { ...newValues([], TODAY), customerName: ' Ada ', number: '7', amount: '1,200.50' };

describe('a new invoice', () => {
  it('starts from the last real invoice, never from a sample', () => {
    const sample = { ...existing, isSample: true, paymentInstructions: 'Fictional bank', createdAt: '2026-12-20T09:00:00Z' };
    expect(newValues([sample], TODAY).paymentInstructions).toBe('');
    expect(newValues([], TODAY).currency).toBe('INR');
    expect(newValues([sample, existing], TODAY)).toMatchObject({ paymentInstructions: 'Bank transfer', currency: 'GBP' });
  });
  it('turns typed text into a record', () => {
    expect(validateValues(filled)).toEqual({});
    expect(toInput(filled)).toMatchObject({ customerName: 'Ada', amountMinor: 120050, customerEmail: undefined, statusOverride: undefined });
    expect(toInput({ ...filled, draft: true }).statusOverride).toBe('draft');
  });
});

describe('validation', () => {
  it('names each missing field', () => {
    const errors = validateValues({ ...filled, customerName: '', number: ' ', amount: '' });
    expect(Object.keys(errors).sort()).toEqual(['amountMinor', 'customerName', 'number']);
  });
  it('rejects a due date before the issue date', () => {
    expect(validateValues({ ...filled, dueDate: '2026-12-01' })).toHaveProperty('dueDate');
  });
  it.each(['0', '-5', 'abc', '1.234'])('rejects the amount "%s"', (amount) => {
    expect(validateValues({ ...filled, amount })).toHaveProperty('amountMinor');
  });
  it('rejects decimals in a currency without them', () => {
    expect(validateValues({ ...filled, currency: 'JPY', amount: '10.5' })).toHaveProperty('amountMinor');
  });
});

it('editing keeps the fields the form does not show', () => {
  const values = valuesOf(existing);
  expect(isDirty(values, valuesOf(existing))).toBe(false);
  expect(toInput(values, existing)).toEqual({ ...existing, customerEmail: undefined });
});

describe('an itemised invoice', () => {
  const business = { kind: 'business', id: 'b', updatedAt: '', name: 'Neem Gali', address: 'Pune', gstin: '27AAPFU0939F1ZV', stateCode: '27', upiId: '', paymentInstructions: 'UPI: a@b' } as const;
  const item = { description: 'Design', hsn: '998391', quantity: '2', unit: 'hours', rate: '1,000', gst: '18' };
  const values = { ...filled, number: 'A/1', amount: '', itemised: true, lines: [item], buyerState: '29', placeOfSupply: '29' };

  it('adds up its items instead of using a typed amount', () => {
    expect(validateValues(values, undefined, business)).toEqual({});
    expect(toInput(values, undefined, business)).toMatchObject({
      amountMinor: 236000, tax: { seller: { name: 'Neem Gali', stateCode: '27' }, buyer: { name: 'Ada', stateCode: '29' }, placeOfSupply: '29' },
      lines: [{ description: 'Design', hsn: '998391', quantity: 2, rateMinor: 100000, gstPercent: 18 }],
    });
  });
  it('points at an item that is not filled in', () => {
    for (const bad of [{ rate: 'x' }, { quantity: '' }, { gst: '' }, { description: '' }]) {
      expect(validateValues({ ...values, lines: [item, { ...item, ...bad }] }, undefined, business).lines).toMatch(/^Item 2/);
    }
  });
  it('comes back into the form as it was, and keeps the seller it was written with', () => {
    const saved = { ...existing, ...toInput(values, undefined, business), id: 'a' } as Invoice;
    expect(valuesOf(saved)).toMatchObject({ itemised: true, lines: [{ ...item, rate: '1000.00' }], placeOfSupply: '29' });
    expect(toInput(valuesOf(saved), saved, { ...business, name: 'New name' }).tax?.seller.name).toBe('Neem Gali');
    expect(toInput({ ...valuesOf(saved), itemised: false }, saved, business).lines).toBeUndefined();
  });
  it('starts from the business payment instructions when there is no earlier invoice', () => {
    expect(newValues([], TODAY, business).paymentInstructions).toBe('UPI: a@b');
  });
});
