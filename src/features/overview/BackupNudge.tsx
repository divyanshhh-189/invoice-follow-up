import { useBackup } from '../../app/useBackup';
import { useRecords } from '../../app/records';
import { useSettings } from '../../app/useSettings';
import { addDays, backupDue, daysBetween, localDateOf, saveSettings } from '../../data';
import { Button, Icon } from '../../ui';

/** Shows only when records have changed and no recent backup holds them. */
export function BackupNudge() {
  const { invoices, backup, today } = useRecords();
  const settings = useSettings();
  const { busy, save } = useBackup();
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
