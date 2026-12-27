import { subscribe } from './events';
import type { Activity, Invoice, StoredItem } from './types';
import { isUnlocked, mutate, versionNow, type Plan, type Records } from './vault';

/** What puts the records back as they were before the last change. Held in memory only, and dropped on lock. */
interface Inverse {
  token: string;
  keyId: string;
  /** The revision the change produced. A later one means something else has changed since. */
  revision: number;
  invoices: Invoice[];
  activity: Activity[];
  items: StoredItem[];
  remove: string[];
}

let last: Inverse | undefined;

subscribe(({ type }) => {
  if (type === 'lock') last = undefined;
});

function inverseOf(records: Records, plan: Plan<unknown>): Inverse | undefined {
  // Deleted files are gone, and bringing back only their names would mislead.
  if (plan.files?.length || plan.removeFiles?.length) return undefined;
  const { invoices = [], activity = [], items = [], remove = [] } = plan;
  const ids = new Set([...[...invoices, ...activity, ...items].map(({ id }) => id), ...remove]);
  const before = { invoices: [] as Invoice[], activity: [] as Activity[], items: [] as StoredItem[], remove: [] as string[] };
  for (const id of ids) {
    const invoice = records.invoices.get(id);
    const entry = records.activity.get(id);
    const item = records.items.get(id);
    if (invoice) before.invoices.push(invoice);
    else if (entry) before.activity.push(entry);
    else if (item) before.items.push(item);
    else before.remove.push(id);
  }
  const { keyId, revision } = versionNow();
  return { token: crypto.randomUUID(), keyId, revision: revision + 1, ...before };
}

const isEmpty = ({ invoices, activity, items, files, remove, removeFiles }: Plan<unknown>): boolean => (
  [invoices, activity, items, files, remove, removeFiles].every((list) => !list?.length)
);

/** Like `mutate`, and remembers how to take the change back. */
export async function change<T>(plan: (records: Records) => Plan<T>): Promise<T> {
  let inverse: Inverse | undefined;
  let kept = false;
  const result = await mutate((records) => {
    const planned = plan(records);
    const { revision } = versionNow();
    kept = isEmpty(planned);
    if (planned.quiet) inverse = last?.revision === revision ? { ...last, revision: revision + 1 } : undefined;
    else inverse = inverseOf(records, planned);
    return planned;
  });
  if (!kept) last = isUnlocked() ? inverse : undefined;
  return result;
}

const isCurrent = (inverse: Inverse): boolean => {
  const { keyId, revision } = versionNow();
  return inverse.keyId === keyId && inverse.revision === revision;
};

export function undoToken(): string | undefined {
  return last && isUnlocked() && isCurrent(last) ? last.token : undefined;
}

export async function undo(token: string): Promise<boolean> {
  const inverse = last;
  if (inverse?.token !== token) return false;
  const done = await mutate((): Plan<boolean> => {
    if (!isCurrent(inverse)) return { result: false };
    const { invoices, activity, items, remove } = inverse;
    return { invoices, activity, items, remove, result: true };
  });
  if (last === inverse) last = undefined;
  return done;
}
