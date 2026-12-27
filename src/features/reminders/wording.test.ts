import { describe, expect, it } from 'vitest';
import { formatDate } from '../../data';
import { makeInvoice } from '../../data/test-utils';
import { draftReminder, fillTemplate, replaceSignOff, toTemplate, unknownPlaceholders, valuesFor } from './templates';

const invoice = makeInvoice({ currency: 'INR', amountMinor: 11800000, paymentInstructions: 'UPI: a@b' });
const input = { invoice, activity: [], today: '2026-06-25', senderName: 'Asha' };

describe('Hindi wording', () => {
  it('says the same as the English one', () => {
    const { subject, body } = draftReminder('after-due', input, 'hi');
    expect(subject).toContain('MP-001');
    expect(body).toMatch(/^नमस्ते Marrow & Pine,/);
    for (const part of ['₹1,18,000.00', '15 जून 2026', 'UPI: a@b', 'सादर,\nAsha']) expect(body).toContain(part);
  });
  it('shows part payments, and lateness in the later one', () => {
    const partly = { ...invoice, payments: [{ id: 'p', on: '2026-06-20', receivedMinor: 1800000, tdsMinor: 0, note: '' }] };
    const { body } = draftReminder('later', { ...input, invoice: partly }, 'hi');
    expect(body).toContain('₹1,00,000.00');
    expect(body).toContain('₹18,000.00');
    expect(body).toContain('10 दिन');
  });
  it('changes the name under an edited message', () => {
    expect(replaceSignOff('x\n\nसादर,\nAsha', 'Asha', 'Ravi')).toBe('x\n\nसादर,\nRavi');
  });
});

it('mentions a late fee only when asked to', () => {
  expect(draftReminder('later', input).body).not.toContain('interest');
  expect(draftReminder('later', { ...input, lateFeeMinor: 5000 }).body).toContain('₹50.00');
  expect(draftReminder('later', { ...input, lateFeeMinor: 5000 }, 'hi').body).toContain('₹50.00');
});

describe('the user’s own templates', () => {
  const values = valuesFor(input);
  it('fills in the placeholders', () => {
    const filled = fillTemplate({ subject: '{invoice} to pay', body: 'Hi {customer},\n\n{balance} was due {due_date}, {days_late} days ago.\n\n{late_fee}\n\n{how_to_pay}\n\n{my_name}' }, values);
    expect(filled).toEqual({ subject: 'MP-001 to pay', body: `Hi Marrow & Pine,\n\n₹1,18,000.00 was due ${formatDate('2026-06-15')}, 10 days ago.\n\nUPI: a@b\n\nAsha` });
  });
  it('does not fill in what a customer’s own name holds', () => {
    expect(fillTemplate({ subject: '', body: '{customer}' }, { ...values, customer: '{amount}' }).body).toBe('{amount}');
  });
  it('turns a written message back into a template', () => {
    const draft = draftReminder('after-due', input);
    const made = toTemplate(draft, values);
    expect(made.body).toContain('{customer}');
    expect(made.body).not.toContain('Marrow');
    expect(fillTemplate(made, values)).toEqual(draft);
  });
  it('points out placeholders it does not know', () => {
    expect(unknownPlaceholders('{customer} {custmer} {x y}')).toEqual(['{custmer}']);
  });
});
