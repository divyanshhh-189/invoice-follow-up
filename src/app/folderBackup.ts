import { useEffect, useSyncExternalStore } from 'react';
import { backupFolderName, isUnlocked, mayWriteToFolder, subscribe, writeFolderBackup } from '../data';
import { useRecords } from './records';

/** `ask`: the browser wants permission again, which takes a click. */
export interface FolderBackup { state: 'off' | 'checking' | 'ready' | 'ask' | 'failed'; name?: string; }

/** Shorter than the shortest lock time, so changes are saved before an idle app locks. */
const WAIT_MS = 20_000;
const OFF: FolderBackup = { state: 'off' };

let now: FolderBackup = OFF;
const listeners = new Set<() => void>();
function set(next: FolderBackup): void {
  if (next.state === now.state && next.name === now.name) return;
  now = next;
  listeners.forEach((listener) => listener());
}
const listen = (listener: () => void) => { listeners.add(listener); return () => void listeners.delete(listener); };

/** Looks at the folder again. With `ask`, call it from a click. */
export async function checkFolder({ ask = false } = {}): Promise<void> {
  const name = backupFolderName();
  if (name === undefined) { set(OFF); return; }
  if (now.name !== name || now.state === 'off') set({ state: 'checking', name });
  const allowed = await mayWriteToFolder({ ask }).catch(() => false);
  if (backupFolderName() === name) set({ state: allowed ? 'ready' : 'ask', name });
}

/** Saves now if anything has changed, or in any case with `always`. True unless it failed. */
export async function backUpToFolder({ always = false } = {}): Promise<boolean> {
  const { name } = now;
  try {
    await writeFolderBackup({ always });
    return true;
  } catch {
    // Locking meanwhile is not a failure: the changes are saved after the next login.
    if (isUnlocked() && name !== undefined) set({ state: 'failed', name });
    return false;
  }
}

subscribe(({ type }) => { if (type === 'lock') set(OFF); });

export const useFolderBackup = (): FolderBackup => useSyncExternalStore(listen, () => now);

/** Keeps the folder up to date while the app is open. Used once, by the shell. */
export function useAutoBackup(): void {
  const { status, backup, folder } = useRecords();
  const { state } = useFolderBackup();
  useEffect(() => { if (status === 'ready') void checkFolder(); }, [status, folder]);
  // `lastAt` starts the wait again when something changed while a backup was being written.
  useEffect(() => {
    if (state !== 'ready' || !backup.changed) return;
    const timer = window.setTimeout(() => void backUpToFolder(), WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [state, backup.changed, backup.lastAt]);
}
