import { describe, expect, it } from 'vitest';
import type { Activity, Invoice } from '../../data';
import { draftReminder, mailtoLink, replaceSignOff, smsLink, stageWarning, whatsappLink } from './templates';

const TODAY = '2026-12-26';
const invoice: Invoice = {
  id: 'a', customerName: 'Tide & Timber', customerEmail: 'pay+ap@tide.example', number: 'TT-9', amountMinor: 5000, currency: 'USD',
  issueDate: '2026-11-20', dueDate: '2026-12-20', notes: 'PRIVATE NOTE', paymentInstructions: 'Bank transfer, ref TT-9',
  archived: false, isSample: false, createdAt: '2026-11-20T09:00:00Z', updatedAt: '2026-11-20T09:00:00Z',
};
const entry = (kind: Activity['kind']): Activity => ({ id: '1', invoiceId: 'a', at: '2026-12-22T09:00:00Z', kind, text: '' });
const input = { invoice, activity: [], today: TODAY };

describe('templates', () => {
  it.each(['before-due', 'after-due', 'later'] as const)('%s names the invoice, amount and how to pay, never the notes', (stage) => {
    const { subject, body } = draftReminder(stage, input);
    expect(subject).toContain('TT-9');
    expect(body).toContain('50.00');
    expect(body).toContain('Bank transfer, ref TT-9');
    expect(body).not.toContain('PRIVATE NOTE');
  });
  it('mentions an earlier message only when the user recorded contact', () => {
    expect(draftReminder('later', input).body).not.toContain('again');
    expect(draftReminder('later', { ...input, activity: [entry('reminder-prepared')] }).body).not.toContain('again');
    expect(draftReminder('later', { ...input, activity: [entry('contact-recorded')] }).body).toContain('again');
  });
  it('warns when the wording does not match the dates', () => {
    expect(stageWarning('before-due', invoice, TODAY)).toBeDefined();
    expect(stageWarning('after-due', invoice, TODAY)).toBeUndefined();
    expect(stageWarning('later', { ...invoice, dueDate: '2027-01-05' }, TODAY)).toBeDefined();
  });
});

it('changes the sign-off without touching edited text', () => {
  expect(replaceSignOff('My words\n\nKind regards,', '', 'Dana')).toBe('My words\n\nKind regards,\nDana');
  expect(replaceSignOff('My words\n\nKind regards,\nDana', 'Dana', '')).toBe('My words\n\nKind regards,');
  expect(replaceSignOff('Cheers, D', 'Dana', 'Sam')).toBe('Cheers, D');
});

it('escapes everything in the mail link', () => {
  const link = mailtoLink('a@b.example?bcc=x@y.example', { subject: 'A & B?', body: 'one\ntwo&cc=z' });
  expect(link).toBe('mailto:a@b.example%3Fbcc%3Dx@y.example?subject=A%20%26%20B%3F&body=one%0D%0Atwo%26cc%3Dz');
});

describe('a partly paid invoice', () => {
  const part = { ...invoice, payments: [{ id: 'p', on: '2026-12-10', receivedMinor: 2000, tdsMinor: 500, note: 'PRIVATE' }] };
  it.each(['before-due', 'after-due', 'later'] as const)('%s asks for the balance and shows how it was worked out', (stage) => {
    const { subject, body } = draftReminder(stage, { ...input, invoice: part });
    expect(subject).toContain('balance');
    expect(body).toMatch(/25\.00[^]*50\.00[^]*20\.00[^]*5\.00 TDS/);
    expect(body).not.toContain('still unpaid');
    expect(body).not.toContain('PRIVATE');
  });
});

it('escapes everything in the WhatsApp link and never uses a web address', () => {
  const text = 'one\ntwo&phone=1 ₹';
  expect(whatsappLink('98765 00000', text)).toBe('whatsapp://send?phone=919876500000&text=one%0Atwo%26phone%3D1%20%E2%82%B9');
  expect(whatsappLink(undefined, text)).toBe('whatsapp://send?text=one%0Atwo%26phone%3D1%20%E2%82%B9');
});

it('escapes everything in the text message link and writes the number with its country code', () => {
  expect(smsLink('98765 00000', 'one\ntwo&body=x')).toBe('sms:+919876500000?&body=one%0Atwo%26body%3Dx');
  expect(smsLink('12; rm', 'hi')).toBe('sms:?&body=hi');
  expect(smsLink(undefined, 'hi')).toBe('sms:?&body=hi');
});
