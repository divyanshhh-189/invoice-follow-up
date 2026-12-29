import { useBackup } from '../../app/useBackup';
import { backUpToFolder, checkFolder, useFolderBackup } from '../../app/folderBackup';
import { useRecords } from '../../app/records';
import { useSettings } from '../../app/useSettings';
import { addDays, backupDue, daysBetween, localDateOf, saveSettings } from '../../data';
import { Button, Icon } from '../../ui';

/** Shows only when records have changed and no recent backup holds them. */
export function BackupNudge() {
  const { invoices, backup, today } = useRecords();
  const settings = useSettings();
  const { busy, save } = useBackup();
  const folder = useFolderBackup();
  // Automatic backups are on: speak up only when they need the user.
  if (folder.state === 'checking' || folder.state === 'ready') return null;
  if (folder.state !== 'off') {
    const asks = folder.state === 'ask';
    return (
      <aside className="backup-nudge" aria-label="Backup reminder">
        <Icon name="download" />
        <div>
          <p><strong>{asks ? 'Automatic backups are paused.' : 'The last automatic backup could not be saved.'}</strong></p>
          <p className="small muted">{asks ? `The browser needs your permission to save in “${folder.name}” again.` : `Check that the folder “${folder.name}” is still there, or choose another in Settings.`}</p>
        </div>
        <div className="row">
          <Button variant="secondary" onClick={() => void checkFolder({ ask: true }).then(() => backUpToFolder())}>{asks ? 'Allow' : 'Try again'}</Button>
        </div>
      </aside>
    );
  }
  if (!backupDue(backup, invoices, settings, today)) return null;
  const days = backup.lastAt && daysBetween(localDateOf(backup.lastAt), today);
  return (
    <aside className="backup-nudge" aria-label="Backup reminder">
      <Icon name="download" />
      <div>
        <p><strong>{days ? `Your last backup was ${days} ${days === 1 ? 'day' : 'days'} ago.` : 'No backup is recorded for your current passphrase.'}</strong></p>
        <p className="small muted">Your records exist only in this browser. A backup is the one way to get them back if it is cleared or this device fails.</p>
      </div>
      <div className="row">
        <Button variant="secondary" busy={busy} onClick={() => void save()}>Save encrypted backup</Button>
        <Button variant="quiet" onClick={() => saveSettings({ backupSnoozedUntil: addDays(today, 1) })}>Remind me tomorrow</Button>
      </div>
    </aside>
  );
}
