import { useRef, useState, type FormEvent } from 'react';
import { messageOf } from '../../app/messageOf';
import { useNav } from '../../app/nav';
import { useAccounts } from '../../app/useAccounts';
import { logOut, MAX_ACCOUNT_NAME, renameAccount } from '../../data';
import { Button, Dialog, focusInvalid, formatDateTime, TextField, useToast } from '../../ui';

export function AccountSection() {
  const { current } = useAccounts();
  const { mayLeave } = useNav();
  const toast = useToast();
  const [renaming, setRenaming] = useState(false);
  if (!current) return null;
  return <>
    <p className="wrap"><strong>{current.name}</strong></p>
    <p className="small muted">
      {current.createdAt ? `Created ${formatDateTime(current.createdAt)}. ` : ''}{current.lastLoginAt ? `Logged in ${formatDateTime(current.lastLoginAt)}.` : ''}
    </p>
    <div className="row settings__kept">
      <Button icon="edit" onClick={() => setRenaming(true)}>Rename account</Button>
      <Button icon="logout" onClick={() => void mayLeave().then((ok) => { if (ok) logOut(); })}>Log out</Button>
    </div>
    <p className="small muted settings__kept">To add an account for someone else, log out and choose Create account.</p>
    {renaming && <RenameDialog name={current.name} onClose={() => setRenaming(false)} onDone={() => { setRenaming(false); toast('Account renamed'); }} />}
  </>;
}

function RenameDialog({ name, onClose, onDone }: { name: string; onClose: () => void; onDone: () => void }) {
  const [next, setNext] = useState(name);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await renameAccount(next);
      onDone();
    } catch (problem) {
      setError(messageOf(problem, 'The account was not renamed. Try again.'));
      setBusy(false);
      focusInvalid(form.current);
    }
  };
  return (
    <Dialog title="Rename account" onClose={onClose} footer={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" type="submit" form="rename-form" busy={busy}>Save name</Button>
    </>}>
      <form ref={form} id="rename-form" onSubmit={submit} noValidate>
        <TextField label="Account name" autoComplete="off" maxLength={MAX_ACCOUNT_NAME} value={next} onChange={(e) => setNext(e.target.value)} error={error}
          hint="Shown on the login page, so it is not encrypted." />
      </form>
    </Dialog>
  );
}
