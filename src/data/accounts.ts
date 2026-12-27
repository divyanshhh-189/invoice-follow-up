import { DB_PREFIX, FIRST_ACCOUNT, readMeta, transact } from './db';
import { InvalidAccountNameError, NameTakenError } from './errors';
import type { Account } from './types';

/**
 * The accounts on this device. Not encrypted, because the login page must list them before anyone has logged in.
 * It holds names and dates only. Whether someone may open an account is decided by the encryption, not by this list.
 */
const DATABASE = { name: `${DB_PREFIX}-accounts`, version: 1, stores: ['accounts'] } as const;

export const DEFAULT_ACCOUNT_NAME = 'My account';
export const MAX_ACCOUNT_NAME = 60;

export function cleanName(name: string): string {
  const clean = name.normalize('NFKC').trim().replace(/\s+/g, ' ');
  if (!clean || [...clean].length > MAX_ACCOUNT_NAME) throw new InvalidAccountNameError(MAX_ACCOUNT_NAME);
  return clean;
}
const nameKey = (name: string): string => name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

const isTaken = (accounts: Account[], name: string, exceptId?: string): boolean => (
  accounts.some((account) => account.id !== exceptId && nameKey(account.name) === nameKey(name))
);

export function freeName(accounts: Account[]): string {
  let name = DEFAULT_ACCOUNT_NAME;
  for (let n = 2; isTaken(accounts, name); n++) name = `${DEFAULT_ACCOUNT_NAME} ${n}`;
  return name;
}

async function read(): Promise<Account[]> {
  const all = await transact(DATABASE, 'readonly', '', ({ accounts }) => accounts.getAll());
  return all.result as Account[];
}

/** Changes one account in one step: `change` gets it as stored, and all of them, and returns what to store. */
async function update(id: string, change: (current: Account | undefined, all: Account[]) => Account | undefined): Promise<void> {
  // Two transactions could interleave with another tab, so the list is read and written in the same one.
  let failure: unknown;
  await transact(DATABASE, 'readwrite', id, ({ accounts }, current) => {
    const all = accounts.getAll();
    all.onsuccess = () => {
      try {
        const next = change(current as Account | undefined, all.result as Account[]);
        if (next) accounts.put(next);
      } catch (error) {
        failure = error;
      }
    };
  });
  if (failure) throw failure;
}

/** By name. A workspace from before accounts existed joins the list the first time this runs. */
export async function listAccounts(): Promise<Account[]> {
  let accounts = await read();
  if (!accounts.some(({ id }) => id === FIRST_ACCOUNT) && await readMeta(FIRST_ACCOUNT)) {
    await update(FIRST_ACCOUNT, (current, all) => (current ? undefined : { id: FIRST_ACCOUNT, name: freeName(all) }));
    accounts = await read();
  }
  return accounts.sort((a, b) => a.name.localeCompare(b.name));
}

/** The one to offer first at login. */
export function lastUsed(accounts: Account[]): Account | undefined {
  return accounts.reduce<Account | undefined>((best, account) => (
    !best || (account.lastLoginAt ?? '') > (best.lastLoginAt ?? '') ? account : best
  ), undefined);
}

export async function requireFreeName(name: string): Promise<string> {
  const clean = cleanName(name);
  if (isTaken(await listAccounts(), clean)) throw new NameTakenError();
  return clean;
}

export function addAccount(account: Account): Promise<void> {
  return update(account.id, (_current, all) => {
    if (isTaken(all, account.name)) throw new NameTakenError();
    return account;
  });
}

export function setName(id: string, name: string): Promise<void> {
  const clean = cleanName(name);
  return update(id, (current, all) => {
    if (isTaken(all, clean, id)) throw new NameTakenError();
    return current && { ...current, name: clean };
  });
}

/** Never brings back an account that was deleted meanwhile. */
export function noteLogin(id: string): Promise<void> {
  return update(id, (current) => current && { ...current, lastLoginAt: new Date().toISOString() });
}

export function removeAccount(id: string): Promise<void> {
  return transact(DATABASE, 'readwrite', id, ({ accounts }) => void accounts.delete(id));
}

export function removeAllAccounts(): Promise<void> {
  return transact(DATABASE, 'readwrite', '', ({ accounts }) => void accounts.clear());
}
