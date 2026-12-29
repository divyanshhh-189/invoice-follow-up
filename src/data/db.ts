import type { KdfParams, Sealed } from './crypto';
import { DataError, StorageError } from './errors';
import type { RecoveryKey } from './recovery';

/** Every database of this app starts with this. */
export const DB_PREFIX = 'invoice-follow-up';
/** The one workspace that versions before accounts kept. It stays where it was. */
export const FIRST_ACCOUNT = 'main';
const DB_VERSION = 2;

/** Each account has a database of its own, so no account's writes or deletion can touch another's. */
const vaultDb = (account: string): string => (account === FIRST_ACCOUNT ? DB_PREFIX : `${DB_PREFIX}.${account}`);

/** Not secret: what is needed to derive the key and to notice changes made by other tabs. */
export interface VaultMeta {
  id: 'vault';
  format: 1;
  /** New whenever the key changes. */
  keyId: string;
  /** Goes up with every write. */
  revision: number;
  kdf: KdfParams;
  /** A known value sealed with the key, to tell a wrong passphrase from damaged records. */
  verifier: Sealed;
  /** The key for attached files, sealed with the passphrase's key. Missing until the first file. */
  fileKey?: Sealed;
  /** When the last backup was made, and the revision it holds. Missing in workspaces from before this was noted. */
  backup?: { at: string; revision: number };
  /** The passphrase's key, sealed with a recovery code. Missing unless the user turned that on. */
  recovery?: RecoveryKey;
  /** Where automatic backups go. `tag` keeps the files of accounts and devices that share a folder apart. */
  folder?: BackupFolder;
}

export interface BackupFolder { handle: FileSystemDirectoryHandle; tag: string; }

/** What a record holds, and which type it is, is all inside `data`. */
export interface EncryptedRecord extends Sealed { id: string; }

export interface Change {
  /** Runs inside the transaction with the current meta. Throwing cancels the whole change. */
  check(meta: VaultMeta | undefined): void;
  /** `records` leaves the attached files. */
  clear?: 'records' | 'all';
  meta?: VaultMeta;
  put?: EncryptedRecord[];
  remove?: string[];
  putFiles?: EncryptedRecord[];
  removeFiles?: string[];
}

function toDataError(error: unknown): Error {
  if (error instanceof DataError) return error;
  const full = (error as { name?: string } | null)?.name === 'QuotaExceededError';
  return new StorageError(full ? 'storage-full' : 'storage-unavailable');
}

function openDb(name: string, version: number, stores: readonly string[]): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, version);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const store of stores) if (!db.objectStoreNames.contains(store)) db.createObjectStore(store, { keyPath: 'id' });
    };
    // Another tab can delay this only for the length of one transaction, because none keeps a connection open.
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Reads the record `key` of the first store, then runs `work` with it, all in one transaction. Resolves once that
 * is saved. If `work` throws, or any request fails, the transaction is cancelled and nothing is changed.
 */
export async function transact<S extends string, T>(
  database: { name: string; version: number; stores: readonly [S, ...S[]] },
  mode: IDBTransactionMode,
  key: string,
  work: (stores: Record<S, IDBObjectStore>, current: unknown) => T,
): Promise<T> {
  let db: IDBDatabase | undefined;
  try {
    db = await openDb(database.name, database.version, database.stores);
    const tx = db.transaction([...database.stores], mode, { durability: 'strict' });
    return await new Promise<T>((resolve, reject) => {
      const stores = Object.fromEntries(database.stores.map((name) => [name, tx.objectStore(name)])) as Record<S, IDBObjectStore>;
      let result: T;
      let failure: unknown;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure ?? tx.error);
      const current = stores[database.stores[0]].get(key);
      current.onsuccess = () => {
        try {
          result = work(stores, current.result);
        } catch (error) {
          failure = error;
          tx.abort();
        }
      };
    });
  } catch (error) {
    throw toDataError(error);
  } finally {
    db?.close();
  }
}

type VaultStore = 'meta' | 'records' | 'files';

function inVault<T>(
  account: string, mode: IDBTransactionMode,
  work: (stores: Record<VaultStore, IDBObjectStore>, current: VaultMeta | undefined) => T,
): Promise<T> {
  const database = { name: vaultDb(account), version: DB_VERSION, stores: ['meta', 'records', 'files'] as const };
  return transact<VaultStore, T>(database, mode, 'vault', (stores, current) => work(stores, current as VaultMeta | undefined));
}

export function readMeta(account: string): Promise<VaultMeta | undefined> {
  return inVault(account, 'readonly', (_stores, current) => current);
}

/** Meta and records from the same moment. Attached files are read one at a time instead. */
export async function readAll(account: string): Promise<{ meta: VaultMeta | undefined; records: EncryptedRecord[] }> {
  const { meta, all } = await inVault(account, 'readonly', ({ records }, current) => ({ meta: current, all: records.getAll() }));
  return { meta, records: all.result as EncryptedRecord[] };
}

/** For the privacy check, which looks at how files are stored without opening them. */
export async function readAllFiles(account: string): Promise<EncryptedRecord[]> {
  const request = await inVault(account, 'readonly', ({ files }) => files.getAll());
  return request.result as EncryptedRecord[];
}

export async function readStoredFile(account: string, id: string): Promise<EncryptedRecord | undefined> {
  const request = await inVault(account, 'readonly', ({ files }) => files.get(id));
  return request.result as EncryptedRecord | undefined;
}

export function commit(
  account: string, { check, clear, meta, put = [], remove = [], putFiles = [], removeFiles = [] }: Change,
): Promise<void> {
  return inVault(account, 'readwrite', (stores, current) => {
    check(current);
    if (clear) {
      stores.meta.clear();
      stores.records.clear();
      if (clear === 'all') stores.files.clear();
    }
    if (meta) stores.meta.put(meta);
    for (const id of remove) stores.records.delete(id);
    for (const record of put) stores.records.put(record);
    for (const id of removeFiles) stores.files.delete(id);
    for (const file of putFiles) stores.files.put(file);
  });
}

/** Resolves even when the browser refuses: whatever was in the database has been cleared before this. */
function dropDb(name: string): Promise<void> {
  return new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = request.onerror = request.onblocked = () => resolve();
  });
}

export async function deleteVault(account: string): Promise<void> {
  await commit(account, { check: () => undefined, clear: 'all' });
  await dropDb(vaultDb(account));
}

/** Also removes what an interrupted account creation may have left. */
export async function dropEverything(): Promise<void> {
  const all = await indexedDB.databases?.().catch(() => []) ?? [];
  await Promise.all(all.map(({ name }) => (name?.startsWith(DB_PREFIX) ? dropDb(name) : undefined)));
}
