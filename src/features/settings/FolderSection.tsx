import { useState } from 'react';
import { backUpToFolder, checkFolder, useFolderBackup } from '../../app/folderBackup';
import { messageOf } from '../../app/messageOf';
import { chooseBackupFolder, folderBackupSupported, forgetBackupFolder } from '../../data';
import { Button, useToast } from '../../ui';

export function FolderSection() {
  const { state, name } = useFolderBackup();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!folderBackupSupported()) {
    return <p className="small muted">This browser can’t save to a folder by itself. Chrome and Edge on a computer can. Here, save backups with the button above.</p>;
  }
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try { await work(); } catch (error) { toast(messageOf(error, 'That did not work. Try again, or choose another folder.'), { tone: 'error' }); }
    setBusy(false);
  };
  /** Says so only when it worked: a failure shows on the page. */
  const save = async (always: boolean) => {
    if (await backUpToFolder({ always })) toast('Backup saved to your folder');
  };
  const choose = () => run(async () => {
    if (!(await chooseBackupFolder())) return;
    await checkFolder();
    await save(true);
  });
  const allow = () => run(async () => { await checkFolder({ ask: true }); await save(false); });
  const stop = () => run(async () => { await forgetBackupFolder(); toast('Automatic backups are off. Files already saved stay in the folder.'); });

  if (state === 'off') return <Button busy={busy} onClick={() => void choose()}>Choose a folder</Button>;
  return (
    <>
      <p className="small settings__business">
        {state === 'ask' && <><strong>Paused.</strong> The browser needs your permission to save in “{name}” again.</>}
        {state === 'failed' && <><strong>The last backup could not be saved</strong> in “{name}”. The folder may have been moved, or the disk may be full.</>}
        {(state === 'ready' || state === 'checking') && <><strong>On.</strong> Saving in “{name}”.</>}
      </p>
      <div className="row">
        {(state === 'ask' || state === 'failed') && <Button variant="primary" busy={busy} onClick={() => void allow()}>{state === 'ask' ? 'Allow' : 'Try again'}</Button>}
        <Button busy={busy} onClick={() => void choose()}>Choose another folder</Button>
        <Button variant="quiet" onClick={() => void stop()}>Turn off</Button>
      </div>
    </>
  );
}
