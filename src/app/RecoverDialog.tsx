import { useRef, useState, type FormEvent } from 'react';
import { MIN_PASSPHRASE_LENGTH, recoverAccount, WrongRecoveryCodeError, type Account } from '../data';
import { Button, Dialog, focusInvalid, Notice, PassphraseField, TextField } from '../ui';
import { messageOf } from './messageOf';

export const CODE_INPUT = { autoComplete: 'off', autoCorrect: 'off', autoCapitalize: 'characters', spellCheck: false } as const;

/** Opens an account whose passphrase is lost and gives it a new one. The app moves on by itself once it is open. */
export function RecoverDialog({ account, onClose }: { account: Account; onClose: () => void }) {
  const [code, setCode] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [errors, setErrors] = useState<{ code?: string; next?: string; repeat?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const found = {
      code: code.trim() ? undefined : 'Enter your recovery code.',
      next: next.length < MIN_PASSPHRASE_LENGTH ? `Use at least ${MIN_PASSPHRASE_LENGTH} characters.` : undefined,
      repeat: next === repeat ? undefined : 'The two passphrases are different.',
    };
    setErrors(found);
    if (Object.values(found).some(Boolean)) { focusInvalid(form.current); return; }
    setBusy(true);
    try {
      await recoverAccount(account.id, code, next);
    } catch (error) {
      setErrors(error instanceof WrongRecoveryCodeError
        ? { code: 'That code does not open this account. Check each group of letters and digits.' }
        : { form: messageOf(error, 'The account could not be opened. Reload the page and try again.') });
      setBusy(false);
      focusInvalid(form.current);
    }
  };

  return (
    <Dialog title="Use your recovery code" onClose={onClose} dismissable={!busy} footer={<>
      <Button onClick={onClose} disabled={busy}>Cancel</Button>
      <Button variant="primary" type="submit" form="recover-form" busy={busy}>{busy ? 'Opening account' : 'Set passphrase and log in'}</Button>
    </>}>
      <form ref={form} id="recover-form" className="stack" onSubmit={(e) => void submit(e)} noValidate>
        <p>This opens <strong className="wrap">{account.name}</strong> and gives it a new passphrase. The code then stops working, so make a new one in Settings afterwards.</p>
        <TextField label="Recovery code" className="num" {...CODE_INPUT} value={code} onChange={(e) => setCode(e.target.value)} error={errors.code} hint="24 letters and digits. Dashes and spaces don’t matter." />
        <PassphraseField label="New passphrase" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} hint={`At least ${MIN_PASSPHRASE_LENGTH} characters.`} error={errors.next} />
        <PassphraseField label="Repeat new passphrase" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} error={errors.repeat} />
        {errors.form && <Notice tone="warn">{errors.form}</Notice>}
      </form>
    </Dialog>
  );
}
