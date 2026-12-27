import { expect, it } from 'vitest';
import { makeInput } from './test-utils';
import { validateInvoice } from './validate';

it('accepts a complete invoice without an email', () => {
  expect(validateInvoice(makeInput())).toEqual({});
});

it.each([
  ['customerName', { customerName: '  ' }],
  ['customerEmail', { customerEmail: 'not an email' }],
  ['number', { number: '' }],
  ['amountMinor', { amountMinor: 0 }],
  ['amountMinor', { amountMinor: 10.5 }],
  ['currency', { currency: 'US' }],
  ['issueDate', { issueDate: '2026-02-30' }],
  ['dueDate', { dueDate: '' }],
  ['dueDate', { dueDate: '2026-05-31' }],
  ['nextFollowUp', { nextFollowUp: 'soon' }],
])('reports a bad %s', (field, patch) => {
  expect(Object.keys(validateInvoice(makeInput(patch)))).toEqual([field]);
});

it('allows an invoice due on its issue date', () => {
  expect(validateInvoice(makeInput({ dueDate: '2026-06-01' }))).toEqual({});
});
