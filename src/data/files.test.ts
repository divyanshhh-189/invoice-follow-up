import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as data from './index';
import { makeInput, memoryStorage } from './test-utils';

const PASS = 'correct horse battery';
const NEXT = 'a different passphrase';
const codeOf = (promise: Promise<unknown>) => promise.then(() => 'resolved', (error: { code?: string }) => error.code);

beforeEach(async () => {
  data.lock();
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('localStorage', memoryStorage());
  await data.createVault(PASS);
});

describe('backup', () => {
  it('restores on a new device with the backup’s passphrase', async () => {
    const saved = await data.saveInvoice(makeInput());
    const activity = await data.listActivity();
    const backup = await data.exportBackup();
    await data.deleteAllData();
    await data.restoreBackup(backup, PASS);
    expect(await data.listInvoices()).toEqual([saved]);
    expect(await data.listActivity()).toEqual(activity);
    data.lock();
    await data.unlock(PASS);
    expect(await data.listInvoices()).toEqual([saved]);
  });

  it('replaces records but keeps the app’s own passphrase', async () => {
    const saved = await data.saveInvoice(makeInput());
    const backup = await data.exportBackup();
    await data.changePassphrase(PASS, NEXT);
    await data.saveInvoice(makeInput({ number: 'LATER' }));
    expect(await data.inspectBackup(backup, PASS)).toMatchObject({ invoiceCount: 1, activityCount: 1 });
    expect(await data.listInvoices()).toHaveLength(2);
    await data.restoreBackup(backup, PASS);
    expect(await data.listInvoices()).toEqual([saved]);
    data.lock();
    expect(await codeOf(data.unlock(PASS))).toBe('wrong-passphrase');
    await data.unlock(NEXT);
    expect(await data.listInvoices()).toEqual([saved]);
  });

  it('is unreadable without the passphrase', async () => {
    await data.saveInvoice(makeInput({ customerName: 'ZZMARK' }));
    const text = await (await data.exportBackup()).text();
    expect(text).not.toContain('ZZMARK');
    expect(Buffer.from(JSON.parse(text).data, 'base64').toString('latin1')).not.toContain('ZZMARK');
  });

  it('refuses bad files and leaves the records alone', async () => {
    const saved = await data.saveInvoice(makeInput());
    const good = JSON.parse(await (await data.exportBackup()).text());
    const file = (value: unknown) => new Blob([typeof value === 'string' ? value : JSON.stringify(value)]);
    expect(await codeOf(data.restoreBackup(file(good), 'wrong horse battery'))).toBe('wrong-passphrase');
    expect(await codeOf(data.restoreBackup(file({ ...good, createdAt: '2020-01-01T00:00:00.000Z' }), PASS))).toBe('wrong-passphrase');
    for (const bad of ['', 'not json', '[]', 'null', { ...good, version: 99 }, { ...good, data: 5 }, { ...good, iv: '***' },
      { ...good, kdf: { ...good.kdf, iterations: 1e12 } }, { ...good, kdf: { ...good.kdf, iterations: 1 } }]) {
      expect(await codeOf(data.restoreBackup(file(bad), PASS))).toBe('invalid-backup');
    }
    expect(await data.listInvoices()).toEqual([saved]);
  });

  it('needs the app unlocked when there are records to replace', async () => {
    const backup = await data.exportBackup();
    data.lock();
    expect(await codeOf(data.restoreBackup(backup, PASS))).toBe('locked');
    expect(await codeOf(data.exportBackup())).toBe('locked');
  });
});

describe('CSV export', () => {
  it('writes chosen records, quoted, with formulas defused', async () => {
    const one = await data.saveInvoice(makeInput({
      customerName: '=HYPERLINK("x")', number: '+1', notes: 'Line one\nsays "hi", twice', amountMinor: 123450,
    }));
    await data.saveInvoice(makeInput({ number: 'OTHER' }));
    const csv = await (await data.exportCsv([one.id])).text();
    const rows = csv.split('\r\n');
    expect(rows[0]).toMatch(/Customer,Email,Invoice number,Amount,Currency/);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain(`,'+1,1234.50,USD,`);
    expect(csv).toContain('"Line one\nsays ""hi"", twice"');
    expect(csv).not.toContain('OTHER');
    expect(await (await data.exportCsv()).text()).toContain('OTHER');
  });
});

describe('settings', () => {
  it('works while locked and survives bad stored values', () => {
    data.lock();
    expect(data.getSettings()).toEqual({ theme: 'paper', lockMinutes: 5, backupDays: 7, wording: 'en', shortcuts: true, alerts: false });
    expect(data.saveSettings({ theme: 'night' })).toEqual({ theme: 'night', lockMinutes: 5, backupDays: 7, wording: 'en', shortcuts: true, alerts: false });
    expect(data.getSettings().theme).toBe('night');
    localStorage.setItem('invoice-follow-up.settings', '{"theme":"neon","lockMinutes":-4,"backupDays":-1,"backupSnoozedUntil":"soon"}');
    expect(data.getSettings()).toEqual({ theme: 'paper', lockMinutes: 5, backupDays: 7, wording: 'en', shortcuts: true, alerts: false });
    localStorage.setItem('invoice-follow-up.settings', '{oops');
    expect(data.getSettings()).toEqual({ theme: 'paper', lockMinutes: 5, backupDays: 7, wording: 'en', shortcuts: true, alerts: false });
  });
});
