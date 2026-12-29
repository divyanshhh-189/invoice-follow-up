import { deriveKey, importKey, newKdf, openBytes, sealBytes, type KdfParams, type Sealed } from './crypto';

/**
 * A recovery code opens an account whose passphrase is lost. The account's key is stored a second time, sealed with
 * a key made from the code. The code itself is shown once and never stored. Backups carry the same sealed copy.
 */
export interface RecoveryKey { kdf: KdfParams; sealed: Sealed; }

/** No I, L, O or U, which are easily misread. */
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const LENGTH = 24; // 120 random bits: far beyond guessing.

export function newRecoveryCode(): string {
  const letters = Array.from(crypto.getRandomValues(new Uint8Array(LENGTH)), (byte) => LETTERS[byte % 32]).join('');
  return letters.match(/.{4}/g)!.join('-');
}

/** Reads a typed code, whatever its case and spacing. Undefined when it can't be one. */
export function readRecoveryCode(typed: string): string | undefined {
  const letters = typed.toUpperCase().replace(/[\s\-–—]/g, '').replaceAll('O', '0').replace(/[IL]/g, '1');
  return letters.length === LENGTH && [...letters].every((letter) => LETTERS.includes(letter)) ? letters : undefined;
}

/** Ties the sealed copy to the one key it belongs to. */
const contextFor = ({ salt }: KdfParams): string => `recovery/${Array.from(salt).join()}`;

export async function sealForRecovery(keyBytes: ArrayBuffer, code: string, keyKdf: KdfParams): Promise<RecoveryKey> {
  const kdf = newKdf();
  return { kdf, sealed: await sealBytes(await deriveKey(readRecoveryCode(code)!, kdf), keyBytes, contextFor(keyKdf)) };
}

/** Undefined when the code is wrong. */
export async function openWithRecovery({ kdf, sealed }: RecoveryKey, typed: string, keyKdf: KdfParams): Promise<CryptoKey | undefined> {
  const code = readRecoveryCode(typed);
  const bytes = code && await openBytes(await deriveKey(code, kdf), sealed, contextFor(keyKdf));
  return bytes ? importKey(bytes) : undefined;
}
