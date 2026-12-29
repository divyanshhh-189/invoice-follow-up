import { useRef, useState, type FormEvent } from 'react';
import { createVault, InvalidAccountNameError, MAX_ACCOUNT_NAME, MIN_PASSPHRASE_LENGTH, NameTakenError, requestPersistentStorage } from '../data';
import { Button, Checkbox, focusInvalid, Notice, PassphraseField, TextField } from '../ui';
import { GateFrame } from './GateFrame';
import { messageOf } from './messageOf';
import { RestoreDialog } from './RestoreDialog';

/** The introduction sits beside the form here. Narrower than this, it sits above, and focusing a field would scroll past it. */
const SIDE_BY_SIDE = '(min-width: 761px) and (hover: hover)';

/** The first screen on a new device. With `onCancel`, it adds another account beside those already there. */
export function CreateAccount({ onCancel }: { onCancel?: () => void }) {
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [repeat, setRepeat] = useState('');
  const [samples, setSamples] = useState(!onCancel);
  const [understood, setUnderstood] = useState(false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [restoring, setRestoring] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  // Someone who chose "Create account" wants the form. A first visitor should read the introduction first.
  const [startInForm] = useState(() => !!onCancel || matchMedia(SIDE_BY_SIDE).matches);

  const unnamed = name.trim() ? '' : 'Enter a name for the account.';
  const short = passphrase.length < MIN_PASSPHRASE_LENGTH ? `Use at least ${MIN_PASSPHRASE_LENGTH} characters.` : '';
  const mismatch = passphrase !== repeat ? 'The two passphrases are different.' : '';
  const unread = understood ? '' : 'Tick this to continue.';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (busy) return;
    if (unnamed || nameError || short || mismatch || unread) { focusInvalid(form.current); return; }
    setBusy(true);
    setFailure('');
    // Asked on the click, as some browsers show a question. The account doesn't depend on the answer.
    void requestPersistentStorage().catch(() => false);
    try {
      await createVault(passphrase, { withSamples: samples, name });
    } catch (error) {
      if (error instanceof NameTakenError || error instanceof InvalidAccountNameError) {
        setNameError(error.message);
        focusInvalid(form.current);
      } else setFailure(messageOf(error, 'The account could not be created on this device. Check that the browser allows local storage, then try again.'));
      setBusy(false);
    }
  };

  return (
    <GateFrame aside={<>
      <h1>Your invoices stay on this device</h1>
      <p>This app keeps track of who owes you, when to follow up and what was said. Your account exists only here: there is no server and nothing to sign up for online.</p>
      <dl className="facts">
        <div><dt>Where records live</dt><dd>In this browser profile, on this device, encrypted with your passphrase.</dd></div>
        <div><dt>No automatic sync</dt><dd>Another device, browser or profile starts empty. Move your records with an encrypted backup.</dd></div>
        <div><dt>Sharing this computer</dt><dd>Each account has its own records and passphrase. Others can see only its name and last login, on the login page.</dd></div>
        <div><dt>What can erase them</dt><dd>Clearing this site’s data in the browser, or closing a private window. Keep a backup.</dd></div>
      </dl>
    </>}>
      <form ref={form} className="stack" onSubmit={submit} noValidate>
        <h2>Create {onCancel ? 'another' : 'your'} account</h2>
        <TextField label="Account name" autoComplete="username" autoFocus={startInForm} maxLength={MAX_ACCOUNT_NAME} value={name} onChange={(e) => { setName(e.target.value); setNameError(''); }}
          hint="Your name or your business. Shown on the login page." error={(tried ? unnamed : '') || nameError} />
        <PassphraseField label="Passphrase" autoComplete="new-password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)}
          hint={`At least ${MIN_PASSPHRASE_LENGTH} characters. A few unrelated words are easier to remember and harder to guess.`} error={tried ? short : ''} />
        <PassphraseField label="Repeat passphrase" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} error={tried && !short ? mismatch : ''} />
        <Checkbox checked={samples} onChange={(e) => setSamples(e.target.checked)} label={<>Start with sample invoices<br /><span className="field__hint">Fictional customers to explore with. Delete them in one step.</span></>} />
        <div>
          <Checkbox checked={understood} onChange={(e) => setUnderstood(e.target.checked)} aria-invalid={tried && !!unread ? true : undefined} aria-describedby={tried && unread ? 'unread' : undefined}
            label="I understand that nobody can reset a lost passphrase. Unless I make a recovery code in Settings, my records and backups cannot be opened without it." />
          {tried && unread && <p className="field__error" id="unread">{unread}</p>}
        </div>
        {failure && <Notice tone="warn">{failure}</Notice>}
        <Button type="submit" variant="primary" busy={busy}>{busy ? 'Creating account' : 'Create account'}</Button>
        <div className="gate__more">
          <Button variant="quiet" small className="btn--flush" icon="upload" onClick={() => setRestoring(true)}>Restore from an encrypted backup</Button>
          {onCancel && <Button variant="quiet" small className="btn--flush" icon="back" onClick={onCancel}>Back to log in</Button>}
        </div>
      </form>
      {restoring && <RestoreDialog newAccount onClose={() => setRestoring(false)} />}
    </GateFrame>
  );
}
