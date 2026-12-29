import { useEffect, useState, type ReactNode } from 'react';
import { DeleteDialog } from '../../app/DeleteDialog';
import { downloadFile } from '../../app/files';
import { messageOf } from '../../app/messageOf';
import { useBackup } from '../../app/useBackup';
import { useRecords } from '../../app/records';
import { RestoreDialog } from '../../app/RestoreDialog';
import { setTheme, themes } from '../../app/theme';
import { useAccounts } from '../../app/useAccounts';
import { useSettings } from '../../app/useSettings';
import { deleteSamples, exportCsv, isStoragePersistent, lock, requestPersistentStorage, saveSettings } from '../../data';
import { Button, formatDateTime, PageHeader, SelectField, useConfirm, useToast } from '../../ui';
import { AlertsAndKeys } from './AlertsAndKeys';
import { BusinessSection } from './BusinessSection';
import { TemplatesSection } from './TemplatesSection';
import { AccountSection } from './AccountSection';
import { FolderSection } from './FolderSection';
import { PassphraseDialog } from './PassphraseDialog';
import { PrivacyCheck } from './PrivacyCheck';
import { RecoverySection } from './RecoverySection';
import './settings.css';

const BACKUP_DAYS = [1, 3, 7, 14, 30];
const LOCK_MINUTES = [1, 2, 5, 10, 15, 30, 60];

export function SettingsScreen() {
  const { theme, lockMinutes, backupDays } = useSettings();
  const { invoices, backup, recovery, today } = useRecords();
  const { current: account } = useAccounts();
  const confirm = useConfirm();
  const toast = useToast();
  const [open, setOpen] = useState<'passphrase' | 'restore' | 'delete-account' | 'delete' | null>(null);
  const [busy, setBusy] = useState<'csv' | 'samples' | null>(null);
  const { busy: savingBackup, save: saveBackup } = useBackup();
  const samples = invoices.filter((i) => i.isSample).length;
  const close = () => setOpen(null);

  const run = async (name: NonNullable<typeof busy>, work: () => Promise<void>, done: string, failed: string) => {
    setBusy(name);
    try { await work(); toast(done); } catch (error) { toast(messageOf(error, failed), { tone: 'error' }); }
    setBusy(null);
  };
  const csv = async () => {
    if (!(await confirm({
      title: 'Export an unencrypted file?',
      body: <><p>The CSV file holds customer names, emails, amounts and notes as plain text. Anyone who can open the file can read them.</p><p>Delete it when you are finished with it.</p></>,
      confirmLabel: 'Export unencrypted CSV', danger: true,
    }))) return;
    await run('csv', async () => downloadFile(await exportCsv(), `invoices-unencrypted-${today}.csv`), 'CSV saved to your downloads. It is not encrypted.', 'The CSV could not be made. Try again.');
  };
  const removeSamples = async () => {
    if (!(await confirm({ title: 'Delete the sample invoices?', body: 'Only the fictional samples and their history are removed. Invoices you added stay.', confirmLabel: 'Delete samples', danger: true }))) return;
    await run('samples', deleteSamples, 'Sample invoices deleted', 'The samples could not be deleted. Try again.');
  };

  return <>
    <PageHeader title="Settings" />
    <div className="settings">
      <Section title="Account" text="It exists only in this browser profile on this device.">
        <AccountSection />
      </Section>

      <Section title="Passphrase" text="This is the password for your account. Changing it encrypts every record in the account again and logs out other tabs. Older backups still need the old passphrase.">
        <Button onClick={() => setOpen('passphrase')}>Change passphrase</Button>
      </Section>

      <Section title="Recovery code" text="Optional. Opens your account if you forget the passphrase. It is made on this device and is not sent or stored anywhere.">
        <RecoverySection />
      </Section>

      <Section title="Your business" text="Used on printed invoices and statements, in reminders, and for UPI codes. Encrypted like your other records.">
        <BusinessSection />
      </Section>

      <Section title="Reminder templates" text="Your own wording, in any language. English and Hindi are built in.">
        <TemplatesSection />
      </Section>

      <Section title="Theme">
        <div className="swatches" role="radiogroup" aria-label="Theme">
          {themes.map((t) => (
            <label key={t.value} className="swatch">
              <input type="radio" name="theme" value={t.value} checked={theme === t.value} onChange={() => setTheme(t.value)} />
              <span className="swatch__chip" data-swatch={t.value} aria-hidden="true"><i /><i /><i /></span>
              <span><strong>{t.label}</strong><br /><span className="muted small">{t.note}</span></span>
            </label>
          ))}
        </div>
      </Section>

      <Section title="Locking" text="Locking removes your records from memory and closes whatever is on screen.">
        <div className="settings__inline">
          <SelectField label="Lock after no activity for" value={lockMinutes} onChange={(e) => saveSettings({ lockMinutes: Number(e.target.value) })}>
            {[...new Set([...LOCK_MINUTES, lockMinutes])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{m === 60 ? '1 hour' : `${m} ${m === 1 ? 'minute' : 'minutes'}`}</option>)}
          </SelectField>
          <Button icon="lock" onClick={() => lock()}>Lock now</Button>
        </div>
      </Section>

      <Section title="Alerts and shortcuts">
        <AlertsAndKeys />
      </Section>

      <Section title="Encrypted backup" text="The file opens only with the passphrase in use when it was made, or a recovery code that was on then. Without either, nobody can open it.">
        <div className="row">
          <Button variant="primary" icon="download" busy={savingBackup} onClick={() => void saveBackup()}>Save encrypted backup</Button>
          <Button icon="upload" onClick={() => setOpen('restore')}>Restore a backup</Button>
        </div>
        <p className="small muted settings__kept">
          {backup.lastAt
            ? `Last backup made ${formatDateTime(backup.lastAt)}. ${backup.changed ? 'Records have changed since.' : 'Nothing has changed since.'}`
            : 'No backup made with your current passphrase is on record.'}
        </p>
        <div className="settings__inline settings__kept">
          <SelectField label="Remind me to back up" value={backupDays} onChange={(e) => saveSettings({ backupDays: Number(e.target.value), backupSnoozedUntil: undefined })}
            hint="Shown on the overview, only when something has changed.">
            {[...new Set([...BACKUP_DAYS, ...(backupDays ? [backupDays] : [])])].sort((a, b) => a - b).map((d) => <option key={d} value={d}>{d === 1 ? 'Every day' : `Every ${d} days`}</option>)}
            <option value={0}>Never</option>
          </SelectField>
        </div>
      </Section>

      <Section title="Automatic backups" text="Saves an encrypted backup in a folder you choose, shortly after each change. It keeps one file for each day of the week and replaces last week’s.">
        <FolderSection />
        <p className="small muted settings__kept">Changes made just before you lock are saved the next time you log in. If the folder syncs to a cloud service, that service gets the encrypted files.</p>
      </Section>

      <Section title="Move to another computer or phone" text="Nothing syncs by itself, so an encrypted backup carries your records.">
        <ol className="settings__steps small">
          <li>Save an encrypted backup above and copy the file across yourself.</li>
          <li>Open the app there and choose “Restore from an encrypted backup” on the first screen.</li>
          <li>Enter the passphrase you use here. From then on the two copies change separately.</li>
        </ol>
        <p className="small muted settings__kept">Phones can’t run the Windows launcher. Use the web version there, if you have its address. Records kept at one address don’t show at another, so restore a backup there too.</p>
      </Section>

      <Section title="CSV export" text="For spreadsheets and accountants. This file is not encrypted, so use a backup for safekeeping.">
        <Button icon="download" busy={busy === 'csv'} disabled={invoices.length === 0} onClick={() => void csv()}>Export CSV</Button>
      </Section>

      <Section title="Where your data is kept">
        <div className="stack prose">
          <p>Records are encrypted and stored in this browser profile on this device. They do not sync to your other devices, browsers or profiles.</p>
          <p>The app has no server, online account, analytics or error reporting. Stored unencrypted are account names, creation and login dates, the date of each account’s last backup, the name of its backup folder, and your theme, lock time, backup reminder, reminder language, shortcut and alert choices. Everyone who uses this browser profile shares those choices.</p>
          <p>Only you can take data out of the app: by saving or printing a file, or by copying a reminder or opening it in your email app or WhatsApp. Backups are encrypted. CSV files, PDFs, QR pictures and copies of attached files are not.</p>
          <p>If you turn on alerts, they show how many invoices need you, never names or amounts. For that, the follow-up dates stay in memory while the app is locked.</p>
        </div>
        <KeepStorage />
      </Section>

      <Section title="Privacy check" text="Inspects the running app for any address it could send data to.">
        <PrivacyCheck />
      </Section>

      {samples > 0 && (
        <Section title="Sample invoices" text={`${samples} fictional ${samples === 1 ? 'invoice is' : 'invoices are'} in this workspace.`}>
          <Button busy={busy === 'samples'} onClick={() => void removeSamples()}>Delete samples</Button>
        </Section>
      )}

      <Section title="Delete this account" text="Removes this account and its records. Other accounts on this device stay. Save a backup first if you may want the records again.">
        <Button variant="danger" icon="trash" disabled={!account} onClick={() => setOpen('delete-account')}>Delete this account</Button>
      </Section>

      <Section title="Delete all local data" text="Removes every account, invoice, note and setting from this browser profile.">
        <Button variant="danger" icon="trash" onClick={() => setOpen('delete')}>Delete all local data</Button>
      </Section>
    </div>

    {open === 'passphrase' && <PassphraseDialog hasCode={recovery} onClose={close} onDone={() => { close(); toast(recovery ? 'Passphrase changed. Make a new recovery code and save a new backup.' : 'Passphrase changed. Save a new backup to match it.'); }} />}
    {open === 'restore' && <RestoreDialog replacing={invoices.length} onClose={close} onDone={() => { close(); toast('Backup restored'); }} />}
    {open === 'delete-account' && account && <DeleteDialog account={account} onClose={close} />}
    {open === 'delete' && <DeleteDialog onClose={close} />}
  </>;
}

function Section({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return (
    <section className="settings__section">
      <div><h2>{title}</h2>{text && <p className="muted small">{text}</p>}</div>
      <div>{children}</div>
    </section>
  );
}

function KeepStorage() {
  const toast = useToast();
  const [kept, setKept] = useState<boolean | null>(null);
  useEffect(() => { void isStoragePersistent().then(setKept, () => setKept(null)); }, []);
  const ask = async () => {
    const ok = await requestPersistentStorage().catch(() => false);
    setKept(ok);
    toast(ok ? 'The browser will keep this data' : 'The browser declined. Keep a recent backup.', ok ? {} : { tone: 'error' });
  };
  if (kept === null) return null;
  return kept
    ? <p className="small muted settings__kept">This browser has agreed not to clear the data when space runs low.</p>
    : <div className="settings__kept stack"><p className="small muted">The browser may clear this data if the device runs very low on space.</p><div><Button small onClick={() => void ask()}>Ask the browser to keep it</Button></div></div>;
}
