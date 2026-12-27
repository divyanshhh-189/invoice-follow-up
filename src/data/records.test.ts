import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as data from './index';
import { makeInput, memoryStorage } from './test-utils';

const PASS = 'correct horse battery';
const codeOf = (promise: Promise<unknown>) => promise.then(() => 'resolved', (error: { code?: string }) => error.code);

beforeEach(() => {
  data.lock();
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('localStorage', memoryStorage());
});

describe('records', () => {
  beforeEach(() => data.createVault(PASS));

  it('creates, edits and logs both', async () => {
    const created = await data.saveInvoice(makeInput({ customerName: '  Marrow & Pine ', customerEmail: '' }));
    expect(created).toMatchObject({ customerName: 'Marrow & Pine', archived: false, isSample: false });
    expect(created).not.toHaveProperty('customerEmail');
    const edited = await data.saveInvoice({ ...created, notes: 'Call in the morning' });
    expect(edited).toMatchObject({ id: created.id, createdAt: created.createdAt, notes: 'Call in the morning' });
    expect((await data.listActivity(created.id)).map((entry) => entry.kind)).toEqual(['created', 'edited']);
  });

  it('reports invalid fields without repeating the data', async () => {
    const error = await data.saveInvoice(makeInput({ customerEmail: 'zz-secret' })).catch((reason) => reason);
    expect(error).toMatchObject({ code: 'invalid-invoice', fields: { customerEmail: expect.any(String) } });
    expect(JSON.stringify(error) + error.message + error.stack).not.toContain('zz-secret');
  });

  it('hands out copies', async () => {
    const saved = await data.saveInvoice(makeInput());
    saved.notes = 'changed outside';
    (await data.getInvoice(saved.id))!.notes = 'changed outside';
    expect((await data.getInvoice(saved.id))!.notes).toBe('');
  });

  it('marks paid today, and forgets the paid date when undone', async () => {
    const { id } = await data.saveInvoice(makeInput());
    await data.setStatus([id], 'paid');
    expect(await data.getInvoice(id)).toMatchObject({ statusOverride: 'paid', paidOn: data.todayLocal() });
    await data.setStatus([id], 'auto');
    const undone = await data.getInvoice(id);
    expect(undone).not.toHaveProperty('paidOn');
    expect(undone).not.toHaveProperty('statusOverride');
    expect((await data.listActivity(id)).map((entry) => entry.kind)).toEqual(['created', 'status', 'status']);
  });

  it('stays automatic when the chosen status is the one the dates give', async () => {
    const today = data.todayLocal();
    const { id } = await data.saveInvoice(makeInput({
      issueDate: today, dueDate: data.addDays(today, 5), statusOverride: 'draft',
    }));
    await data.setStatus([id], 'upcoming');
    expect(await data.getInvoice(id)).not.toHaveProperty('statusOverride');
  });

  it('drops a hand-set overdue when the due date changes, but keeps a draft', async () => {
    const today = data.todayLocal();
    const dates = { issueDate: today, dueDate: data.addDays(today, 5) };
    const late = await data.saveInvoice(makeInput({ ...dates, statusOverride: 'overdue' }));
    const draft = await data.saveInvoice(makeInput({ ...dates, number: 'MP-002', statusOverride: 'draft' }));
    const dueDate = data.addDays(today, 30);
    expect(await data.saveInvoice({ ...late, dueDate })).not.toHaveProperty('statusOverride');
    expect(await data.saveInvoice({ ...draft, dueDate })).toMatchObject({ statusOverride: 'draft' });
  });

  it('clears a follow-up date once contact meets it, not when a reminder is only prepared', async () => {
    const today = data.todayLocal();
    const { id } = await data.saveInvoice(makeInput({ nextFollowUp: today }));
    await data.addActivity({ invoiceId: id, kind: 'reminder-prepared', text: '' });
    expect(await data.getInvoice(id)).toMatchObject({ nextFollowUp: today });
    await data.addActivity({ invoiceId: id, kind: 'call', text: 'Spoke to accounts' });
    expect(await data.getInvoice(id)).not.toHaveProperty('nextFollowUp');
  });

  it('refuses activity for an invoice that does not exist', async () => {
    expect(await codeOf(data.addActivity({ invoiceId: 'gone', kind: 'note', text: '' }))).toBe('not-found');
  });

  it('archives only what changes', async () => {
    const { id } = await data.saveInvoice(makeInput());
    await data.setArchived([id, 'gone'], true);
    await data.setArchived([id], true);
    expect(await data.getInvoice(id)).toMatchObject({ archived: true });
    expect((await data.listActivity(id)).map((entry) => entry.kind)).toEqual(['created', 'archived']);
  });

  it('finds a duplicate number for the same customer only', async () => {
    const saved = await data.saveInvoice(makeInput());
    const find = (customerName: string, number: string, id?: string) => data.findDuplicate({ customerName, number, id });
    expect((await find('marrow  &  PINE', 'mp-001 '))?.id).toBe(saved.id);
    expect(await find('Marrow & Pine', 'MP-001', saved.id)).toBeUndefined();
    expect(await find('Someone Else', 'MP-001')).toBeUndefined();
  });

  it('deletes an invoice with its activity', async () => {
    const { id } = await data.saveInvoice(makeInput());
    const other = await data.saveInvoice(makeInput({ number: 'MP-002' }));
    await data.deleteInvoice(id);
    data.lock();
    await data.unlock(PASS);
    expect((await data.listInvoices()).map((invoice) => invoice.id)).toEqual([other.id]);
    expect((await data.listActivity()).map((entry) => entry.invoiceId)).toEqual([other.id]);
  });
});

describe('sample workspace', () => {
  it('shows every status, uses reserved email domains, and can be deleted alone', async () => {
    await data.createVault(PASS, { withSamples: true });
    const today = data.todayLocal();
    const samples = await data.listInvoices();
    expect(new Set(samples.map((invoice) => data.statusOf(invoice, today))))
      .toEqual(new Set(['draft', 'upcoming', 'due', 'overdue', 'paid']));
    for (const sample of samples) {
      expect(sample.isSample).toBe(true);
      expect(data.validateInvoice(sample)).toEqual({});
      expect(sample.customerEmail ?? 'none@example.com').toMatch(/@([a-z-]+\.)?example\.(com|org|net)$/);
    }
    const own = await data.saveInvoice(makeInput());
    await data.deleteSamples();
    expect(await data.listInvoices()).toEqual([own]);
    expect((await data.listActivity()).every((entry) => entry.invoiceId === own.id)).toBe(true);
  });
});
