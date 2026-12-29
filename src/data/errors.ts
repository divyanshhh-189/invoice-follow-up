import type { InvoiceErrors } from './types';

export type DataErrorCode =
  | 'locked' | 'wrong-passphrase' | 'wrong-recovery-code' | 'weak-passphrase' | 'vault-exists' | 'vault-changed' | 'invalid-invoice'
  | 'invalid-account-name' | 'name-taken' | 'invalid-payment' | 'invalid-item' | 'customer-exists' | 'invalid-file' | 'not-found'
  | 'invalid-backup' | 'unsupported' | 'storage-full' | 'storage-unavailable' | 'damaged';

/**
 * Messages are fit to show and never carry invoice data. The browser error behind one is not attached,
 * so nothing sensitive can reach a log through it.
 */
export class DataError extends Error {
  readonly code: DataErrorCode;
  constructor(code: DataErrorCode, message: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

export class LockedError extends DataError {
  constructor() { super('locked', 'The app is locked. Unlock it to continue.'); }
}
export class WrongPassphraseError extends DataError {
  constructor() { super('wrong-passphrase', 'That passphrase doesn’t match.'); }
}
export class WrongRecoveryCodeError extends DataError {
  constructor() { super('wrong-recovery-code', 'That recovery code doesn’t match.'); }
}
export class WeakPassphraseError extends DataError {
  constructor(minLength: number) { super('weak-passphrase', `Use at least ${minLength} characters.`); }
}
export class VaultExistsError extends DataError {
  constructor() { super('vault-exists', 'Log out before creating another account.'); }
}
export class NameTakenError extends DataError {
  constructor() { super('name-taken', 'An account with this name is already on this device. Choose another name.'); }
}
export class InvalidAccountNameError extends DataError {
  constructor(max: number) { super('invalid-account-name', `Enter an account name of up to ${max} characters.`); }
}
export class VaultChangedError extends DataError {
  constructor() { super('vault-changed', 'This account was changed or deleted in another tab. Log in again.'); }
}
export class InvalidInvoiceError extends DataError {
  readonly fields: InvoiceErrors;
  constructor(fields: InvoiceErrors) {
    super('invalid-invoice', 'Some invoice details need attention.');
    this.fields = fields;
  }
}
export class InvalidPaymentError extends DataError {
  constructor() { super('invalid-payment', 'That payment doesn’t fit the invoice. Check the amounts and the date.'); }
}
export class InvalidItemError extends DataError {
  constructor(message = 'Some details need attention.') { super('invalid-item', message); }
}
export class CustomerExistsError extends DataError {
  constructor() { super('customer-exists', 'Another customer already has that name.'); }
}
export class InvalidFileError extends DataError {
  constructor(message: string) { super('invalid-file', message); }
}
export class NotFoundError extends DataError {
  constructor(message = 'That invoice no longer exists.') { super('not-found', message); }
}
export class InvalidBackupError extends DataError {
  constructor() { super('invalid-backup', 'This file isn’t a backup this app can read.'); }
}
export class UnsupportedBrowserError extends DataError {
  constructor() {
    super('unsupported', 'This browser can’t encrypt data on this page. Open the app over HTTPS or localhost.');
  }
}

const STORAGE_MESSAGES = {
  'storage-full': 'The browser is out of storage space. Nothing was changed.',
  'storage-unavailable': 'The browser’s local storage isn’t available. Private windows can block it.',
  damaged: 'Some stored records can’t be read, so the workspace was not opened. Restore a backup after deleting the local data.',
} as const;

export class StorageError extends DataError {
  constructor(code: keyof typeof STORAGE_MESSAGES) { super(code, STORAGE_MESSAGES[code]); }
}
