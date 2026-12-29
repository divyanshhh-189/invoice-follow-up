import { makeBackup } from './backup';
import { backupFolder, backupStatus, setBackupFolder } from './vault';

/** Parts of the File System Access API that TypeScript doesn't know. Chrome and Edge on computers have them. */
interface WithPermission {
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
}
type Picker = (options: { id: string; mode: 'readwrite'; startIn: string }) => Promise<FileSystemDirectoryHandle>;

const picker = (): Picker | undefined => (globalThis as { showDirectoryPicker?: Picker }).showDirectoryPicker;
const permissionOf = (handle: FileSystemDirectoryHandle) => handle as unknown as WithPermission;
const WRITE = { mode: 'readwrite' } as const;

export const folderBackupSupported = (): boolean => picker() !== undefined;
export const backupFolderName = (): string | undefined => backupFolder()?.handle.name;

/** Call from a click. False when the user picked nothing. */
export async function chooseBackupFolder(): Promise<boolean> {
  let handle: FileSystemDirectoryHandle;
  try {
    handle = await picker()!.call(globalThis, { id: 'backups', mode: 'readwrite', startIn: 'documents' });
  } catch (error) {
    if ((error as { name?: string }).name === 'AbortError') return false;
    throw error;
  }
  const tag = backupFolder()?.tag ?? crypto.randomUUID().slice(0, 6);
  await setBackupFolder({ handle, tag });
  return true;
}

export const forgetBackupFolder = (): Promise<void> => setBackupFolder(undefined);

/** Browsers may ask again after a restart. `ask` needs a click. */
export async function mayWriteToFolder({ ask = false } = {}): Promise<boolean> {
  const folder = backupFolder();
  if (!folder) return false;
  const handle = permissionOf(folder.handle);
  return (await handle.queryPermission(WRITE)) === 'granted' || (ask && (await handle.requestPermission(WRITE)) === 'granted');
}

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
/** One file for each day of the week, so a week of backups is kept and the folder doesn't fill up. */
export const folderFileName = (tag: string, now: Date): string => `invoice-follow-up-auto-${tag}-${DAYS[now.getDay()]}.json`;

/** Saves an encrypted backup if anything has changed, or in any case with `always`. The old file stays until the new one is complete. */
export async function writeFolderBackup({ always = false, now = new Date() } = {}): Promise<void> {
  const folder = backupFolder();
  if (!folder || !(always || backupStatus().changed)) return;
  const { file, note } = await makeBackup();
  const target = await folder.handle.getFileHandle(folderFileName(folder.tag, now), { create: true });
  const writer = await target.createWritable();
  try {
    await writer.write(file);
    await writer.close();
  } catch (error) {
    await writer.abort().catch(() => undefined);
    throw error;
  }
  await note();
}
