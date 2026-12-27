import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as data from './index';
import { makeActivity, makeInput, makeInvoice, memoryStorage } from './test-utils';
import { initialise } from './vault';

const PASS = 'correct horse battery';
const pay = (on: string, receivedMinor: number, tdsMinor = 0) => ({ on, receivedMinor, tdsMinor, note: '' });
const reason = (promise: Promise<unknown>) => promise.then(() => undefined, (error) => error);

describe('balance', () => {
  it('counts money received and TDS towards the invoice', () => {
    const invoice = makeInvoice({ amountMinor: 1000, payments: [{ id: 'p', ...pay('2026-06-10', 600, 100) }] });
    expect(data.paidSoFar(invoice)).toEqual({ receivedMinor: 600, tdsMinor: 100 });
    expect(data.balanceOf(invoice)).toBe(300);
  });
  it('is zero for an invoice marked paid by hand', () => {
    expect(data.balanceOf(makeInvoice({ statusOverride: 'paid' }))).toBe(0);
  });
  it('is what the overview adds up for open invoices, while paid ones show their full amount', () => {
    const part = { payments: [{ id: 'p', ...pay('2026-06-10', 600) }] };
    const result = data.overview([
      makeInvoice({ id: 'a', amountMinor: 1000, ...part }),
      makeInvoice({ id: 'b', amountMinor: 1000, ...part, statusOverride: 'paid', paidOn: '2026-06-18' }),
    ], '2026-06-20');
    expect(result.overdue.totals).toEqual([{ currency: 'USD', amountMinor: 400 }]);
    expect(result.recentlyPaid.totals).toEqual([{ currency: 'USD', amountMinor: 1000 }]);
  });
});

describe('next step after a payment', () => {
  const part = makeInvoice({ payments: [{ id: 'p', ...pay('2026-06-20', 100) }] });
  it('waits a week before chasing the rest', () => {
    expect(data.suggestedFollowUp(part, [], '2026-06-21')).toBe('2026-06-27');
  });
  it('stops asking about a promise that the payment answered', () => {
    const promise = [makeActivity('2026-06-18', 'promise')];
    expect(data.nextAction(part, promise, '2026-06-28').kind).toBe('remind');
    const early = makeInvoice({ payments: [{ id: 'p', ...pay('2026-06-17', 100) }] });
    expect(data.nextAction(early, promise, '2026-06-28').kind).toBe('check-promise');
  });
  it('does not treat a TDS entry alone as money arriving', () => {
    const tds = makeInvoice({ payments: [{ id: 'p', ...pay('2026-06-20', 0, 100) }] });
    expect(data.suggestedFollowUp(tds, [], '2026-06-21')).toBe('2026-06-21');
  });
});

describe('recording payments', () => {
  beforeEach(async () => {
    data.lock();
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('localStorage', memoryStorage());
    await data.createVault(PASS);
  });

  it('keeps part payments through a lock, and logs them', async () => {
    const { id } = await data.saveInvoice(makeInput());
    await data.addPayment(id, pay('2026-06-10', 50000, 5000));
    data.lock();
    await data.unlock(PASS);
    const saved = (await data.getInvoice(id))!;
    expect(data.balanceOf(saved)).toBe(70000);
    expect(saved).not.toHaveProperty('statusOverride');
    expect((await data.listActivity(id)).at(-1)).toMatchObject({ kind: 'payment', text: expect.stringContaining('700') });
  });

  it('marks the invoice paid on the date of the last payment once nothing is left', async () => {
    const { id } = await data.saveInvoice(makeInput());
    await data.addPayment(id, pay('2026-06-12', 100000));
    await data.addPayment(id, pay('2026-06-10', 20000, 5000));
    expect(await data.getInvoice(id)).toMatchObject({ statusOverride: 'paid', paidOn: '2026-06-12' });
  });

  it('reopens when a payment is removed', async () => {
    const { id } = await data.saveInvoice(makeInput());
    const paid = await data.addPayment(id, pay('2026-06-12', 125000));
    await data.removePayment(id, paid.payments![0]!.id);
    const reopened = (await data.getInvoice(id))!;
    expect(reopened).not.toHaveProperty('paidOn');
    expect(reopened).not.toHaveProperty('payments');
    expect(data.statusOf(reopened, '2026-06-20')).toBe('overdue');
  });

  it('stays paid by hand when a part payment is removed', async () => {
    const { id } = await data.saveInvoice(makeInput());
    const part = await data.addPayment(id, pay('2026-06-12', 100));
    await data.setStatus([id], 'paid');
    await data.removePayment(id, part.payments![0]!.id);
    expect(await data.getInvoice(id)).toMatchObject({ statusOverride: 'paid' });
  });

  it('refuses more than the balance, nothing at all, and bad dates', async () => {
    const { id } = await data.saveInvoice(makeInput());
    for (const bad of [pay('2026-06-12', 125001), pay('2026-06-12', 125000, 1), pay('2026-06-12', 0), pay('2026-06-12', -5, 10), pay('2026-06-12', 1.5), pay('12/06/2026', 5)]) {
      expect(await reason(data.addPayment(id, bad))).toMatchObject({ code: 'invalid-payment' });
    }
    expect(await data.getInvoice(id)).not.toHaveProperty('payments');
  });

  it('keeps payments when the invoice is edited, whatever the edit says about them', async () => {
    const { id } = await data.saveInvoice(makeInput());
    const part = await data.addPayment(id, pay('2026-06-12', 100));
    const edited = await data.saveInvoice({ ...part, payments: [], notes: 'Changed' });
    expect(edited.payments).toEqual(part.payments);
  });

  it('refuses an amount below what was recorded, and a different currency', async () => {
    const { id } = await data.saveInvoice(makeInput());
    const part = await data.addPayment(id, pay('2026-06-12', 1000));
    expect(await reason(data.saveInvoice({ ...part, amountMinor: 999 }))).toMatchObject({ fields: { amountMinor: expect.any(String) } });
    expect(await reason(data.saveInvoice({ ...part, currency: 'EUR' }))).toMatchObject({ fields: { currency: expect.any(String) } });
  });

  it('settles or reopens when the amount is edited', async () => {
    const { id } = await data.saveInvoice(makeInput());
    const part = await data.addPayment(id, pay('2026-06-12', 1000));
    const settled = await data.saveInvoice({ ...part, amountMinor: 1000 });
    expect(settled).toMatchObject({ statusOverride: 'paid', paidOn: '2026-06-12' });
    expect(await data.saveInvoice({ ...settled, amountMinor: 2000 })).not.toHaveProperty('statusOverride');
  });

  it('does not let a status hide that payments cover the invoice', async () => {
    const { id } = await data.saveInvoice(makeInput());
    const other = await data.saveInvoice(makeInput({ number: 'MP-002' }));
    await data.addPayment(id, pay('2026-06-12', 125000));
    expect(await data.setStatus([id, other.id], 'overdue')).toEqual({ keptPaid: 1 });
    expect(await data.getInvoice(id)).toMatchObject({ statusOverride: 'paid' });
  });

  it('clears a follow-up date that the payment has met', async () => {
    const { id } = await data.saveInvoice(makeInput({ nextFollowUp: '2026-06-12' }));
    expect(await data.addPayment(id, pay('2026-06-12', 100))).not.toHaveProperty('nextFollowUp');
  });

  it('refuses a backup whose payments exceed the invoice', async () => {
    data.lock();
    await data.deleteAllData();
    await initialise(PASS, { invoices: [makeInvoice({ amountMinor: 10, payments: [{ id: 'p', ...pay('2026-06-12', 11) }] })], activity: [] });
    expect(await reason(data.restoreBackup(await data.exportBackup(), PASS))).toMatchObject({ code: 'invalid-backup' });
  });

  it('travels in a backup', async () => {
    const { id } = await data.saveInvoice(makeInput());
    const part = await data.addPayment(id, pay('2026-06-12', 100, 10));
    const backup = await data.exportBackup();
    await data.deleteAllData();
    await data.restoreBackup(backup, PASS);
    expect(await data.listInvoices()).toEqual([part]);
  });

  it('is in the CSV export', async () => {
    const { id } = await data.saveInvoice(makeInput());
    await data.addPayment(id, pay('2026-06-12', 100000, 5000));
    const [header, row] = (await (await data.exportCsv()).text()).split('\r\n').map((line) => line.split(','));
    const at = (name: string) => row![header!.indexOf(name)];
    expect([at('Received'), at('TDS deducted'), at('Balance due')]).toEqual(['1000.00', '50.00', '200.00']);
  });

  it('imports all or nothing, with what was already paid', async () => {
    const items = [
      { invoice: makeInput({ number: 'A' }), payment: pay('2026-06-12', 25000) },
      { invoice: makeInput({ number: 'B' }), payment: pay('2026-06-12', 125000) },
    ];
    expect(await data.importInvoices(items)).toBe(2);
    const [a, b] = await data.listInvoices();
    expect(data.balanceOf(a!)).toBe(100000);
    expect(b).toMatchObject({ number: 'B', statusOverride: 'paid', paidOn: '2026-06-12' });
    expect((await data.listActivity(a!.id)).map(({ kind }) => kind)).toEqual(['created', 'payment']);
    const bad = [{ invoice: makeInput({ number: 'C' }) }, { invoice: makeInput({ number: 'D' }), payment: pay('2026-06-12', 125001) }];
    expect(await reason(data.importInvoices(bad))).toMatchObject({ code: 'invalid-payment' });
    expect(await data.listInvoices()).toHaveLength(2);
  });

  it('does not invent a payment date for an imported paid invoice, then or when it is edited', async () => {
    await data.importInvoices([{ invoice: makeInput({ statusOverride: 'paid' }) }]);
    const [paid] = await data.listInvoices();
    expect(paid).toMatchObject({ statusOverride: 'paid' });
    expect(paid).not.toHaveProperty('paidOn');
    expect(await data.saveInvoice({ ...paid!, notes: 'x' })).not.toHaveProperty('paidOn');
  });
});
