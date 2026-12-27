import type { Activity, Invoice, InvoiceInput } from './types';

/** An issued invoice due on 2026-06-15. */
export function makeInvoice(patch: Partial<Invoice> = {}): Invoice {
  return {
    id: 'inv-1', customerName: 'Marrow & Pine', number: 'MP-001', amountMinor: 125000, currency: 'USD',
    issueDate: '2026-06-01', dueDate: '2026-06-15', notes: '', paymentInstructions: '',
    archived: false, isSample: false, createdAt: '2026-06-01T09:00:00.000Z', updatedAt: '2026-06-01T09:00:00.000Z',
    ...patch,
  };
}

export function makeInput(patch: Partial<InvoiceInput> = {}): InvoiceInput {
  return {
    customerName: 'Marrow & Pine', number: 'MP-001', amountMinor: 125000, currency: 'USD',
    issueDate: '2026-06-01', dueDate: '2026-06-15', notes: '', paymentInstructions: '', ...patch,
  };
}

/** Noon local time, so the local date is the one given whatever the time zone. */
export function makeActivity(date: string, kind: Activity['kind'], invoiceId = 'inv-1'): Activity {
  return { id: `${date}-${kind}`, invoiceId, at: new Date(`${date}T12:00:00`).toISOString(), kind, text: '' };
}

/** The slice of localStorage the settings use, for tests that run in Node. */
export function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() { return items.size; },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => void items.delete(key),
    setItem: (key, value) => void items.set(key, value),
  };
}

/** Everything in IndexedDB, as raw records. */
export async function dumpDatabases(): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  for (const { name } of await indexedDB.databases()) {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open(name!);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    for (const store of db.objectStoreNames) {
      rows.push(...await new Promise<Record<string, unknown>[]>((resolve, reject) => {
        const all = db.transaction(store).objectStore(store).getAll();
        all.onsuccess = () => resolve(all.result);
        all.onerror = () => reject(all.error);
      }));
    }
    db.close();
  }
  return rows;
}

/** Every byte of the raw records as Latin-1 text, so a search finds text stored in any form. */
export function rawText(rows: unknown[]): string {
  const parts: string[] = [];
  const visit = (value: unknown): void => {
    if (value instanceof ArrayBuffer) parts.push(Buffer.from(value).toString('latin1'));
    else if (ArrayBuffer.isView(value)) parts.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('latin1'));
    else if (value && typeof value === 'object') Object.entries(value).forEach(([key, item]) => { parts.push(key); visit(item); });
    else parts.push(String(value));
  };
  rows.forEach(visit);
  return parts.join('\n');
}
