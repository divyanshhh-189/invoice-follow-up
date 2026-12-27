import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import old from './fixtures/vault-1.1.json';
import { dumpDatabases, makeInput, memoryStorage, rawText } from './test-utils';
import type { DataEvent } from './types';

type Tab = typeof import('./index') & { vault: typeof import('./vault') };
const PASS = 'correct horse battery';
const NEXT = 'a different passphrase';
const codeOf = (promise: Promise<unknown>) => promise.then(() => 'resolved', (error: { code?: string }) => error.code);
const names = async (tab: Tab) => (await tab.listAccounts()).map(({ name }) => name);
const bytesOf = (text: string) => new TextEncoder().encode(text).buffer;
const textOf = (bytes: ArrayBuffer | undefined) => bytes && new TextDecoder().decode(bytes);

let tabs: Tab[] = [];
async function openTab(): Promise<Tab> {
  vi.resetModules();
  const tab = { ...await import('./index'), vault: await import('./vault') };
  tabs.push(tab);
  return tab;
}

let data: Tab;
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('localStorage', memoryStorage());
  data = await openTab();
});
afterEach(() => {
  tabs.forEach((tab) => tab.lock({ thisTabOnly: true }));
  tabs = [];
});

async function twoAccounts() {
  await data.createVault(PASS, { name: 'Asha' });
  const asha = data.currentAccountId()!;
  await data.saveInvoice(makeInput({ number: 'ASHA-1' }));
  data.logOut();
  await data.createVault(NEXT, { name: 'Ravi' });
  const ravi = data.currentAccountId()!;
  await data.saveInvoice(makeInput({ number: 'RAVI-1' }));
  return { asha, ravi };
}
const numbers = async (tab: Tab) => (await tab.listInvoices()).map(({ number }) => number);

describe('accounts', () => {
  it('keeps each account’s records behind its own passphrase', async () => {
    const { asha, ravi } = await twoAccounts();
    expect(await numbers(data)).toEqual(['RAVI-1']);
    data.logOut();
    expect(await codeOf(data.unlock(NEXT, asha))).toBe('wrong-passphrase');
    expect(await codeOf(data.unlock(PASS, ravi))).toBe('wrong-passphrase');
    await data.unlock(PASS, asha);
    expect(await numbers(data)).toEqual(['ASHA-1']);
  });

  it('offers the account used last', async () => {
    const { asha } = await twoAccounts();
    data.logOut();
    expect(data.lastUsed(await data.listAccounts())?.name).toBe('Ravi');
    await new Promise((resolve) => setTimeout(resolve, 5));
    await data.unlock(PASS, asha);
    expect(data.lastUsed(await data.listAccounts())?.name).toBe('Asha');
  });

  it('refuses empty, long and repeated names, and leaves nothing behind', async () => {
    await data.createVault(PASS, { name: 'Asha  Traders' });
    data.logOut();
    const stored = (await dumpDatabases()).length;
    expect(await codeOf(data.createVault(NEXT, { name: ' asha traders ' }))).toBe('name-taken');
    expect(await codeOf(data.createVault(NEXT, { name: '  ' }))).toBe('invalid-account-name');
    expect(await codeOf(data.createVault(NEXT, { name: 'x'.repeat(61) }))).toBe('invalid-account-name');
    expect((await dumpDatabases()).length).toBe(stored);
    expect(await names(data)).toEqual(['Asha Traders']);
  });

  it('gives a name to only one of two accounts created at once', async () => {
    const other = await openTab();
    const results = await Promise.all([codeOf(data.createVault(PASS, { name: 'Asha' })), codeOf(other.createVault(NEXT, { name: 'Asha' }))]);
    expect(results.sort()).toEqual(['name-taken', 'resolved']);
    expect(await names(data)).toEqual(['Asha']);
  });

  it('renames only the open account', async () => {
    await twoAccounts();
    expect(await codeOf(data.renameAccount('asha'))).toBe('name-taken');
    await data.renameAccount('RAVI');
    expect(await names(data)).toEqual(['Asha', 'RAVI']);
    data.logOut();
    expect(await codeOf(data.renameAccount('Someone'))).toBe('locked');
  });

  it('deletes one account and leaves the others', async () => {
    const { asha, ravi } = await twoAccounts();
    data.logOut();
    await data.deleteAccount(asha);
    expect(await names(data)).toEqual(['Ravi']);
    expect(await codeOf(data.unlock(PASS, asha))).toBe('vault-changed');
    await data.unlock(NEXT, ravi);
    expect(await numbers(data)).toEqual(['RAVI-1']);
    await data.deleteAccount(ravi);
    expect(data.isUnlocked()).toBe(false);
    expect(await data.vaultExists()).toBe(false);
  });

  it('changes the passphrase of one account only', async () => {
    const { asha, ravi } = await twoAccounts();
    await data.changePassphrase(NEXT, 'yet another passphrase');
    data.logOut();
    await data.unlock(PASS, asha);
    data.logOut();
    await data.unlock('yet another passphrase', ravi);
  });

  it('restores a backup as another account, beside the first', async () => {
    await data.createVault(PASS, { name: 'Asha' });
    await data.saveInvoice(makeInput({ number: 'ASHA-1' }));
    const backup = await data.exportBackup();
    await data.saveInvoice(makeInput({ number: 'ASHA-2' }));
    data.logOut();
    expect(await codeOf(data.restoreBackup(backup, PASS, { asAccount: 'Asha' }))).toBe('name-taken');
    await data.restoreBackup(backup, PASS, { asAccount: 'Copy' });
    expect(await numbers(data)).toEqual(['ASHA-1']);
    expect(await names(data)).toEqual(['Asha', 'Copy']);
  });

  it('deletes every account with all local data', async () => {
    await twoAccounts();
    await data.deleteAllData();
    expect(await indexedDB.databases()).toEqual([]);
    expect(await data.vaultExists()).toBe(false);
  });
});

describe('accounts in several tabs', () => {
  it('logs out only tabs with the same account', async () => {
    const { asha } = await twoAccounts();
    const [same, different] = [await openTab(), await openTab()];
    await same.unlock(NEXT);
    await different.unlock(PASS, asha);
    const events: DataEvent[] = [];
    same.subscribe((event) => events.push(event));
    data.logOut();
    await vi.waitFor(() => expect(same.isUnlocked()).toBe(false));
    expect(events).toContainEqual({ type: 'lock', external: true, loggedOut: true });
    expect(different.isUnlocked()).toBe(true);
    await different.saveInvoice(makeInput({ number: 'ASHA-2' }));
    expect(await numbers(different)).toHaveLength(2);
  });

  it('closes a deleted account elsewhere, and tells the login page about new ones', async () => {
    const { ravi } = await twoAccounts();
    const [open, waiting] = [await openTab(), await openTab()];
    await open.unlock(NEXT, ravi);
    let told = 0;
    waiting.subscribe((event) => { if (event.type === 'accounts') told++; });
    await data.deleteAccount(ravi);
    await vi.waitFor(() => expect(open.isUnlocked()).toBe(false));
    await vi.waitFor(() => expect(told).toBeGreaterThan(0));
    expect(await names(waiting)).toEqual(['Asha']);
  });
});

describe('a workspace from version 1.1', () => {
  type Row = Record<string, unknown>;
  const revive = (value: unknown): unknown => {
    if (!value || typeof value !== 'object') return value;
    if ('buffer' in value) return Uint8Array.from(Buffer.from(value.buffer as string, 'base64')).buffer;
    if ('bytes' in value) return Uint8Array.from(Buffer.from(value.bytes as string, 'base64'));
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, revive(item)]));
  };
  beforeEach(() => new Promise<void>((resolve) => {
    const open = indexedDB.open('invoice-follow-up', 1);
    open.onupgradeneeded = () => {
      for (const store of ['meta', 'records'] as const) {
        const target = open.result.createObjectStore(store, { keyPath: 'id' });
        (old[store] as Row[]).forEach((row) => target.put(revive(row)));
      }
    };
    open.onsuccess = () => { open.result.close(); resolve(); };
  }));

  it('becomes the first account, with its passphrase, records and backup date', async () => {
    expect(await names(data)).toEqual(['My account']);
    await data.unlock(old.passphrase);
    expect((await data.listInvoices())[0]).toMatchObject({ customerName: 'Old Version Traders', number: 'OV-1' });
    expect((await data.listActivity()).map(({ text }) => text)).toContain('Spoke before the update');
    expect(data.backupStatus()).toMatchObject({ lastAt: expect.any(String), changed: false });
    await data.renameAccount('Asha');
    await data.changePassphrase(old.passphrase, NEXT);
    data.logOut();
    await data.unlock(NEXT);
    expect(await numbers(data)).toEqual(['OV-1']);
    expect(await names(data)).toEqual(['Asha']);
  });

  it('is listed once when two tabs find it together', async () => {
    const other = await openTab();
    await Promise.all([data.listAccounts(), other.listAccounts()]);
    expect(await names(data)).toEqual(['My account']);
  });

  it('does not come back after it is deleted', async () => {
    await data.createVault(PASS, { name: 'New' });
    expect(await names(data)).toEqual(['My account', 'New']);
    await data.deleteAccount('main');
    expect(await names(data)).toEqual(['New']);
  });

  it('has backups that still open', async () => {
    await data.restoreBackup(new Blob([old.backup]), old.passphrase, { asAccount: 'Restored' });
    expect(await numbers(data)).toEqual(['OV-1']);
  });
});

describe('items and files', () => {
  const item = (id: string) => ({ kind: 'draft', id, form: id, values: {}, updatedAt: '' }) as const;
  const save = (tab: Tab, id: string, text: string) => tab.vault.mutate(() => ({
    items: [item(`about-${id}`)], files: [{ id, bytes: bytesOf(text) }], result: undefined,
  }));

  it('keeps them encrypted, through a lock and a passphrase change', async () => {
    await data.createVault(PASS);
    await save(data, 'one', 'ZZMARKFILE');
    expect(rawText(await dumpDatabases())).not.toMatch(/ZZMARK|attachment/);
    await data.changePassphrase(PASS, NEXT);
    await save(data, 'two', 'second');
    data.logOut();
    expect(await codeOf(data.vault.readFile('one'))).toBe('locked');
    await data.unlock(NEXT);
    expect([...data.vault.openRecords().items.keys()].sort()).toEqual(['about-one', 'about-two']);
    expect(textOf(await data.vault.readFile('one'))).toBe('ZZMARKFILE');
    expect(textOf(await data.vault.readFile('two'))).toBe('second');
    await data.vault.mutate(() => ({ remove: ['about-one'], removeFiles: ['one'], result: undefined }));
    expect(await data.vault.readFile('one')).toBeUndefined();
    expect([...data.vault.openRecords().items.keys()]).toEqual(['about-two']);
  });

  it('agrees on one file key when two tabs add the first files at once', async () => {
    await data.createVault(PASS);
    const other = await openTab();
    await other.unlock(PASS);
    await Promise.all([save(data, 'a', 'from a'), save(other, 'b', 'from b')]);
    data.logOut();
    await data.unlock(PASS);
    expect(textOf(await data.vault.readFile('a'))).toBe('from a');
    expect(textOf(await data.vault.readFile('b'))).toBe('from b');
  });

  it('leaves the backup status alone after a quiet write', async () => {
    await data.createVault(PASS);
    await data.saveInvoice(makeInput());
    await data.exportBackup();
    const quietly = () => data.vault.mutate(() => ({ items: [item('d')], quiet: true, result: undefined }));
    await quietly();
    expect(data.backupStatus().changed).toBe(false);
    await data.saveInvoice(makeInput({ number: 'MP-002' }));
    await quietly();
    expect(data.backupStatus().changed).toBe(true);
  });

  it('takes both when an account is created', async () => {
    await data.vault.initialise(PASS, {
      invoices: [], activity: [], items: [item('i')], files: [{ id: 'f', bytes: bytesOf('restored') }],
    });
    expect(textOf(await data.vault.readFile('f'))).toBe('restored');
    await data.deleteAccount(data.currentAccountId()!);
    expect((await dumpDatabases()).length).toBe(0);
  });
});
