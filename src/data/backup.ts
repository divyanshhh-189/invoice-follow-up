import { checkPassphrase, deriveKey, MAX_ITERATIONS, MIN_ITERATIONS, open, type KdfParams } from './crypto';
import { InvalidBackupError, LockedError, StorageError, WrongPassphraseError, WrongRecoveryCodeError } from './errors';
import { isValidDate } from './dates';
import { itemProblem } from './items';
import type { Activity, ActivityKind, BackupSecret, BackupSummary, Invoice, InvoiceStatus, StoredItem } from './types';
import { hasValidPayments } from './payments';
import { openWithRecovery, type RecoveryKey } from './recovery';
import { validateInvoice } from './validate';
import { initialise, isUnlocked, mutate, noteBackup, openRecords, readFile, versionNow, sealForExport, vaultExists, type FileBytes } from './vault';

const FORMAT = 'invoice-follow-up-backup';
/** Version 2 adds customers, templates and the other items, and attached files. Version 1 still opens. */
const VERSION = 2;
const VERSIONS: readonly unknown[] = [1, VERSION];
const MAX_BYTES = 200 * 1024 * 1024;

interface Contents { invoices: Invoice[]; activity: Activity[]; items: StoredItem[]; files: FileBytes[]; }
interface Backup extends Contents { createdAt: string; }

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function fromBase64(text: unknown): Uint8Array<ArrayBuffer> {
  if (typeof text !== 'string') throw new InvalidBackupError();
  return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
}

/** The readable header is bound to the encrypted part, so changing either makes the file fail to open. */
const contextFor = (version: number, createdAt: string, kdf: KdfParams): string => (
  JSON.stringify([FORMAT, version, createdAt, kdf.iterations, toBase64(kdf.salt)])
);

const kdfToJson = ({ name, hash, iterations, salt }: KdfParams) => ({ name, hash, iterations, salt: toBase64(salt) });

function kdfFromJson(value: { name: unknown; hash: unknown; iterations: number; salt: unknown }): KdfParams {
  const { name, hash, iterations, salt } = value;
  if (name !== 'PBKDF2' || hash !== 'SHA-256' || !Number.isInteger(iterations)
    || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) throw new InvalidBackupError();
  return { name, hash, iterations, salt: fromBase64(salt) };
}

export async function exportBackup(): Promise<Blob> {
  const { file, note } = await makeBackup();
  // The file is what matters: a failure to note it must not lose it.
  await note().catch(() => undefined);
  return file;
}

/** `note` records that the backup was made. Call it once the file is safe. */
export async function makeBackup(): Promise<{ file: Blob; note: () => Promise<void> }> {
  const createdAt = new Date().toISOString();
  const { invoices, activity, items } = openRecords();
  const version = versionNow();
  const records = {
    invoices: [...invoices.values()],
    activity: [...activity.values()],
    items: [...items.values()].filter(({ kind }) => kind !== 'draft'),
  };
  const files: { id: string; data: string }[] = [];
  for (const { id } of records.items.filter(({ kind }) => kind === 'attachment')) {
    const bytes = await readFile(id);
    if (!bytes) throw new StorageError('damaged');
    files.push({ id, data: toBase64(new Uint8Array(bytes)) });
  }
  const contents = { ...records, files };
  const { kdf, recovery, sealed } = await sealForExport(contents, (params) => contextFor(VERSION, createdAt, params));
  const file = {
    format: FORMAT,
    version: VERSION,
    createdAt,
    kdf: kdfToJson(kdf),
    // Versions before recovery codes ignore this. Altering it only stops the code from working.
    ...(recovery && { recovery: {
      kdf: kdfToJson(recovery.kdf), iv: toBase64(recovery.sealed.iv), data: toBase64(new Uint8Array(recovery.sealed.data)),
    } }),
    iv: toBase64(sealed.iv),
    data: toBase64(new Uint8Array(sealed.data)),
  };
  return { file: new Blob([JSON.stringify(file)], { type: 'application/json' }), note: () => noteBackup(createdAt, version) };
}

const isObject = (value: unknown): value is Record<string, unknown> => (
  typeof value === 'object' && value !== null && !Array.isArray(value)
);
const isStamp = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value));

const STATUSES: readonly InvoiceStatus[] = ['draft', 'upcoming', 'due', 'overdue', 'paid'];
const KINDS: readonly ActivityKind[] = [
  'created', 'edited', 'status', 'call', 'reply', 'promise', 'note', 'reminder-prepared', 'contact-recorded', 'payment', 'archived',
];

function isInvoice(value: unknown): value is Invoice {
  if (!isObject(value)) return false;
  const text = ['id', 'customerName', 'number', 'currency', 'issueDate', 'dueDate', 'notes', 'paymentInstructions'];
  const optionalText = ['customerEmail', 'customerPhone', 'statusSetOn', 'paidOn', 'nextFollowUp'];
  return text.every((key) => typeof value[key] === 'string')
    && optionalText.every((key) => value[key] === undefined || typeof value[key] === 'string')
    && (value.statusOverride === undefined || STATUSES.includes(value.statusOverride as InvoiceStatus))
    && typeof value.archived === 'boolean' && typeof value.isSample === 'boolean'
    && isStamp(value.createdAt) && isStamp(value.updatedAt)
    && Object.keys(validateInvoice(value as unknown as Invoice)).length === 0
    && hasValidPayments(value as unknown as Invoice);
}

function isActivity(value: unknown): value is Activity {
  return isObject(value) && typeof value.id === 'string' && typeof value.invoiceId === 'string'
    && typeof value.text === 'string' && isStamp(value.at) && KINDS.includes(value.kind as ActivityKind)
    && (value.promisedFor === undefined || isValidDate(value.promisedFor));
}

function isItem(value: unknown): value is StoredItem {
  return isObject(value) && typeof value.id === 'string' && isStamp(value.updatedAt)
    && value.kind !== 'draft' && itemProblem(value as unknown as StoredItem) === undefined;
}

function checkContents(raw: unknown): Contents {
  const value = isObject(raw) ? { items: [], files: [], ...raw } as Record<string, unknown> : undefined;
  if (!value || !Array.isArray(value.invoices) || !Array.isArray(value.activity)
    || !Array.isArray(value.items) || !Array.isArray(value.files) || !value.items.every(isItem)
    || !value.invoices.every(isInvoice) || !value.activity.every(isActivity)) throw new InvalidBackupError();
  const { invoices, activity, items } = value as unknown as Contents;
  const invoiceIds = new Set(invoices.map((invoice) => invoice.id));
  const allIds = new Set([...invoiceIds, ...activity.map((entry) => entry.id), ...items.map((item) => item.id)]);
  if (allIds.size !== invoices.length + activity.length + items.length || !activity.every((entry) => invoiceIds.has(entry.invoiceId))) {
    throw new InvalidBackupError();
  }
  const attachments = new Map(items.filter((item) => item.kind === 'attachment').map((item) => [item.id, item]));
  const files = value.files.map((file: unknown): FileBytes => {
    const info = isObject(file) ? attachments.get(file.id as string) : undefined;
    if (!info || !invoiceIds.has(info.invoiceId)) throw new InvalidBackupError();
    const bytes = fromBase64((file as { data: unknown }).data).buffer;
    if (bytes.byteLength !== info.size) throw new InvalidBackupError();
    return { id: info.id, bytes };
  });
  if (new Set(files.map(({ id }) => id)).size !== attachments.size || files.length !== attachments.size) throw new InvalidBackupError();
  return { invoices, activity, items, files };
}

async function readBackup(file: Blob, secret: BackupSecret): Promise<Backup> {
  if (file.size > MAX_BYTES) throw new InvalidBackupError();
  let version: number;
  let createdAt: string;
  let kdf: KdfParams;
  let sealed: { iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer };
  let recovery: RecoveryKey | undefined;
  try {
    const header = JSON.parse(await file.text());
    if (header.format !== FORMAT || !VERSIONS.includes(header.version) || !isStamp(header.createdAt)) {
      throw new InvalidBackupError();
    }
    version = header.version;
    createdAt = header.createdAt;
    kdf = kdfFromJson(header.kdf);
    sealed = { iv: fromBase64(header.iv), data: fromBase64(header.data).buffer };
    if (typeof secret !== 'string' && header.recovery) {
      const { iv, data } = header.recovery;
      recovery = { kdf: kdfFromJson(header.recovery.kdf), sealed: { iv: fromBase64(iv), data: fromBase64(data).buffer } };
    }
  } catch {
    throw new InvalidBackupError();
  }
  const wrong = typeof secret === 'string' ? new WrongPassphraseError() : new WrongRecoveryCodeError();
  const key = typeof secret === 'string' ? await deriveKey(secret, kdf) : recovery && await openWithRecovery(recovery, secret.recoveryCode, kdf);
  const contents = key && await open(key, sealed, contextFor(version, createdAt, kdf));
  if (contents === undefined) throw wrong;
  return { createdAt, ...checkContents(contents) };
}

export async function inspectBackup(file: Blob, secret: BackupSecret): Promise<BackupSummary> {
  const { createdAt, invoices, activity } = await readBackup(file, secret);
  return { createdAt, invoiceCount: invoices.length, activityCount: activity.length };
}

export async function restoreBackup(
  file: Blob, secret: BackupSecret, { asAccount, newPassphrase }: { asAccount?: string; newPassphrase?: string } = {},
): Promise<void> {
  const replacing = asAccount === undefined && await vaultExists();
  if (replacing && !isUnlocked()) throw new LockedError();
  // A new account opened with a code needs a passphrase of its own.
  const passphrase = typeof secret === 'string' ? secret : newPassphrase ?? '';
  if (!replacing && typeof secret !== 'string') checkPassphrase(passphrase);
  const { createdAt, invoices, activity, items, files } = await readBackup(file, secret);
  if (!replacing) return initialise(passphrase, { invoices, activity, items, files }, {
    name: asAccount,
    // A backup opened with a code can't be opened with the new passphrase, so it doesn't count as one.
    backedUpAt: typeof secret === 'string' ? createdAt : undefined,
  });
  await mutate((records) => {
    const kept = new Set([...invoices, ...activity, ...items].map(({ id }) => id));
    const remove = [...records.invoices.keys(), ...records.activity.keys(), ...records.items.keys()].filter((id) => !kept.has(id));
    const removeFiles = [...records.items.values()].filter((item) => item.kind === 'attachment' && !kept.has(item.id)).map(({ id }) => id);
    return { invoices, activity, items, files, remove, removeFiles, result: undefined };
  });
}
