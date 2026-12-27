import { describe, expect, it } from 'vitest';
import { validateInvoice, whatsappNumber } from './index';
import { makeInput } from './test-utils';

describe('whatsappNumber', () => {
  it.each([
    ['98765 00000', '919876500000'], ['098765-00000', '919876500000'], ['+91 98765 00000', '919876500000'],
    ['91 98765 00000', '919876500000'], ['0091 98765 00000', '919876500000'], ['+44 (20) 7946 0000', '442079460000'],
    ['080 4000 0000', '918040000000'],
  ])('reads %s', (typed, expected) => expect(whatsappNumber(typed)).toBe(expected));
  it.each(['', '12345', 'call the office', '+0 98765 00000', '98765 00000 ext 4', '+1234567890123456', '18765 00000'])('refuses "%s"', (typed) => {
    expect(whatsappNumber(typed)).toBeUndefined();
  });
});

it('checks the phone number on an invoice, which may be left out', () => {
  expect(validateInvoice(makeInput())).toEqual({});
  expect(validateInvoice(makeInput({ customerPhone: '98765 00000' }))).toEqual({});
  expect(validateInvoice(makeInput({ customerPhone: '123' }))).toHaveProperty('customerPhone');
});
