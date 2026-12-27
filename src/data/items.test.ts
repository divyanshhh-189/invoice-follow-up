import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as data from './index';
import { dumpDatabases, makeInput, memoryStorage, rawText } from './test-utils';

const PASS = 'correct horse battery';
const codeOf = (promise: Promise<unknown>) => promise.then(() => 'resolved', (error: { code?: string }) => error.code);
const customer = { kind: 'customer', name: 'Marrow & Pine', email: 'a@x.example', phone: '', address: '', gstin: '', stateCode: '', notes: '' } as const;
const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;

beforeEach(async () => {
  data.lock();
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('localStorage', memoryStorage());
  await data.createVault(PASS);
});

describe('stored items', () => {
  it('keeps them encrypted through a lock, and lists one kind', async () => {
    const saved = await data.saveItem({ ...customer, notes: 'ZZMARK' });
    await data.saveItem({ kind: 'template', name: 'Mine', stage: 'later', subject: 's', body: 'b' });
    expect(rawText(await dumpDatabases())).not.toContain('ZZMARK');
    data.lock();
    await data.unlock(PASS);
    expect(await data.listItems('customer')).toEqual([saved]);
    await data.deleteItem(saved.id);
    expect(await data.listItems('customer')).toEqual([]);
  });

  it('renames a customer on every invoice at once', async () => {
    await data.saveInvoice(makeInput({ customerName: 'marrow & pine' }));
    const saved = await data.saveItem(customer);
    await data.saveCustomer({ ...saved, name: 'Marrow Ltd' }, 'Marrow & Pine');
    expect((await data.listInvoices())[0]!.customerName).toBe('Marrow Ltd');
    expect((await data.listItems('customer'))[0]!.name).toBe('Marrow Ltd');
  });

  it('refuses a customer name that another saved customer has', async () => {
    await data.saveItem(customer);
    const other = await data.saveItem({ ...customer, name: 'Other' });
    expect(await codeOf(data.saveCustomer({ ...other, name: 'marrow  & pine' }, 'Other'))).toBe('customer-exists');
  });
});

describe('repeating invoices', () => {
  const repeat = {
    kind: 'repeat', every: 'month', nextOn: '2026-01-31', day: 31, active: true, termDays: 15, numberPrefix: 'R-',
    invoice: { customerName: 'Marrow & Pine', amountMinor: 500, currency: 'INR', notes: '', paymentInstructions: '' },
  } as const;
  it('finds the next date without drifting off the end of the month', () => {
    expect(data.nextRepeat('2026-01-31', 'month', 31)).toBe('2026-02-28');
    expect(data.nextRepeat('2026-02-28', 'month', 31)).toBe('2026-03-31');
    expect(data.nextRepeat('2026-11-30', 'quarter', 30)).toBe('2027-02-28');
    expect(data.nextRepeat('2024-02-29', 'year', 29)).toBe('2025-02-28');
    expect(data.nextRepeat('2026-12-28', 'week', 28)).toBe('2027-01-04');
  });
  it('makes a draft for each date that has come, once', async () => {
    await data.saveItem(repeat);
    expect(await data.createRepeats('2026-03-01')).toBe(2);
    expect(await data.createRepeats('2026-03-01')).toBe(0);
    const made = await data.listInvoices();
    expect(made.map(({ issueDate, dueDate, statusOverride, number }) => [issueDate, dueDate, statusOverride, number])).toEqual([
      ['2026-01-31', '2026-02-15', 'draft', 'R-1'], ['2026-02-28', '2026-03-15', 'draft', 'R-2'],
    ]);
    expect((await data.listItems('repeat'))[0]!.nextOn).toBe('2026-03-31');
  });
  it('skips paused ones and numbers after what exists', async () => {
    await data.saveItem({ ...repeat, active: false });
    expect(await data.createRepeats('2026-03-01')).toBe(0);
    await data.saveInvoice(makeInput({ number: 'r-9' }));
    await data.saveItem({ ...repeat, nextOn: '2026-02-28' });
    await data.createRepeats('2026-03-01');
    expect((await data.listInvoices()).map(({ number }) => number)).toContain('R-10');
  });
});

describe('attachments', () => {
  it('stores a file encrypted and opens it again, also after a passphrase change', async () => {
    const { id } = await data.saveInvoice(makeInput());
    const info = await data.addAttachment(id, { name: 'proof.pdf', type: 'application/pdf', bytes: bytes('ZZFILE') });
    expect(rawText(await dumpDatabases())).not.toMatch(/ZZFILE|proof\.pdf/);
    await data.changePassphrase(PASS, 'a different passphrase');
    expect(new TextDecoder().decode(await data.readAttachment(info.id))).toBe('ZZFILE');
  });
  it('goes with its invoice, and travels in a backup', async () => {
    const { id } = await data.saveInvoice(makeInput());
    const info = await data.addAttachment(id, { name: 'a.pdf', type: 'application/pdf', bytes: bytes('ZZFILE') });
    const backup = await data.exportBackup();
    await data.deleteInvoice(id);
    expect(await data.listItems('attachment')).toEqual([]);
    expect(await codeOf(data.readAttachment(info.id))).toBe('not-found');
    await data.restoreBackup(backup, PASS);
    expect(new TextDecoder().decode(await data.readAttachment(info.id))).toBe('ZZFILE');
    await data.deleteAllData();
    await data.restoreBackup(backup, PASS);
    expect(new TextDecoder().decode(await data.readAttachment(info.id))).toBe('ZZFILE');
  });
  it('refuses other kinds of file and files that are too large', async () => {
    const { id } = await data.saveInvoice(makeInput());
    expect(await codeOf(data.addAttachment(id, { name: 'a.exe', type: 'application/x-msdownload', bytes: bytes('x') }))).toBe('invalid-file');
    expect(await codeOf(data.addAttachment(id, { name: 'a.pdf', type: 'application/pdf', bytes: new ArrayBuffer(data.MAX_FILE_BYTES + 1) }))).toBe('invalid-file');
  });
});

describe('backup of items', () => {
  it('holds everything except recovered drafts', async () => {
    const saved = await data.saveItem(customer);
    await data.saveDraft('invoice', { customerName: 'half' });
    const backup = await data.exportBackup();
    await data.deleteItem(saved.id);
    await data.restoreBackup(backup, PASS);
    expect(await data.listItems('customer')).toEqual([saved]);
    expect(await data.listItems('draft')).toEqual([]);
  });
});

describe('recovered drafts', () => {
  it('keeps one per form, and does not count as a change to back up', async () => {
    await data.saveInvoice(makeInput());
    await data.exportBackup();
    await data.saveDraft('invoice', { customerName: 'ha' });
    await data.saveDraft('invoice', { customerName: 'half' });
    expect((await data.listItems('draft')).map(({ form, values }) => [form, values])).toEqual([['invoice', { customerName: 'half' }]]);
    expect(data.backupStatus().changed).toBe(false);
    await data.dropDraft('invoice');
    expect(await data.listItems('draft')).toEqual([]);
    expect(data.backupStatus().changed).toBe(false);
  });
});

describe('undo', () => {
  it('puts back what the last change did, with its log', async () => {
    const { id } = await data.saveInvoice(makeInput());
    const before = await data.getInvoice(id);
    await data.setStatus([id], 'paid');
    expect(await data.undo(data.undoToken()!)).toBe(true);
    expect(await data.getInvoice(id)).toEqual(before);
    expect(await data.listActivity(id)).toHaveLength(1);
    expect(data.undoToken()).toBeUndefined();
  });
  it('brings back a deleted invoice, and removes an added one', async () => {
    const saved = await data.saveInvoice(makeInput());
    await data.deleteInvoice(saved.id);
    await data.undo(data.undoToken()!);
    expect(await data.getInvoice(saved.id)).toEqual(saved);
    await data.saveInvoice(makeInput({ number: 'NEW' }));
    await data.undo(data.undoToken()!);
    expect(await data.listInvoices()).toHaveLength(1);
  });
  it('works only for the change it was offered for, and never after a lock', async () => {
    const { id } = await data.saveInvoice(makeInput());
    const token = data.undoToken()!;
    await data.setArchived([id], true);
    expect(await data.undo(token)).toBe(false);
    data.lock();
    expect(data.undoToken()).toBeUndefined();
  });
  it('is not offered when a file was deleted for good', async () => {
    const { id } = await data.saveInvoice(makeInput());
    await data.addAttachment(id, { name: 'a.pdf', type: 'application/pdf', bytes: bytes('x') });
    await data.deleteInvoice(id);
    expect(data.undoToken()).toBeUndefined();
  });
});

it('keeps the date of a promise', async () => {
  const { id } = await data.saveInvoice(makeInput());
  await data.addActivity({ invoiceId: id, kind: 'promise', text: '', promisedFor: '2026-07-01' });
  expect((await data.listActivity(id)).at(-1)).toMatchObject({ promisedFor: '2026-07-01' });
});
