import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { folderFileName } from './folder-backup';
import * as data from './index';
import { newRecoveryCode, readRecoveryCode } from './recovery';
import { dumpDatabases, makeInput, memoryStorage, rawText } from './test-utils';

const PASS = 'correct horse battery';
const NEXT = 'a different passphrase';
const codeOf = (promise: Promise<unknown>) => promise.then(() => 'resolved', (error: { code?: string }) => error.code);
const file = { name: 'proof.pdf', type: 'application/pdf', bytes: new TextEncoder().encode('%PDF proof').buffer as ArrayBuffer };

async function turnOn(): Promise<string> {
  const { code, turnOn: confirm } = await data.prepareRecovery(PASS);
  await confirm();
  return code;
}

let account: string;
beforeEach(async () => {
  data.lock();
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('localStorage', memoryStorage());
  await data.createVault(PASS);
  account = data.currentAccountId()!;
});

describe('the code', () => {
  it('is different every time and read whatever its case, spacing and lookalikes', () => {
    const code = newRecoveryCode();
    expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){5}[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(newRecoveryCode()).not.toBe(code);
    expect(readRecoveryCode(` ${code.toLowerCase().replaceAll('-', ' ')} `)).toBe(code.replaceAll('-', ''));
    expect(readRecoveryCode('OIL0-0000-0000-0000-0000-0000')).toBe('011000000000000000000000');
    expect(readRecoveryCode(code.slice(1))).toBeUndefined();
  });
});

describe('opening an account with a recovery code', () => {
  it('keeps every record and file, sets the new passphrase and uses the code up', async () => {
    const invoice = await data.saveInvoice(makeInput());
    const attached = await data.addAttachment(invoice.id, file);
    const code = await turnOn();
    // Records saved after the code was made are covered too.
    const later = await data.saveInvoice(makeInput({ number: 'MP-002' }));
    data.lock();
    expect(await data.accountHasRecovery(account)).toBe(true);
    await data.recoverAccount(account, code.toLowerCase(), NEXT);
    expect(await data.listInvoices()).toEqual([invoice, later]);
    expect(new Uint8Array(await data.readAttachment(attached.id))).toEqual(new Uint8Array(file.bytes));
    expect(data.hasRecovery()).toBe(false);
    data.lock();
    expect(await codeOf(data.unlock(PASS))).toBe('wrong-passphrase');
    expect(await codeOf(data.recoverAccount(account, code, PASS))).toBe('wrong-recovery-code');
    await data.unlock(NEXT);
    expect(await data.listInvoices()).toEqual([invoice, later]);
    expect(new Uint8Array(await data.readAttachment(attached.id))).toEqual(new Uint8Array(file.bytes));
  });

  it('refuses a wrong code, a short passphrase and an account without a code', async () => {
    data.lock();
    expect(await codeOf(data.recoverAccount(account, newRecoveryCode(), NEXT))).toBe('wrong-recovery-code');
    await data.unlock(PASS);
    const code = await turnOn();
    data.lock();
    expect(await codeOf(data.recoverAccount(account, newRecoveryCode(), NEXT))).toBe('wrong-recovery-code');
    expect(await codeOf(data.recoverAccount(account, 'nonsense', NEXT))).toBe('wrong-recovery-code');
    expect(await codeOf(data.recoverAccount(account, code, 'short'))).toBe('weak-passphrase');
    expect(data.isUnlocked()).toBe(false);
    await data.unlock(PASS);
  });

  it('works only once confirmed, and not after it is replaced, turned off or the passphrase changes', async () => {
    expect(await codeOf(data.prepareRecovery('not the passphrase'))).toBe('wrong-passphrase');
    const unconfirmed = await data.prepareRecovery(PASS);
    expect(data.hasRecovery()).toBe(false);
    const first = await turnOn();
    const second = await turnOn();
    data.lock();
    for (const code of [unconfirmed.code, first]) expect(await codeOf(data.recoverAccount(account, code, NEXT))).toBe('wrong-recovery-code');
    await data.unlock(PASS);
    await data.removeRecovery();
    data.lock();
    expect(await data.accountHasRecovery(account)).toBe(false);
    expect(await codeOf(data.recoverAccount(account, second, NEXT))).toBe('wrong-recovery-code');
    await data.unlock(PASS);
    const third = await turnOn();
    const stale = await data.prepareRecovery(PASS);
    await data.changePassphrase(PASS, NEXT);
    expect(data.hasRecovery()).toBe(false);
    expect(await codeOf(stale.turnOn())).toBe('vault-changed');
    data.lock();
    expect(await codeOf(data.recoverAccount(account, third, PASS))).toBe('wrong-recovery-code');
  });

  it('leaves the old passphrase and code working when writing fails halfway', async () => {
    const saved = await data.saveInvoice(makeInput());
    const code = await turnOn();
    data.lock();
    const put = IDBObjectStore.prototype.put;
    let calls = 0;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
      if (++calls === 2) throw new DOMException('full', 'QuotaExceededError');
      return put.apply(this, args);
    });
    expect(await codeOf(data.recoverAccount(account, code, NEXT))).toBe('storage-full');
    vi.restoreAllMocks();
    await data.unlock(PASS);
    data.lock();
    await data.recoverAccount(account, code, NEXT);
    expect(await data.listInvoices()).toEqual([saved]);
  });

  it('is never stored in a readable form', async () => {
    const code = await turnOn();
    const backup = await (await data.exportBackup()).text();
    const raw = rawText(await dumpDatabases()) + JSON.stringify(Object.entries(localStorage)) + backup;
    expect(raw).not.toContain(code);
    expect(raw).not.toContain(code.replaceAll('-', ''));
    expect(raw).not.toContain(PASS);
  });
});

describe('backups and recovery codes', () => {
  it('asks for a new backup once a code is on, and that one opens with it', async () => {
    const saved = await data.saveInvoice(makeInput());
    const before = await data.exportBackup();
    const code = await turnOn();
    expect(data.backupStatus().changed).toBe(true);
    const backup = await data.exportBackup();
    await data.deleteAllData();
    expect(await codeOf(data.inspectBackup(before, { recoveryCode: code }))).toBe('wrong-recovery-code');
    expect(await codeOf(data.inspectBackup(backup, { recoveryCode: newRecoveryCode() }))).toBe('wrong-recovery-code');
    expect(await data.inspectBackup(backup, { recoveryCode: code })).toMatchObject({ invoiceCount: 1 });
    expect(await codeOf(data.restoreBackup(backup, { recoveryCode: code }, { asAccount: 'New' }))).toBe('weak-passphrase');
    expect(await data.vaultExists()).toBe(false);
    await data.restoreBackup(backup, { recoveryCode: code }, { asAccount: 'New', newPassphrase: NEXT });
    expect(await data.listInvoices()).toEqual([saved]);
    // The old file needs the old secrets, so it doesn't count as a backup of the new account.
    expect(data.backupStatus()).toEqual({ changed: true });
    data.lock();
    await data.unlock(NEXT);
  });

  it('replaces the open account’s records and still opens with the passphrase', async () => {
    const saved = await data.saveInvoice(makeInput());
    const code = await turnOn();
    const backup = await data.exportBackup();
    await data.saveInvoice(makeInput({ number: 'LATER' }));
    await data.restoreBackup(backup, { recoveryCode: code });
    expect(await data.listInvoices()).toEqual([saved]);
    expect(await data.inspectBackup(backup, PASS)).toMatchObject({ invoiceCount: 1 });
  });

  it('refuses a damaged recovery part but still takes the passphrase', async () => {
    await data.saveInvoice(makeInput());
    const code = await turnOn();
    const good = JSON.parse(await (await data.exportBackup()).text());
    const bad = new Blob([JSON.stringify({ ...good, recovery: { ...good.recovery, kdf: { ...good.recovery.kdf, iterations: 1 } } })]);
    expect(await codeOf(data.inspectBackup(bad, { recoveryCode: code }))).toBe('invalid-backup');
    expect(await data.inspectBackup(bad, PASS)).toMatchObject({ invoiceCount: 1 });
  });
});

it('names automatic backups by weekday, apart for each account', () => {
  expect(folderFileName('ab12cd', new Date(2026, 11, 28, 9))).toBe('invoice-follow-up-auto-ab12cd-mon.json');
  expect(folderFileName('ab12cd', new Date(2027, 0, 3, 23))).toBe('invoice-follow-up-auto-ab12cd-sun.json');
});
