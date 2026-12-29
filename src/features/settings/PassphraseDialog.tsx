import { useRef, useState, type FormEvent } from 'react';
import { messageOf } from '../../app/messageOf';
import { changePassphrase, MIN_PASSPHRASE_LENGTH, WrongPassphraseError } from '../../data';
import { Button, Checkbox, Dialog, focusInvalid, Notice, PassphraseField } from '../../ui';

export function PassphraseDialog({ hasCode, onClose, onDone }: { hasCode: boolean; onClose: () => void; onDone: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [sure, setSure] = useState(false);
  const [errors, setErrors] = useState<{ current?: string; next?: string; repeat?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const found = {
      current: current ? undefined : 'Enter your current passphrase.',
      next: next.length < MIN_PASSPHRASE_LENGTH ? `Use at least ${MIN_PASSPHRASE_LENGTH} characters.` : next === current ? 'Choose a passphrase that is different from the current one.' : undefined,
      repeat: next === repeat ? undefined : 'The two passphrases are different.',
      form: sure ? undefined : 'Tick the box to confirm.',
    };
    setErrors(found);
    if (Object.values(found).some(Boolean)) { focusInvalid(form.current); return; }
    setBusy(true);
    try {
      await changePassphrase(current, next);
      onDone();
    } catch (error) {
      setErrors(error instanceof WrongPassphraseError
        ? { current: 'This is not the current passphrase.' }
        : { form: messageOf(error, 'The passphrase was not changed. Your records still open with the current one.') });
      setBusy(false);
      focusInvalid(form.current);
    }
  };

  return (
    <Dialog title="Change passphrase" onClose={onClose} dismissable={!busy} footer={<>
      <Button onClick={onClose} disabled={busy}>Cancel</Button>
      <Button variant="primary" type="submit" form="passphrase-form" busy={busy}>{busy ? 'Encrypting records' : 'Change passphrase'}</Button>
    </>}>
      <form ref={form} id="passphrase-form" className="stack" onSubmit={submit} noValidate>
        {hasCode && <Notice>Your recovery code belongs to the current passphrase, so it stops opening this account. Make a new one afterwards.</Notice>}
        <PassphraseField label="Current passphrase" autoComplete="current-password" autoFocus value={current} onChange={(e) => setCurrent(e.target.value)} error={errors.current} />
        <PassphraseField label="New passphrase" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} hint={`At least ${MIN_PASSPHRASE_LENGTH} characters.`} error={errors.next} />
        <PassphraseField label="Repeat new passphrase" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} error={errors.repeat} />
        <Checkbox checked={sure} onChange={(e) => setSure(e.target.checked)} label="I have the new passphrase somewhere safe. It cannot be reset, and older backups still need the old one." />
        {errors.form && <Notice tone="warn">{errors.form}</Notice>}
      </form>
    </Dialog>
  );
}
