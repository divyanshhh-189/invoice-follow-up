import { describe, expect, it } from 'vitest';
import { isDueSoon, isRecentlyPaid, lastContact, nextAction, overview, statusOf, suggestedFollowUp } from './status';
import { makeActivity, makeInvoice } from './test-utils';

const due = '2026-06-15';

describe('statusOf', () => {
  it('derives from the due date', () => {
    expect(statusOf(makeInvoice(), '2026-06-14')).toBe('upcoming');
    expect(statusOf(makeInvoice(), due)).toBe('due');
    expect(statusOf(makeInvoice(), '2026-06-16')).toBe('overdue');
  });
  it('keeps a status set by hand', () => {
    expect(statusOf(makeInvoice({ statusOverride: 'draft' }), '2026-07-01')).toBe('draft');
    expect(statusOf(makeInvoice({ statusOverride: 'paid' }), '2026-07-01')).toBe('paid');
    expect(statusOf(makeInvoice({ statusOverride: 'upcoming', statusSetOn: '2026-06-20' }), '2026-07-01')).toBe('upcoming');
  });
  it('does not let an early "due" hide that the due date has since passed', () => {
    const invoice = makeInvoice({ statusOverride: 'due', statusSetOn: '2026-06-10' });
    expect(statusOf(invoice, '2026-06-12')).toBe('due');
    expect(statusOf(invoice, '2026-06-16')).toBe('overdue');
  });
});

describe('suggestedFollowUp', () => {
  const on = (today: string, activity = [] as ReturnType<typeof makeActivity>[], patch = {}) =>
    suggestedFollowUp(makeInvoice(patch), activity, today);

  it('starts three days before the due date', () => {
    expect(on('2026-06-02')).toBe('2026-06-12');
    expect(on('2026-06-13')).toBe('2026-06-13');
    expect(on('2026-06-20')).toBe('2026-06-20');
  });
  it('moves to the day after the due date once contacted early', () => {
    expect(on('2026-06-13', [makeActivity('2026-06-12', 'call')])).toBe('2026-06-16');
  });
  it('waits a week after a later contact', () => {
    expect(on('2026-06-18', [makeActivity('2026-06-17', 'contact-recorded')])).toBe('2026-06-24');
  });
  it('ignores prepared reminders, notes and other invoices', () => {
    const activity = [
      makeActivity('2026-06-17', 'reminder-prepared'), makeActivity('2026-06-17', 'note'),
      makeActivity('2026-06-17', 'call', 'inv-2'),
    ];
    expect(on('2026-06-18', activity)).toBe('2026-06-18');
    expect(lastContact('inv-1', activity)).toBeUndefined();
  });
  it('uses the user’s date', () => {
    expect(on('2026-06-18', [], { nextFollowUp: '2026-06-30' })).toBe('2026-06-30');
  });
  it('has none for draft, paid and archived', () => {
    expect(on(due, [], { statusOverride: 'draft' })).toBeUndefined();
    expect(on(due, [], { statusOverride: 'paid' })).toBeUndefined();
    expect(on(due, [], { archived: true })).toBeUndefined();
  });
});

describe('nextAction', () => {
  it('waits, then asks for a reminder that fits the date', () => {
    expect(nextAction(makeInvoice(), [], '2026-06-02')).toMatchObject({ kind: 'wait', now: false, on: '2026-06-12', stage: 'before-due' });
    expect(nextAction(makeInvoice(), [], '2026-06-12')).toMatchObject({ kind: 'remind', now: true, stage: 'before-due' });
    expect(nextAction(makeInvoice(), [], '2026-06-17')).toMatchObject({ kind: 'remind', now: true, stage: 'after-due' });
    expect(nextAction(makeInvoice(), [], '2026-07-05')).toMatchObject({ kind: 'remind', now: true, stage: 'later' });
  });
  it('treats a second overdue contact as a later follow-up', () => {
    const contacted = [makeActivity('2026-06-16', 'contact-recorded')];
    expect(nextAction(makeInvoice(), contacted, '2026-06-23')).toMatchObject({ kind: 'remind', now: true, stage: 'later' });
  });
  it('asks to check a promise when its date comes', () => {
    const promised = [makeActivity('2026-06-16', 'promise')];
    expect(nextAction(makeInvoice({ nextFollowUp: '2026-06-20' }), promised, '2026-06-20')).toMatchObject({ kind: 'check-promise', now: true });
    expect(nextAction(makeInvoice({ nextFollowUp: '2026-06-20' }), promised, '2026-06-19')).toMatchObject({ kind: 'wait', now: false });
  });
  it('handles draft, paid and archived', () => {
    expect(nextAction(makeInvoice({ statusOverride: 'draft' }), [], due).kind).toBe('finish-draft');
    expect(nextAction(makeInvoice({ statusOverride: 'paid' }), [], due).kind).toBe('none');
    expect(nextAction(makeInvoice({ archived: true }), [], due).kind).toBe('none');
  });
});

describe('overview', () => {
  it('groups by need and never mixes currencies', () => {
    const today = '2026-06-20';
    const result = overview([
      makeInvoice({ id: 'a', amountMinor: 100 }),
      makeInvoice({ id: 'b', amountMinor: 250 }),
      makeInvoice({ id: 'c', amountMinor: 900, currency: 'EUR' }),
      makeInvoice({ id: 'd', dueDate: '2026-06-27' }),
      makeInvoice({ id: 'e', dueDate: '2026-06-28' }),
      makeInvoice({ id: 'f', statusOverride: 'paid', paidOn: '2026-05-21' }),
      makeInvoice({ id: 'g', statusOverride: 'paid', paidOn: '2026-05-20' }),
      makeInvoice({ id: 'h', archived: true }),
      makeInvoice({ id: 'i', statusOverride: 'draft' }),
    ], today);
    expect(result.overdue).toEqual({
      count: 3, ids: ['a', 'b', 'c'],
      totals: [{ currency: 'EUR', amountMinor: 900 }, { currency: 'USD', amountMinor: 350 }],
    });
    expect(result.dueSoon.ids).toEqual(['d']);
    expect(result.recentlyPaid.ids).toEqual(['f']);
  });
  it('leaves archived invoices out of both filters', () => {
    expect(isDueSoon(makeInvoice({ archived: true }), due)).toBe(false);
    expect(isRecentlyPaid(makeInvoice({ archived: true, statusOverride: 'paid', paidOn: due }), due)).toBe(false);
  });
});
