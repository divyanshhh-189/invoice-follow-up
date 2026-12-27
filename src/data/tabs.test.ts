import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataEvent } from './types';
import { makeInput, memoryStorage } from './test-utils';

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

describe('two tabs', () => {
  let other: Data;
  beforeEach(async () => {
    await data.createVault(PASS);
    other = await openTab();
    await other.unlock(PASS);
  });

  it('shows one tab’s changes in the other', async () => {
    const events: DataEvent[] = [];
    other.subscribe((event) => events.push(event));
    await data.saveInvoice(makeInput());
    await vi.waitFor(async () => expect(await other.listInvoices()).toHaveLength(1));
    await vi.waitFor(() => expect(events).toContainEqual({ type: 'data', external: true }));
  });

  it('loses nothing when both write at once', async () => {
    await Promise.all([1, 2, 3].flatMap((n) => [
      data.saveInvoice(makeInput({ number: `A-${n}` })), other.saveInvoice(makeInput({ number: `B-${n}` })),
    ]));
    data.lock();
    await data.unlock(PASS);
    expect((await data.listInvoices()).map((invoice) => invoice.number).sort())
      .toEqual(['A-1', 'A-2', 'A-3', 'B-1', 'B-2', 'B-3']);
  });

  it('locks every tab, or only the idle one', async () => {
    data.lock({ thisTabOnly: true });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(other.isUnlocked()).toBe(true);
    await data.unlock(PASS);
    data.lock();
    await vi.waitFor(() => expect(other.isUnlocked()).toBe(false));
  });

  it('locks the other tab when the passphrase changes', async () => {
    await data.changePassphrase(PASS, NEXT);
    expect(data.isUnlocked()).toBe(true);
    await vi.waitFor(() => expect(other.isUnlocked()).toBe(false));
    await other.unlock(NEXT);
  });

  it('cannot write into a vault that was deleted or replaced', async () => {
    await data.deleteAllData();
    await data.createVault(NEXT);
    expect(['vault-changed', 'locked']).toContain(await codeOf(other.saveInvoice(makeInput())));
    expect(other.isUnlocked()).toBe(false);
    expect(await data.listInvoices()).toEqual([]);
  });
});
