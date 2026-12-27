import { useState } from 'react';
import { deleteAccount, deleteAllData, type Account } from '../data';
import { Button, Dialog, Notice, TextField } from '../ui';
import { messageOf } from './messageOf';
import { useAccounts } from './useAccounts';

const WORD = 'DELETE';

/** Deletes the given account, or everything on this device when none is given. */
export function DeleteDialog({ account, onClose }: { account?: Account; onClose: () => void }) {
  const { accounts = [] } = useAccounts();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const ready = typed.trim().toUpperCase() === WORD;

  const run = async () => {
    if (!ready || busy) return;
    setBusy(true);
    try {
      await (account ? deleteAccount(account.id) : deleteAllData());
      onClose();
    } catch (error) {
      setFailure(messageOf(error, 'The data could not be deleted. Close other tabs with this app open, then try again.'));
      setBusy(false);
    }
  };

  return (
    <Dialog title={account ? 'Delete this account?' : 'Delete all local data?'} onClose={onClose} dismissable={!busy} footer={<>
      <Button onClick={onClose} disabled={busy}>Cancel</Button>
      <Button variant="danger" disabled={!ready} busy={busy} onClick={() => void run()}>{account ? 'Delete account' : 'Delete everything'}</Button>
    </>}>
      {account
        ? <p>This removes <strong className="wrap">{account.name}</strong> and every record in it from this browser profile. Other accounts on this device stay. It cannot be undone.</p>
        : <p>This removes every invoice, note and setting from this browser profile. It cannot be undone.</p>}
      {!account && accounts.length > 1 && (
        <Notice tone="warn" title={`This deletes all ${accounts.length} accounts on this device`}>To remove only yours, choose <em>Delete this account</em> instead.</Notice>
      )}
      <p>Backup and CSV files you have saved elsewhere are not affected.</p>
      <form onSubmit={(e) => { e.preventDefault(); void run(); }}>
        <TextField label={`Type ${WORD} to confirm`} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoFocus />
      </form>
      {failure && <Notice tone="warn">{failure}</Notice>}
    </Dialog>
  );
}
