import { UnsupportedBrowserError, WeakPassphraseError } from './errors';

export const MIN_PASSPHRASE_LENGTH = 12;

/** OWASP's recommendation for PBKDF2-HMAC-SHA256. Stored with each vault, so it can rise later. */
const ITERATIONS = 600_000;
/** Limits for a backup header: neither trivially weak nor able to hang the browser. */
export const MIN_ITERATIONS = 100_000;
export const MAX_ITERATIONS = 10_000_000;

export interface KdfParams {
  name: 'PBKDF2';
  hash: 'SHA-256';
  iterations: number;
  salt: Uint8Array<ArrayBuffer>;
}

export interface Sealed {
  iv: Uint8Array<ArrayBuffer>;
  data: ArrayBuffer;
}

function subtle(): SubtleCrypto {
  // Undefined on insecure pages, such as plain HTTP on another machine.
  if (!globalThis.crypto?.subtle) throw new UnsupportedBrowserError();
  return crypto.subtle;
}

export function checkPassphrase(passphrase: string): void {
  if ([...passphrase].length < MIN_PASSPHRASE_LENGTH) throw new WeakPassphraseError(MIN_PASSPHRASE_LENGTH);
}

export function newKdf(): KdfParams {
  subtle();
  return { name: 'PBKDF2', hash: 'SHA-256', iterations: ITERATIONS, salt: crypto.getRandomValues(new Uint8Array(16)) };
}

/** The bytes of the key `deriveKey` gives. Only for sealing them under a recovery code. */
export async function deriveKeyBytes(passphrase: string, { name, hash, iterations, salt }: KdfParams): Promise<ArrayBuffer> {
  const material = await subtle().importKey('raw', new TextEncoder().encode(passphrase.normalize('NFKC')), name, false, ['deriveBits']);
  return subtle().deriveBits({ name, hash, iterations, salt }, material, 256);
}

/** The key cannot be exported, even by code in this page. */
export async function deriveKey(passphrase: string, { name, hash, iterations, salt }: KdfParams): Promise<CryptoKey> {
  // Normalised, so the same passphrase typed on another keyboard or system still matches.
  const bytes = new TextEncoder().encode(passphrase.normalize('NFKC'));
  const material = await subtle().importKey('raw', bytes, name, false, ['deriveKey']);
  return subtle().deriveKey({ name, hash, iterations, salt }, material, { name: 'AES-GCM', length: 256 }, false, [
    'encrypt', 'decrypt',
  ]);
}

/** `context` is authenticated but not stored: opening with another context fails. */
export async function sealBytes(key: CryptoKey, bytes: BufferSource, context: string): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(context) }, key, bytes);
  return { iv, data };
}

/** Undefined when the key or context is wrong or the data was altered. */
export async function openBytes(key: CryptoKey, { iv, data }: Sealed, context: string): Promise<ArrayBuffer | undefined> {
  try {
    return await subtle().decrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(context) }, key, data);
  } catch {
    return undefined;
  }
}

export function seal(key: CryptoKey, value: unknown, context: string): Promise<Sealed> {
  return sealBytes(key, new TextEncoder().encode(JSON.stringify(value)), context);
}

export async function open(key: CryptoKey, sealed: Sealed, context: string): Promise<unknown> {
  const plain = await openBytes(key, sealed, context);
  return plain && JSON.parse(new TextDecoder().decode(plain));
}

export const randomKeyBytes = (): Uint8Array<ArrayBuffer> => crypto.getRandomValues(new Uint8Array(32));

/** The key cannot be exported again. */
export function importKey(bytes: BufferSource): Promise<CryptoKey> {
  return subtle().importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
