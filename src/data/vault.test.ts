import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dumpDatabases, makeInput, memoryStorage, rawText } from './test-utils';

type Data = typeof import('./index');
const PASS = 'correct horse battery';
const NEXT = 'a different passphrase';

let tabs: Data[] = [];
/** Loads a fresh copy of the data layer: a second one behaves as another tab on the same storage. */
async function openTab(): Promise<Data> {
  vi.resetModules();
  const tab = await import('./index');
  tabs.push(tab);
  return tab;
}
const codeOf = (promise: Promise<unknown>) => promise.then(() => 'resolved', (error: { code?: string }) => error.code);

let data: Data;
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('localStorage', memoryStorage());
  data = await openTab();
});
afterEach(() => {
  tabs.forEach((tab) => tab.lock({ thisTabOnly: true }));
  tabs = [];
  vi.restoreAllMocks();
});

describe('session', () => {
  it('keeps records across lock and unlock', async () => {
    expect(await data.vaultExists()).toBe(false);
    await data.createVault(PASS);
    const saved = await data.saveInvoice(makeInput());
    data.lock();
    expect(data.isUnlocked()).toBe(false);
    expect(await codeOf(data.listInvoices())).toBe('locked');
    expect(await codeOf(data.saveInvoice(makeInput()))).toBe('locked');
    await data.unlock(PASS);
    expect(await data.listInvoices()).toEqual([saved]);
  });

  it('refuses a wrong passphrase and stays locked', async () => {
    await data.createVault(PASS);
    data.lock();
    expect(await codeOf(data.unlock('wrong horse battery'))).toBe('wrong-passphrase');
    expect(data.isUnlocked()).toBe(false);
  });

  it('refuses a short passphrase and a second vault', async () => {
    expect(await codeOf(data.createVault('short'))).toBe('weak-passphrase');
    expect(await data.vaultExists()).toBe(false);
    await data.createVault(PASS);
    expect(await codeOf(data.createVault(NEXT))).toBe('vault-exists');
  });

  it('stores nothing readable', async () => {
    await data.createVault(PASS);
    const invoice = await data.saveInvoice(makeInput({
      customerName: 'ZZMARKNAME', customerEmail: 'zzmark@example.com', number: 'ZZMARKNUM', notes: 'ZZMARKNOTE',
    }));
    await data.addActivity({ invoiceId: invoice.id, kind: 'call', text: 'ZZMARKCALL' });
    const raw = rawText(await dumpDatabases()) + JSON.stringify(Object.entries(localStorage));
    expect(raw).toContain('iterations'); // The dump does see the stored fields.
    expect(raw).not.toMatch(/zzmark/i);
    expect(raw).not.toContain(PASS);
    expect(raw).not.toContain('customerName');
  });

  it('rejects a record moved onto another record', async () => {
    await data.createVault(PASS);
    await data.saveInvoice(makeInput());
    const account = data.currentAccountId();
    data.lock();
    const rows = (await dumpDatabases()).filter((row) => 'data' in row && row.id !== undefined);
    const db = await new Promise<IDBDatabase>((resolve) => {
      const open = indexedDB.open(`invoice-follow-up.${account}`);
      open.onsuccess = () => resolve(open.result);
    });
    await new Promise((resolve) => {
      const tx = db.transaction('records', 'readwrite');
      tx.objectStore('records').put({ ...rows[0], id: rows[1]!.id });
      tx.oncomplete = resolve;
    });
    db.close();
    expect(await codeOf(data.unlock(PASS))).toBe('damaged');
    expect(data.isUnlocked()).toBe(false);
  });

  it('deletes everything while locked', async () => {
    await data.createVault(PASS, { withSamples: true });
    data.saveSettings({ theme: 'night' });
    data.lock();
    await data.deleteAllData();
    expect(await data.vaultExists()).toBe(false);
    expect(await dumpDatabases()).toEqual([]);
    expect(localStorage.length).toBe(0);
    await data.createVault(NEXT);
    expect(await data.listInvoices()).toEqual([]);
  });

  it('does not bring data back when locked during a save', async () => {
    await data.createVault(PASS);
    const saving = codeOf(data.saveInvoice(makeInput()));
    data.lock();
    await saving;
    expect(data.isUnlocked()).toBe(false);
    expect(await codeOf(data.listInvoices())).toBe('locked');
  });
});

describe('changing the passphrase', () => {
  it('re-encrypts every record under the new passphrase', async () => {
    await data.createVault(PASS, { withSamples: true });
    const before = await data.listInvoices();
    const oldBytes = new Set((await dumpDatabases()).flatMap((row) => ('data' in row ? [rawText([row.data])] : [])));
    await data.changePassphrase(PASS, NEXT);
    const newBytes = (await dumpDatabases()).flatMap((row) => ('data' in row ? [rawText([row.data])] : []));
    expect(newBytes.length).toBe(oldBytes.size);
    expect(newBytes.some((bytes) => oldBytes.has(bytes))).toBe(false);
    data.lock();
    expect(await codeOf(data.unlock(PASS))).toBe('wrong-passphrase');
    await data.unlock(NEXT);
    expect(await data.listInvoices()).toEqual(before);
  });

  it('changes nothing when the current passphrase is wrong', async () => {
    await data.createVault(PASS);
    expect(await codeOf(data.changePassphrase('not the passphrase', NEXT))).toBe('wrong-passphrase');
    data.lock();
    await data.unlock(PASS);
  });

  it('keeps the old passphrase working when writing fails halfway', async () => {
    await data.createVault(PASS, { withSamples: true });
    const before = await data.listInvoices();
    const put = IDBObjectStore.prototype.put;
    let calls = 0;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
      if (++calls === 3) throw new DOMException('full', 'QuotaExceededError');
      return put.apply(this, args);
    });
    expect(await codeOf(data.changePassphrase(PASS, NEXT))).toBe('storage-full');
    vi.restoreAllMocks();
    expect(await data.listInvoices()).toEqual(before);
    data.lock();
    await data.unlock(PASS);
    expect(await data.listInvoices()).toEqual(before);
  });
});
