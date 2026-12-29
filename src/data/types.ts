export type InvoiceStatus = 'draft' | 'upcoming' | 'due' | 'overdue' | 'paid';

/** Money received, and tax the customer held back (TDS). Both count towards the invoice. */
export interface Payment {
  id: string;
  /** YYYY-MM-DD, local calendar date. */
  on: string;
  /** Integers in the invoice's smallest unit. Either may be zero, but not both. */
  receivedMinor: number;
  tdsMinor: number;
  note: string;
}
export type PaymentInput = Omit<Payment, 'id'>;

/** One item on a GST invoice. */
export interface InvoiceLine {
  description: string;
  /** HSN code for goods, SAC for services. May be empty. */
  hsn: string;
  quantity: number;
  unit: string;
  /** Before tax, for one unit. */
  rateMinor: number;
  gstPercent: number;
}

export interface TaxParty { name: string; address: string; gstin: string; /** GST state code; may be empty. */ stateCode: string; }

/** Both parties as they were when the invoice was written, so later changes to them leave it alone. */
export interface TaxDetails {
  seller: TaxParty;
  buyer: TaxParty;
  /** GST state code. The same as the seller's means CGST and SGST; any other means IGST. */
  placeOfSupply: string;
  reverseCharge: boolean;
  /** Round the total to a whole rupee. */
  roundOff: boolean;
}

export interface TaxSummary {
  title: 'Tax invoice' | 'Bill of supply' | 'Invoice';
  stateTaxName: 'SGST' | 'UTGST';
  /** True when the supply stays within the seller's state. */
  within: boolean;
  taxableMinor: number;
  cgstMinor: number;
  sgstMinor: number;
  igstMinor: number;
  roundOffMinor: number;
  totalMinor: number;
  rates: { gstPercent: number; taxableMinor: number; taxMinor: number }[];
}

export interface Invoice {
  id: string;
  customerName: string;
  customerEmail?: string;
  /** As typed. `whatsappNumber` reads it. */
  customerPhone?: string;
  number: string;
  /** Integer, in the currency's smallest unit. */
  amountMinor: number;
  /** ISO 4217 code. */
  currency: string;
  /** YYYY-MM-DD, local calendar date. */
  issueDate: string;
  /** YYYY-MM-DD, local calendar date. */
  dueDate: string;
  notes: string;
  paymentInstructions: string;
  /** Set by hand; otherwise the status is derived from the dates. */
  statusOverride?: InvoiceStatus;
  /** Local date the override was set. Maintained by the data layer. */
  statusSetOn?: string;
  /** Maintained by the data layer: present only while the status is paid. */
  paidOn?: string;
  /** Never empty. Change it only with `addPayment` and `removePayment`: `saveInvoice` keeps what is stored. */
  payments?: Payment[];
  /** Both or neither. The amount is then what they add up to. */
  lines?: InvoiceLine[];
  tax?: TaxDetails;
  /** The user's own date; otherwise the logic suggests one. */
  nextFollowUp?: string;
  archived: boolean;
  isSample: boolean;
  /** ISO timestamps. */
  createdAt: string;
  updatedAt: string;
}

/** What `saveInvoice` accepts. Leave `id` out to create. A full `Invoice` also fits. */
export type InvoiceInput = Pick<
  Invoice,
  | 'customerName' | 'customerEmail' | 'customerPhone' | 'number' | 'amountMinor' | 'currency'
  | 'issueDate' | 'dueDate' | 'notes' | 'paymentInstructions'
  | 'statusOverride' | 'paidOn' | 'nextFollowUp'
> & Partial<Omit<Invoice, 'customerName'>>;

export type InvoiceField =
  | 'customerName' | 'customerEmail' | 'customerPhone' | 'number' | 'amountMinor' | 'currency'
  | 'issueDate' | 'dueDate' | 'nextFollowUp' | 'paidOn' | 'notes' | 'paymentInstructions' | 'lines';
/** Field name to a message fit for showing beside that field. Empty when valid. */
export type InvoiceErrors = Partial<Record<InvoiceField, string>>;

export type ActivityKind =
  | 'created' | 'edited' | 'status' | 'call' | 'reply' | 'promise' | 'note'
  | 'reminder-prepared' | 'contact-recorded' | 'payment' | 'archived';

/** The kinds a screen may add. The data layer logs created, edited, status, payment and archived itself. */
export type UserActivityKind = Exclude<ActivityKind, 'created' | 'edited' | 'status' | 'payment' | 'archived'>;

export interface Activity {
  id: string;
  invoiceId: string;
  /** ISO timestamp. */
  at: string;
  kind: ActivityKind;
  text: string;
  /** The local date a promise names. */
  promisedFor?: string;
}

export interface ActivityInput {
  invoiceId: string;
  kind: UserActivityKind;
  text: string;
  /** ISO timestamp; defaults to now. */
  at?: string;
  /** For a promise: the local date it names. */
  promisedFor?: string;
}

interface ItemBase { id: string; updatedAt: string; }

/** Details kept for a customer. Invoices refer to it by name, ignoring case and spacing. */
export interface Customer extends ItemBase {
  kind: 'customer';
  name: string;
  email: string;
  phone: string;
  address: string;
  gstin: string;
  stateCode: string;
  notes: string;
  /** Days from issue to due date on new invoices. */
  termDays?: number;
}
/** The user's own wording. The placeholders are those in the reminder templates. */
export interface MessageTemplate extends ItemBase {
  kind: 'template';
  name: string;
  stage: ReminderStage;
  subject: string;
  body: string;
}
export interface LateFeeTerms { percentPerYear: number; /** Days after the due date without a fee. */ graceDays: number; }
/** One per workspace. */
export interface Business extends ItemBase {
  kind: 'business';
  name: string;
  address: string;
  gstin: string;
  stateCode: string;
  upiId: string;
  paymentInstructions: string;
  lateFee?: LateFeeTerms;
}
export type RepeatEvery = 'week' | 'month' | 'quarter' | 'year';
export interface RepeatingInvoice extends ItemBase {
  kind: 'repeat';
  every: RepeatEvery;
  /** The issue date of the next draft. */
  nextOn: string;
  /** Day of the month it began on, so that the 31st returns after a shorter month. */
  day: number;
  active: boolean;
  termDays: number;
  numberPrefix: string;
  invoice: Pick<
    Invoice,
    'customerName' | 'customerEmail' | 'customerPhone' | 'amountMinor' | 'currency' | 'notes' | 'paymentInstructions' | 'lines' | 'tax'
  >;
}
/** Unsaved text from a form. Never part of a backup. */
export interface FormDraft extends ItemBase { kind: 'draft'; form: string; values: unknown; }
/** What is known about a stored file. Its contents are kept apart, under the same id. */
export interface Attachment extends ItemBase { kind: 'attachment'; invoiceId: string; name: string; type: string; size: number; }

export type StoredItem = Customer | MessageTemplate | Business | RepeatingInvoice | FormDraft | Attachment;
export type ItemKind = StoredItem['kind'];
export type ItemOf<K extends ItemKind> = Extract<StoredItem, { kind: K }>;
type WithoutStamps<T> = T extends StoredItem ? Omit<T, 'id' | 'updatedAt'> & Partial<ItemBase> : never;
/** What `saveItem` accepts. Leave `id` out to create. */
export type ItemInput = WithoutStamps<Exclude<StoredItem, FormDraft | Attachment>>;

/** `buckets`: not yet late, then 1–30, 31–60, 61–90 and over 90 days late. */
export interface AgeingRow { customer: string; currency: string; buckets: number[]; totalMinor: number; }
export interface CustomerSummary {
  key: string;
  name: string;
  details?: Customer;
  invoiceCount: number;
  owed: MoneyTotal[];
  overdue: MoneyTotal[];
  /** Middle value over paid invoices; negative when early. Missing below two of them. */
  usualDaysLate?: number;
  paysLate: boolean;
  /** Promised dates that passed without any money coming in. */
  brokenPromises: number;
}
export interface ForecastGroup { totals: MoneyTotal[]; ids: string[]; }
export interface Forecast {
  weeks: (ForecastGroup & { from: string; to: string })[];
  /** Late already, with no date to expect it on. */
  undated: ForecastGroup;
  later: ForecastGroup;
}
export interface StatementEntry { on: string; text: string; chargeMinor: number; creditMinor: number; balanceMinor: number; }
export interface Statement { currency: string; openingMinor: number; entries: StatementEntry[]; closingMinor: number; }

export interface Settings {
  theme: 'paper' | 'night';
  /** Minutes without activity before the app locks. */
  lockMinutes: number;
  /** Suggest a backup after this many days; 0 for never. */
  backupDays: number;
  /** Local date until which the suggestion stays hidden. */
  backupSnoozedUntil?: string;
  /** Language of the built-in reminders. */
  wording: 'en' | 'hi';
  /** Single-key shortcuts. */
  shortcuts: boolean;
  /** Desktop alerts while the app is open. */
  alerts: boolean;
}

/** Shown on the login page, so it is not encrypted. */
export interface Account {
  id: string;
  name: string;
  /** ISO timestamps. Missing for a workspace from before accounts existed. */
  createdAt?: string;
  lastLoginAt?: string;
}


export type ReminderStage = 'before-due' | 'after-due' | 'later';

export interface NextAction {
  kind: 'none' | 'finish-draft' | 'wait' | 'remind' | 'check-promise';
  /** Short text for the list, such as "Prepare a follow-up". */
  label: string;
  /** True when it should be done today. */
  now: boolean;
  /** The follow-up date behind the action. */
  on?: string;
  /** Which reminder template fits. Present for open invoices. */
  stage?: ReminderStage;
}

export interface MoneyTotal { currency: string; amountMinor: number; }
/** Totals are per currency, largest first. Never add them together. */
export interface OverviewGroup { count: number; totals: MoneyTotal[]; ids: string[]; }
export interface Overview {
  overdue: OverviewGroup;
  dueSoon: OverviewGroup;
  recentlyPaid: OverviewGroup;
}

export interface BackupSummary { createdAt: string; invoiceCount: number; activityCount: number; }

/** A backup counts only if the current passphrase opens it. */
/** A passphrase, or a recovery code that was on when the backup was made. */
export type BackupSecret = string | { recoveryCode: string };

export interface BackupStatus {
  /** ISO timestamp. */
  lastAt?: string;
  /** Whether any record has changed since then. */
  changed: boolean;
}

/** What an import brings in: a new invoice and, if some of it is already paid, one payment. */
export interface ImportItem { invoice: InvoiceInput; payment?: PaymentInput; }

export interface PrivacyCheckItem {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}
export interface PrivacyCheckResult {
  /** True when no item failed. */
  ok: boolean;
  checkedAt: string;
  /** Hosts other than this app's own that the page may reach or has loaded from. Expected empty. */
  remoteEndpoints: string[];
  checks: PrivacyCheckItem[];
}

export interface DataEvent {
  /** `lock` also covers the account being deleted. `accounts`: one was added, renamed, used or deleted. */
  type: 'data' | 'lock' | 'unlock' | 'accounts' | 'settings';
  /** True when another tab caused it. */
  external: boolean;
  /** With `lock`: the user logged out, or the account is gone. */
  loggedOut?: true;
}

/** Everything `src/data/index.ts` offers. Rejections are `DataError`s whose messages are safe to show. */
export interface DataApi {
  // --- Accounts and session. Each account is a vault of its own, under its own passphrase. ---
  /** By name. */
  listAccounts(): Promise<Account[]>;
  /** The account to offer first at login. */
  lastUsed(accounts: Account[]): Account | undefined;
  /** The account that is open in this tab. */
  currentAccountId(): string | undefined;
  /** Renames the open account. Throws NameTakenError or InvalidAccountNameError. */
  renameAccount(name: string): Promise<void>;
  /** Works while locked, for a forgotten passphrase. */
  deleteAccount(id: string): Promise<void>;
  /** True when this device has any account. */
  vaultExists(): Promise<boolean>;
  /**
   * Creates an account and leaves it open. Without a name it gets a default one. Throws NameTakenError,
   * InvalidAccountNameError, or WeakPassphraseError below MIN_PASSPHRASE_LENGTH.
   */
  createVault(passphrase: string, options?: { withSamples?: boolean; name?: string }): Promise<void>;
  /** Logs in, to the last used account unless told which. Throws WrongPassphraseError. */
  unlock(passphrase: string, accountId?: string): Promise<void>;
  /**
   * Drops the key and all decrypted data from memory. Locks every tab with this account open, unless `thisTabOnly`:
   * use that for the inactivity timer, so an idle tab does not lock the one in use.
   */
  lock(options?: { thisTabOnly?: boolean }): void;
  /** Like `lock`, in every tab with this account open, and returns them to the login page. */
  logOut(): void;
  isUnlocked(): boolean;
  /** Ends the recovery code, if there is one. */
  changePassphrase(current: string, next: string): Promise<void>;
  /**
   * Makes a code that can open the account and its later backups without the passphrase. Show it once: it isn't stored,
   * and it works only after `turnOn`. Throws WrongPassphraseError.
   */
  prepareRecovery(passphrase: string): Promise<{ code: string; turnOn: () => Promise<void> }>;
  removeRecovery(): Promise<void>;
  /** Whether the open account has a code. */
  hasRecovery(): boolean;
  /** The same for any account, while locked. */
  accountHasRecovery(id: string): Promise<boolean>;
  /** Logs in with the code and sets a new passphrase. Uses the code up. Throws WrongRecoveryCodeError. */
  recoverAccount(accountId: string, code: string, next: string): Promise<void>;
  /** Deletes every account. Works while locked. Also clears settings. */
  deleteAllData(): Promise<void>;
  subscribe(listener: (event: DataEvent) => void): () => void;

  // --- Records. All reject with LockedError while locked. ---
  /** Includes archived invoices. */
  listInvoices(): Promise<Invoice[]>;
  getInvoice(id: string): Promise<Invoice | undefined>;
  /** Creates or updates, and logs it. Throws InvalidInvoiceError, whose `fields` holds the messages. */
  saveInvoice(invoice: InvoiceInput): Promise<Invoice>;
  /** Adds all of them or none. Throws like `saveInvoice` and `addPayment`. Resolves to how many were added. */
  importInvoices(items: ImportItem[]): Promise<number>;
  /** Throws InvalidPaymentError above the balance. An invoice whose payments cover it becomes paid. */
  addPayment(invoiceId: string, payment: PaymentInput): Promise<Invoice>;
  /** Reopens an invoice that only its payments made paid. */
  removePayment(invoiceId: string, paymentId: string): Promise<Invoice>;
  /** Also deletes the invoice's activity. */
  deleteInvoice(id: string): Promise<void>;
  deleteSamples(): Promise<void>;
  /** Oldest first. */
  listActivity(invoiceId?: string): Promise<Activity[]>;
  /** A recorded contact clears a `nextFollowUp` that it has already met. */
  addActivity(input: ActivityInput): Promise<Activity>;
  /** `auto` returns to the status the dates give. Use it to issue a draft. Paid sets `paidOn` to today.
   *  Invoices covered by their payments stay paid; `keptPaid` counts those. */
  setStatus(ids: string[], status: InvoiceStatus | 'auto'): Promise<{ keptPaid: number }>;
  setArchived(ids: string[], archived: boolean): Promise<void>;
  /** Another invoice with the same customer and number, ignoring case and spacing. */
  findDuplicate(invoice: Pick<Invoice, 'customerName' | 'number'> & { id?: string }): Promise<Invoice | undefined>;
  /** Two invoices with the same key are duplicates in the sense of `findDuplicate`. */
  duplicateKey(invoice: Pick<Invoice, 'customerName' | 'number'>): string;

  // --- Other stored items ---
  /** Oldest change first. */
  listItems<K extends ItemKind>(kind: K): Promise<ItemOf<K>[]>;
  /** Creates or updates. The business replaces the one before. Throws InvalidItemError or CustomerExistsError. */
  saveItem<T extends ItemInput>(input: T): Promise<ItemOf<T['kind']>>;
  /** Saves a customer and, if the name changed from `oldName`, renames it on every invoice. */
  saveCustomer(customer: Omit<Customer, 'id' | 'updatedAt'> & Partial<Customer>, oldName: string): Promise<Customer>;
  deleteItem(id: string): Promise<void>;
  /** Adds a draft for each date that has come. Resolves to how many. */
  createRepeats(today: string): Promise<number>;
  nextRepeat(from: string, every: RepeatEvery, day: number): string;
  /** Keeps one draft per form. Does not count as a change that needs a backup. */
  saveDraft(form: string, values: unknown): Promise<void>;
  dropDraft(form: string): Promise<void>;
  /** PDF, PNG, JPEG or WebP up to MAX_FILE_BYTES. Throws InvalidFileError. */
  addAttachment(invoiceId: string, file: { name: string; type: string; bytes: ArrayBuffer }): Promise<Attachment>;
  readAttachment(id: string): Promise<ArrayBuffer>;
  /** Names the last change if it can still be taken back. */
  undoToken(): string | undefined;
  /** False when another change came after it. */
  undo(token: string): Promise<boolean>;

  // --- Settings. Synchronous and unencrypted, so the lock screen can use the theme at first paint. ---
  getSettings(): Settings;
  saveSettings(patch: Partial<Settings>): Settings;

  // --- Files ---
  /** Opens with the passphrase in use at the time of export. Also notes that a backup was made. */
  exportBackup(): Promise<Blob>;
  /** Reads a backup without changing anything, so the user can confirm first. */
  inspectBackup(file: Blob, secret: BackupSecret): Promise<BackupSummary>;
  /**
   * Replaces all records of the open account, whose passphrase stays. `secret` is the backup's.
   * With `asAccount`, or when there is no account yet, it makes a new account that opens with the backup's passphrase,
   * or with `newPassphrase` when a recovery code was used.
   */
  restoreBackup(file: Blob, secret: BackupSecret, options?: { asAccount?: string; newPassphrase?: string }): Promise<void>;
  /** Automatic backups. True in Chrome and Edge on computers. */
  folderBackupSupported(): boolean;
  /** Undefined when automatic backups are off, or while locked. */
  backupFolderName(): string | undefined;
  /** Call from a click. False when the user picked nothing. */
  chooseBackupFolder(): Promise<boolean>;
  /** Files already in the folder stay. */
  forgetBackupFolder(): Promise<void>;
  /** Browsers may want permission again after a restart. With `ask`, call it from a click. */
  mayWriteToFolder(options?: { ask?: boolean }): Promise<boolean>;
  /** Does nothing when the last backup is up to date, unless `always`: a folder just chosen has no backup yet. */
  writeFolderBackup(options?: { always?: boolean; now?: Date }): Promise<void>;
  /** Unencrypted. The screen must confirm with the user first. */
  exportCsv(ids?: string[]): Promise<Blob>;

  /** Synchronous. Nothing is known while locked. */
  backupStatus(): BackupStatus;
  backupDue(status: BackupStatus, invoices: Invoice[], settings: Settings, today: string): boolean;

  // --- Logic (pure). `today` is YYYY-MM-DD; `activity` may be one invoice's or everyone's. ---
  statusOf(invoice: Invoice, today: string): InvoiceStatus;
  nextAction(invoice: Invoice, activity: Activity[], today: string): NextAction;
  /** Undefined for draft, paid and archived invoices. */
  suggestedFollowUp(invoice: Invoice, activity: Activity[], today: string): string | undefined;
  /** Timestamp of the last contact the user recorded, for sorting by last follow-up. */
  lastContact(invoiceId: string, activity: Activity[]): string | undefined;
  overview(invoices: Invoice[], today: string): Overview;
  /** Recorded payments, whatever the status. */
  paidSoFar(invoice: Invoice): { receivedMinor: number; tdsMinor: number };
  /** What is still owed. Zero once paid. */
  balanceOf(invoice: Invoice): number;
  /** True when recorded payments cover the whole amount. */
  isCovered(invoice: Invoice): boolean;
  /** What is owed while open, the full amount once paid. */
  listedAmount(invoice: Invoice): MoneyTotal;
  /** Digits with the country code, as WhatsApp wants them; ten-digit numbers are read as Indian. */
  whatsappNumber(typed: string): string | undefined;
  /** The filters behind the overview, so a list can show the same invoices. */
  isDueSoon(invoice: Invoice, today: string): boolean;
  isRecentlyPaid(invoice: Invoice, today: string): boolean;
  /** Field checks for the form. `saveInvoice` applies the same ones. */
  validateInvoice(invoice: InvoiceInput): InvoiceErrors;

  // --- Money and dates (pure) ---
  formatMoney(minor: number, currency: string): string;
  /** Decimal places the currency uses: 2 for USD, 0 for JPY, 3 for KWD. */
  minorDigits(currency: string): number;
  /** "1,234.50" to 123450; undefined when it is not a positive amount the currency can hold. */
  parseAmount(text: string, currency: string): number | undefined;
  /** 123450 to "1234.50", for form fields. */
  toAmountText(minor: number, currency: string): string;
  /** The local calendar date. */
  todayLocal(now?: Date): string;
  isValidDate(date: unknown): date is string;
  /** The local calendar date of an ISO timestamp. */
  localDateOf(timestamp: string): string;
  addDays(date: string, days: number): string;
  /** Whole days from `from` to `to`; negative when `to` is earlier. */
  daysBetween(from: string, to: string): number;
  /** "3 Jan 2027", in the browser's language. */
  formatDate(date: string): string;

  // --- Privacy and storage ---
  runPrivacyCheck(): Promise<PrivacyCheckResult>;
  /** False when the browser may clear the data under storage pressure. */
  isStoragePersistent(): Promise<boolean>;
  /** Asks the browser to keep the data. Some browsers prompt, so call it from a click. */
  requestPersistentStorage(): Promise<boolean>;
}
