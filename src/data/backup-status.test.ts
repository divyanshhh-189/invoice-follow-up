import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as data from './index';
import { makeInput, makeInvoice, memoryStorage } from './test-utils';

const PASS = 'correct horse battery';

describe('backup record', () => {
  beforeEach(async () => {
    data.lock();
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('localStorage', memoryStorage());
    await data.createVault(PASS);
  });

  it('remembers the last backup through a lock, and whether records changed since', async () => {
    expect(data.backupStatus()).toEqual({ changed: false });
    await data.saveInvoice(makeInput());
    expect(data.backupStatus()).toEqual({ changed: true });
    await data.exportBackup();
    expect(data.backupStatus()).toEqual({ lastAt: expect.any(String), changed: false });
    data.lock();
    await data.unlock(PASS);
    expect(data.backupStatus()).toEqual({ lastAt: expect.any(String), changed: false });
    await data.saveInvoice(makeInput({ number: 'MP-002' }));
    expect(data.backupStatus()).toEqual({ lastAt: expect.any(String), changed: true });
  });

  it('starts again after a passphrase change, because older backups need the old one', async () => {
    await data.saveInvoice(makeInput());
    await data.exportBackup();
    await data.changePassphrase(PASS, 'a different passphrase');
    expect(data.backupStatus()).toEqual({ changed: true });
  });

  it('counts the backup a new device was set up from', async () => {
    await data.saveInvoice(makeInput());
    const backup = await data.exportBackup();
    await data.deleteAllData();
    await data.restoreBackup(backup, PASS);
    expect(data.backupStatus()).toEqual({ lastAt: JSON.parse(await backup.text()).createdAt, changed: false });
  });

  it('counts a change made while the backup was being written', async () => {
    await data.saveInvoice(makeInput());
    await Promise.all([data.exportBackup(), data.saveInvoice(makeInput({ number: 'MP-002' }))]);
    expect(data.backupStatus().changed).toBe(true);
  });
});

describe('backupDue', () => {
  const settings = { theme: 'paper', lockMinutes: 5, backupDays: 7, wording: 'en', shortcuts: true, alerts: false } as const;
  const own = [makeInvoice({ createdAt: '2026-06-10T09:00:00.000Z' })];
  const last = (date: string, changed = true) => ({ lastAt: `${date}T09:00:00.000Z`, changed });

  it('waits for the chosen number of days, and only matters when something changed', () => {
    expect(data.backupDue(last('2026-06-14'), own, settings, '2026-06-20')).toBe(false);
    expect(data.backupDue(last('2026-06-13'), own, settings, '2026-06-20')).toBe(true);
    expect(data.backupDue(last('2026-06-13', false), own, settings, '2026-06-20')).toBe(false);
  });
  it('asks for a first backup the day after the first real invoice', () => {
    expect(data.backupDue({ changed: true }, own, settings, '2026-06-10')).toBe(false);
    expect(data.backupDue({ changed: true }, own, settings, '2026-06-11')).toBe(true);
    expect(data.backupDue({ changed: true }, [makeInvoice({ isSample: true })], settings, '2026-06-20')).toBe(false);
  });
  it('respects "tomorrow" and "never"', () => {
    const status = last('2026-06-01');
    expect(data.backupDue(status, own, { ...settings, backupSnoozedUntil: '2026-06-21' }, '2026-06-20')).toBe(false);
    expect(data.backupDue(status, own, { ...settings, backupSnoozedUntil: '2026-06-21' }, '2026-06-21')).toBe(true);
    expect(data.backupDue(status, own, { ...settings, backupDays: 0 }, '2026-06-20')).toBe(false);
  });
});
