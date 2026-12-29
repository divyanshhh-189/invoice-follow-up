import { useEffect, useState, type FormEvent } from 'react';
import { freeName, inspectBackup, listAccounts, MAX_ACCOUNT_NAME, MIN_PASSPHRASE_LENGTH, requestPersistentStorage, restoreBackup, type BackupSummary } from '../data';
import { Button, Dialog, formatDateTime, Notice, PassphraseField, TextField } from '../ui';
import { messageOf } from './messageOf';
import { CODE_INPUT } from './RecoverDialog';

type Props = { onClose: () => void; onDone?: () => void } & ({ newAccount: true; replacing?: undefined } | { newAccount?: false; replacing: number });

/**
 * Check the file first, show what is inside, then restore: over the open account's records, of which `replacing` is
 * how many invoices would be lost, or as a new account.
 */
export function RestoreDialog({ onClose, onDone, replacing, newAccount = false }: Props) {
  const [name, setName] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [passphrase, setPassphrase] = useState('');
  /** Opens the file with a recovery code, held in `code`, instead of its passphrase. */
  const [byCode, setByCode] = useState(false);
  const [code, setCode] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [summary, setSummary] = useState<BackupSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  useEffect(() => {
    if (newAccount) listAccounts().then((accounts) => setName((typed) => typed || freeName(accounts)), () => undefined);
  }, [newAccount]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setFailure('');
    try { await work(); } catch (error) {
      setFailure(messageOf(error, 'The backup could not be read. Check that this is the right file.'));
    }
    setBusy(false);
  };
  const secret = byCode ? { recoveryCode: code } : passphrase;
  const check = (e: FormEvent) => {
    e.preventDefault();
    if (!file || !(byCode ? code.trim() : passphrase)) { setFailure(file ? `Enter the ${byCode ? 'recovery code' : 'backup’s passphrase'}.` : 'Choose a backup file.'); return; }
    void run(async () => setSummary(await inspectBackup(file, secret)));
  };
  const restore = () => {
    if (newAccount && byCode && next.length < MIN_PASSPHRASE_LENGTH) { setFailure(`Use at least ${MIN_PASSPHRASE_LENGTH} characters for the new passphrase.`); return; }
    if (newAccount && byCode && next !== repeat) { setFailure('The two passphrases are different.'); return; }
    if (newAccount) void requestPersistentStorage().catch(() => false);
    void run(async () => {
      if (!file) return;
      await restoreBackup(file, secret, newAccount ? { asAccount: name, ...(byCode && { newPassphrase: next }) } : {});
      onDone?.();
    });
  };

  if (summary) {
    return (
      <Dialog key="confirm" title="Restore this backup?" onClose={onClose} footer={<>
        <Button onClick={() => { setSummary(null); setFile(null); }} disabled={busy}>Back</Button>
        <Button variant={newAccount ? 'primary' : 'danger'} busy={busy} onClick={restore}>{newAccount ? 'Restore backup' : 'Replace my records'}</Button>
      </>}>
        <p>Made {formatDateTime(summary.createdAt)}, with {count(summary.invoiceCount, 'invoice')} and {count(summary.activityCount, 'history entry', 'history entries')}.</p>
        {!newAccount
          ? <Notice tone="warn" title={`This replaces the ${count(replacing ?? 0, 'invoice')} in this account`}>Records made since the backup will be gone. Your current passphrase stays the same.</Notice>
          : <>
            <TextField label="Account name" autoComplete="off" maxLength={MAX_ACCOUNT_NAME} value={name} onChange={(e) => { setName(e.target.value); setFailure(''); }} hint="Shown on the login page, so it is not encrypted." />
            {byCode ? <>
              <p>The records go into a new account on this device. Choose its passphrase.</p>
              <PassphraseField label="New passphrase" autoComplete="new-password" value={next} onChange={(e) => { setNext(e.target.value); setFailure(''); }} hint={`At least ${MIN_PASSPHRASE_LENGTH} characters.`} />
              <PassphraseField label="Repeat new passphrase" autoComplete="new-password" value={repeat} onChange={(e) => { setRepeat(e.target.value); setFailure(''); }} />
            </> : <p>The records go into a new account on this device. Log in to it with the backup’s passphrase.</p>}
          </>}
        {failure && <Notice tone="warn">{failure}</Notice>}
      </Dialog>
    );
  }
  return (
    <Dialog key="choose" title="Restore from an encrypted backup" onClose={onClose} footer={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" type="submit" form="restore-form" busy={busy}>{busy ? 'Checking file' : 'Check backup'}</Button>
    </>}>
      <form id="restore-form" className="stack" onSubmit={check} noValidate>
        <TextField label="Backup file" type="file" accept=".json,application/json" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setFailure(''); }} hint="The file is read on this device and is not uploaded." />
        {byCode
          ? <TextField label="Recovery code" className="num" {...CODE_INPUT} value={code} onChange={(e) => setCode(e.target.value)} hint="The code that was on when the backup was made." />
          : <PassphraseField label="Backup passphrase" autoComplete="off" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} hint="The passphrase the app used when the backup was made." />}
        <div><Button variant="quiet" small className="btn--flush" onClick={() => { setByCode(!byCode); setFailure(''); }}>{byCode ? 'Use the passphrase instead' : 'Use a recovery code instead'}</Button></div>
        {failure && <Notice tone="warn">{failure}</Notice>}
      </form>
    </Dialog>
  );
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
