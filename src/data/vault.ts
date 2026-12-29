import {
  addAccount, freeName, lastUsed, listAccounts, noteLogin, removeAccount, removeAllAccounts, requireFreeName, setName,
} from './accounts';
import {
  checkPassphrase, deriveKey, deriveKeyBytes, importKey, newKdf, open, openBytes, randomKeyBytes, seal, sealBytes, type KdfParams,
} from './crypto';
import {
  commit, deleteVault, dropEverything, readAll, readMeta, readStoredFile, type BackupFolder, type EncryptedRecord, type VaultMeta,
} from './db';
import { LockedError, StorageError, VaultChangedError, VaultExistsError, WrongPassphraseError, WrongRecoveryCodeError } from './errors';
import { emit, onTabMessage, tellOtherTabs } from './events';
import { newRecoveryCode, openWithRecovery, sealForRecovery } from './recovery';
import { sampleRecords } from './samples';
import { clearSettings } from './settings';
import type { Activity, BackupStatus, Invoice, StoredItem } from './types';

/** Decrypted records. They exist only here, in memory, and only while unlocked. */
export interface Records {
  invoices: Map<string, Invoice>;
  activity: Map<string, Activity>;
  items: Map<string, StoredItem>;
}

/** An attached file. Its name and what it belongs to are kept in an item. */
export interface FileBytes { id: string; bytes: ArrayBuffer; }

export interface Contents { invoices: Invoice[]; activity: Activity[]; items?: StoredItem[]; files?: FileBytes[]; }

interface Session {
  account: string;
  key: CryptoKey;
  meta: VaultMeta;
  records: Records;
}

type Row =
  | { type: 'invoice'; value: Invoice } | { type: 'activity'; value: Activity } | { type: 'item'; value: StoredItem };

/** What a change to the records does. */
export interface Plan<T> {
  invoices?: Invoice[];
  activity?: Activity[];
  items?: StoredItem[];
  /** Ids of invoices, activity or items. */
  remove?: string[];
  /** Saved or removed together with the records above. Read one with `readFile`. */
  files?: FileBytes[];
  removeFiles?: string[];
  /** For housekeeping, such as an autosaved draft: it does not make the last backup look out of date. */
  quiet?: boolean;
  result: T;
}

const VERIFIER = 'invoice-follow-up';

let session: Session | undefined;
/** The account a login is in progress for. */
let opening: string | undefined;
/** Goes up on every lock, so work that began before it cannot unlock the app again. */
let lockCount = 0;
/** Writes run one at a time. */
let queue: Promise<unknown> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task);
  queue = run.catch(() => undefined);
  return run;
}

function requireSession(): Session {
  if (!session) throw new LockedError();
  return session;
}

/** Throws if the app was locked while `current` was in use. */
function requireStill(current: Session): void {
  if (session !== current) throw new LockedError();
}

export function openRecords(): Records {
  return requireSession().records;
}

function dropSession(external: boolean, loggedOut = false): void {
  lockCount++;
  if (!session) return;
  Object.values(session.records).forEach((records) => records.clear());
  session = undefined;
  emit('lock', external, loggedOut);
}

function accountsChanged(): void {
  emit('accounts');
  tellOtherTabs('accounts');
}

const contextFor = (keyId: string, id: string): string => `${keyId}/${id}`;

function sealRows(key: CryptoKey, keyId: string, rows: Row[]): Promise<EncryptedRecord[]> {
  return Promise.all(rows.map(async (row) => (
    { id: row.value.id, ...await seal(key, row, contextFor(keyId, row.value.id)) }
  )));
}

async function openRows(key: CryptoKey, keyId: string, stored: EncryptedRecord[]): Promise<Records> {
  const rows = await Promise.all(stored.map((record) => open(key, record, contextFor(keyId, record.id))));
  const records: Records = { invoices: new Map(), activity: new Map(), items: new Map() };
  for (const row of rows as (Row | undefined)[]) {
    if (!row) throw new StorageError('damaged');
    if (row.type === 'invoice') records.invoices.set(row.value.id, row.value);
    else if (row.type === 'activity') records.activity.set(row.value.id, row.value);
    else records.items.set(row.value.id, row.value);
  }
  return records;
}

const toRows = (invoices: Iterable<Invoice>, activity: Iterable<Activity>, items: Iterable<StoredItem>): Row[] => [
  ...Array.from(invoices, (value): Row => ({ type: 'invoice', value })),
  ...Array.from(activity, (value): Row => ({ type: 'activity', value })),
  ...Array.from(items, (value): Row => ({ type: 'item', value })),
];

/*
 * Files have a random key of their own, sealed with the passphrase's key. Changing the passphrase seals that key
 * again and leaves the files as they are, because encrypting them all again would mean holding them all in memory.
 */
const fileKeyContext = (keyId: string): string => contextFor(keyId, 'file-key');
const fileContext = (id: string): string => `file/${id}`;

async function openFileKey(key: CryptoKey, { fileKey, keyId }: VaultMeta): Promise<ArrayBuffer | undefined> {
  if (!fileKey) return undefined;
  const bytes = await openBytes(key, fileKey, fileKeyContext(keyId));
  if (!bytes) throw new StorageError('damaged');
  return bytes;
}

/** Adds the file key to `meta` if it has none yet. */
async function sealFiles(key: CryptoKey, meta: VaultMeta, files: FileBytes[]): Promise<EncryptedRecord[]> {
  if (!files.length) return [];
  const raw = await openFileKey(key, meta) ?? randomKeyBytes();
  meta.fileKey ??= await sealBytes(key, raw, fileKeyContext(meta.keyId));
  const fileKey = await importKey(raw);
  return Promise.all(files.map(async ({ id, bytes }) => ({ id, ...await sealBytes(fileKey, bytes, fileContext(id)) })));
}

const verifierContext = (keyId: string): string => contextFor(keyId, 'verifier');

async function newKey(passphrase: string, kdf: KdfParams = newKdf()): Promise<{ key: CryptoKey; meta: VaultMeta }> {
  const key = await deriveKey(passphrase, kdf);
  const keyId = crypto.randomUUID();
  const verifier = await seal(key, VERIFIER, verifierContext(keyId));
  return { key, meta: { id: 'vault', format: 1, keyId, revision: 1, kdf, verifier } };
}

async function keyFor(passphrase: string, meta: VaultMeta): Promise<CryptoKey> {
  const key = await deriveKey(passphrase, meta.kdf);
  if (await open(key, meta.verifier, verifierContext(meta.keyId)) !== VERIFIER) throw new WrongPassphraseError();
  return key;
}

export const isUnlocked = (): boolean => session !== undefined;

export const currentAccountId = (): string | undefined => session?.account;

export async function vaultExists(): Promise<boolean> {
  return (await listAccounts()).length > 0;
}

/** Creates an account holding the given records, and opens it. */
export async function initialise(
  passphrase: string, { invoices, activity, items = [], files = [] }: Contents,
  { name, backedUpAt }: { name?: string; backedUpAt?: string } = {},
): Promise<void> {
  if (session) throw new VaultExistsError();
  const startedAt = lockCount;
  const now = new Date().toISOString();
  const account = {
    id: crypto.randomUUID(), createdAt: now, lastLoginAt: now,
    name: name === undefined ? freeName(await listAccounts()) : await requireFreeName(name),
  };
  const { key, meta } = await newKey(passphrase);
  if (backedUpAt) meta.backup = { at: backedUpAt, revision: meta.revision };
  const putFiles = await sealFiles(key, meta, files);
  const put = await sealRows(key, meta.keyId, toRows(invoices, activity, items));
  // The records come first, so an account that is listed always has them.
  await commit(account.id, { check: (current) => { if (current) throw new VaultExistsError(); }, meta, put, putFiles });
  try {
    await addAccount(account);
  } catch (error) {
    await deleteVault(account.id).catch(() => undefined);
    throw error;
  }
  accountsChanged();
  if (lockCount !== startedAt || session) throw new LockedError();
  const byId = <T extends { id: string }>(values: T[]) => new Map(values.map((value) => [value.id, value]));
  session = { account: account.id, key, meta, records: { invoices: byId(invoices), activity: byId(activity), items: byId(items) } };
  emit('unlock');
}

export async function createVault(
  passphrase: string, { withSamples = false, name }: { withSamples?: boolean; name?: string } = {},
): Promise<void> {
  checkPassphrase(passphrase);
  await initialise(passphrase, withSamples ? sampleRecords() : { invoices: [], activity: [] }, { name });
}

export async function unlock(passphrase: string, accountId?: string): Promise<void> {
  const startedAt = lockCount;
  const account = accountId ?? lastUsed(await listAccounts())?.id;
  if (!account) throw new VaultChangedError();
  opening = account;
  try {
    const { meta, records: stored } = await readAll(account);
    if (!meta) {
      // A deletion was cut short after the records went. Finish it.
      await removeAccount(account);
      accountsChanged();
      throw new VaultChangedError();
    }
    const key = await keyFor(passphrase, meta);
    const records = await openRows(key, meta.keyId, stored);
    if (lockCount !== startedAt) throw new LockedError();
    session = { account, key, meta, records };
  } finally {
    opening = undefined;
  }
  emit('unlock');
  // Only a convenience for the next login, so a failure must not undo this one.
  await noteLogin(account).then(accountsChanged, () => undefined);
}

export function lock({ thisTabOnly = false } = {}): void {
  const account = session?.account ?? opening;
  dropSession(false);
  if (account && !thisTabOnly) tellOtherTabs('lock', account);
}

export function logOut(): void {
  const account = session?.account;
  dropSession(false, true);
  if (account) tellOtherTabs('logout', account);
}

export async function renameAccount(name: string): Promise<void> {
  await setName(requireSession().account, name);
  accountsChanged();
}

/** Brings this tab up to date with what another tab wrote. */
async function reload(current: Session): Promise<void> {
  const { meta, records: stored } = await readAll(current.account);
  requireStill(current);
  if (meta?.keyId !== current.meta.keyId) {
    dropSession(true);
    throw new VaultChangedError();
  }
  const records = await openRows(current.key, meta.keyId, stored);
  requireStill(current);
  current.meta = meta;
  current.records.invoices = records.invoices;
  current.records.activity = records.activity;
  current.records.items = records.items;
}

/** Another tab wrote since this one last read. Handled by reading again and retrying. */
class StaleError extends VaultChangedError {}

/**
 * Prepares a change and writes it, starting over on fresh records if another tab wrote in the meantime.
 * Encryption cannot run inside an IndexedDB transaction, so the transaction checks the revision instead.
 */
function writeFresh<T>(
  attempt: (current: Session, check: (meta: VaultMeta | undefined) => void) => Promise<T>,
): Promise<T> {
  return enqueue(async () => {
    const current = requireSession();
    for (;;) {
      requireStill(current);
      const { keyId, revision } = current.meta;
      try {
        return await attempt(current, (meta) => {
          requireStill(current);
          if (meta?.keyId !== keyId || meta.revision !== revision) throw new StaleError();
        });
      } catch (error) {
        if (!(error instanceof StaleError)) throw error;
        await reload(current);
      }
    }
  });
}

/** Applies a change to the records: all of it is saved, or none. `plan` may run again on fresher records. */
export async function mutate<T>(plan: (records: Records) => Plan<T>): Promise<T> {
  const result = await writeFresh(async (current, check) => {
    const { invoices = [], activity = [], items = [], remove = [], files = [], removeFiles = [], quiet, result: value } = plan(current.records);
    if (![invoices, activity, items, remove, files, removeFiles].some((list) => list.length)) return { value, changed: false };
    const meta = { ...current.meta, revision: current.meta.revision + 1 };
    if (quiet && meta.backup) meta.backup = { ...meta.backup, revision: meta.backup.revision + 1 };
    const put = await sealRows(current.key, meta.keyId, toRows(invoices, activity, items));
    const putFiles = await sealFiles(current.key, meta, files);
    await commit(current.account, { check, meta, put, remove, putFiles, removeFiles });
    tellOtherTabs('data', current.account);
    if (session === current) {
      current.meta = meta;
      for (const id of remove) Object.values(current.records).forEach((records) => records.delete(id));
      for (const invoice of invoices) current.records.invoices.set(invoice.id, invoice);
      for (const entry of activity) current.records.activity.set(entry.id, entry);
      for (const item of items) current.records.items.set(item.id, item);
    }
    return { value, changed: session === current };
  });
  if (result.changed) emit('data');
  return result.value;
}

/** Undefined when there is no such file. */
export async function readFile(id: string): Promise<ArrayBuffer | undefined> {
  const current = requireSession();
  const stored = await readStoredFile(current.account, id);
  requireStill(current);
  const raw = stored && await openFileKey(current.key, current.meta);
  if (!stored || !raw) return undefined;
  const bytes = await openBytes(await importKey(raw), stored, fileContext(id));
  requireStill(current);
  if (!bytes) throw new StorageError('damaged');
  return bytes;
}

type Version = Pick<VaultMeta, 'keyId' | 'revision'>;
export function versionNow(): Version {
  const { keyId, revision } = requireSession().meta;
  return { keyId, revision };
}

/** Notes that a backup holding the records as of `version` was made. */
export async function noteBackup(at: string, version: Version): Promise<void> {
  await writeFresh(async (current, check) => {
    if (current.meta.keyId !== version.keyId) return; // The passphrase changed, so this backup needs the old one.
    const next = current.meta.revision + 1;
    // The note takes a revision of its own, so that other tabs read it. It is not a change to the records.
    const meta = { ...current.meta, revision: next, backup: { at, revision: next - (current.meta.revision - version.revision) } };
    await commit(current.account, { check, meta });
    tellOtherTabs('data', current.account);
    if (session === current) current.meta = meta;
  });
  emit('data');
}

export function backupStatus(): BackupStatus {
  if (!session) return { changed: false };
  const { meta: { backup, revision }, records } = session;
  return backup ? { lastAt: backup.at, changed: revision !== backup.revision } : { changed: records.invoices.size > 0 };
}

/** Everything in an account, sealed again under a new key. Ends a recovery code, which was for the old key. */
async function sealAgain(
  { records, key, meta }: Pick<Session, 'records' | 'key' | 'meta'>, fresh: { key: CryptoKey; meta: VaultMeta },
): Promise<{ put: EncryptedRecord[]; meta: VaultMeta }> {
  const { invoices, activity, items } = records;
  const put = await sealRows(fresh.key, fresh.meta.keyId, toRows(invoices.values(), activity.values(), items.values()));
  const fileKey = await openFileKey(key, meta);
  return {
    put,
    meta: {
      ...fresh.meta, ...(meta.folder && { folder: meta.folder }),
      ...(fileKey && { fileKey: await sealBytes(fresh.key, fileKey, fileKeyContext(fresh.meta.keyId)) }),
    },
  };
}

export async function changePassphrase(currentPassphrase: string, next: string): Promise<void> {
  requireSession();
  checkPassphrase(next);
  await keyFor(currentPassphrase, requireSession().meta);
  const fresh = await newKey(next);
  await writeFresh(async (current, check) => {
    const { put, meta } = await sealAgain(current, fresh);
    // One transaction: either every record is under the new key, or every one is still under the old.
    await commit(current.account, { check, clear: 'records', meta, put });
    tellOtherTabs('vault', current.account);
    current.key = fresh.key;
    current.meta = meta;
  });
}

// --- Recovery code ---

export const hasRecovery = (): boolean => session?.meta.recovery !== undefined;

/** For the login page. */
export async function accountHasRecovery(id: string): Promise<boolean> {
  return (await readMeta(id))?.recovery !== undefined;
}

/** `quiet` changes leave the last backup up to date. */
async function changeMeta(change: Pick<VaultMeta, 'recovery' | 'folder'>, { quiet = false, keyId }: { quiet?: boolean; keyId?: string } = {}): Promise<void> {
  await writeFresh(async (current, check) => {
    if (keyId && current.meta.keyId !== keyId) throw new VaultChangedError();
    const meta = { ...current.meta, ...change, revision: current.meta.revision + 1 };
    if (quiet && meta.backup) meta.backup = { ...meta.backup, revision: meta.backup.revision + 1 };
    await commit(current.account, { check, meta });
    tellOtherTabs('data', current.account);
    if (session === current) current.meta = meta;
  });
  emit('data');
}

/** Makes a code, which opens nothing until `turnOn` is called. It replaces any code before it. */
export async function prepareRecovery(passphrase: string): Promise<{ code: string; turnOn: () => Promise<void> }> {
  const current = requireSession();
  const { keyId, kdf } = current.meta;
  await keyFor(passphrase, current.meta);
  const code = newRecoveryCode();
  const recovery = await sealForRecovery(await deriveKeyBytes(passphrase, kdf), code, kdf);
  requireStill(current);
  return { code, turnOn: () => changeMeta({ recovery }, { keyId }) };
}

export const removeRecovery = (): Promise<void> => changeMeta({ recovery: undefined });

/** Opens an account with its recovery code and gives it a new passphrase, in one step. Uses the code up. */
export async function recoverAccount(accountId: string, code: string, next: string): Promise<void> {
  checkPassphrase(next);
  const startedAt = lockCount;
  opening = accountId;
  try {
    const { meta: old, records: stored } = await readAll(accountId);
    if (!old) throw new VaultChangedError();
    const key = old.recovery && await openWithRecovery(old.recovery, code, old.kdf);
    if (!key) throw new WrongRecoveryCodeError();
    const records = await openRows(key, old.keyId, stored);
    const fresh = await newKey(next);
    const { put, meta } = await sealAgain({ records, key, meta: old }, fresh);
    if (lockCount !== startedAt || session) throw new LockedError();
    await commit(accountId, {
      check: (now) => { if (now?.keyId !== old.keyId || now.revision !== old.revision) throw new VaultChangedError(); },
      clear: 'records', meta, put,
    });
    tellOtherTabs('vault', accountId);
    if (lockCount !== startedAt || session) throw new LockedError();
    session = { account: accountId, key: fresh.key, meta, records };
  } finally {
    opening = undefined;
  }
  emit('unlock');
  await noteLogin(accountId).then(accountsChanged, () => undefined);
}

// --- Folder for automatic backups ---

export const backupFolder = (): BackupFolder | undefined => session?.meta.folder;
export const setBackupFolder = (folder: BackupFolder | undefined): Promise<void> => changeMeta({ folder }, { quiet: true });

export async function deleteAccount(id: string): Promise<void> {
  // The records go first: if this is cut short, the account is still listed and can be deleted again.
  await deleteVault(id);
  tellOtherTabs('vault', id);
  if (session?.account === id) dropSession(false, true);
  await removeAccount(id);
  accountsChanged();
}

export async function deleteAllData(): Promise<void> {
  for (const { id } of await listAccounts()) await deleteVault(id);
  await removeAllAccounts();
  await dropEverything();
  clearSettings();
  dropSession(false, true);
  emit('accounts');
  tellOtherTabs('vault');
  tellOtherTabs('settings');
}

/** Seals data so that the current passphrase opens it, along with what is needed to derive the key. */
export async function sealForExport(value: unknown, context: (kdf: KdfParams) => string) {
  const { key, meta } = requireSession();
  return { kdf: meta.kdf, recovery: meta.recovery, sealed: await seal(key, value, context(meta.kdf)) };
}

onTabMessage((message, account) => {
  if (message === 'accounts') emit('accounts', true);
  const mine = account === undefined || account === (session?.account ?? opening);
  if (message === 'vault' && !session) emit('accounts', true); // The login page needs to look again.
  if (!mine) return;
  if (message === 'lock' || message === 'vault') dropSession(true);
  if (message === 'logout') dropSession(true, true);
  if (message === 'data' && session) {
    enqueue(async () => {
      if (!session) return;
      await reload(session);
      emit('data', true);
    }).catch(() => undefined); // Locked meanwhile, which has its own event.
  }
});
