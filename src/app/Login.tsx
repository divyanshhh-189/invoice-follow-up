import { useEffect, useRef, useState, type FormEvent } from 'react';
import { accountHasRecovery, lastUsed, unlock, WrongPassphraseError } from '../data';
import { Button, formatDateTime, Icon, Loading, PassphraseField } from '../ui';
import { DeleteDialog } from './DeleteDialog';
import { GateFrame } from './GateFrame';
import { messageOf } from './messageOf';
import { RecoverDialog } from './RecoverDialog';
import { useAccounts } from './useAccounts';

/** How this tab last left an account. Kept in memory only. */
export interface Left { how: 'locked' | 'idle' | 'logged-out'; account?: string; }

export function Login({ left, onCreate }: { left: Left | null; onCreate: () => void }) {
  const { accounts } = useAccounts();
  const [picked, setPicked] = useState<string>();
  const [choosing, setChoosing] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [recovering, setRecovering] = useState(false);
  /** Whether the account shown has a recovery code. Unknown until looked up. */
  const [hasCode, setHasCode] = useState<boolean>();
  const field = useRef<HTMLInputElement>(null);

  // A locked account stays in front, so that coming back takes only the passphrase.
  const held = choosing ? undefined : accounts?.find(({ id }) => id === left?.account);
  const account = held ?? accounts?.find(({ id }) => id === picked) ?? lastUsed(accounts ?? []);
  const accountId = account?.id;
  useEffect(() => {
    setHasCode(undefined);
    if (!forgot || !accountId) return;
    let current = true;
    accountHasRecovery(accountId).then((has) => { if (current) setHasCode(has); }, () => { if (current) setHasCode(false); });
    return () => { current = false; };
  }, [forgot, accountId]);

  if (!accounts) return <GateFrame><Loading label="Reading accounts" /></GateFrame>;

  const pick = (id: string) => { setPicked(id); setPassphrase(''); setError(''); setForgot(false); };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!passphrase) { setError('Enter your passphrase.'); field.current?.focus(); return; }
    setBusy(true);
    setError('');
    try {
      await unlock(passphrase, account?.id);
    } catch (problem) {
      setBusy(false);
      setError(problem instanceof WrongPassphraseError
        ? 'That passphrase does not open this account. Check capital letters and spaces.'
        : messageOf(problem, 'The account could not be opened. Reload the page and try again.'));
      field.current?.select();
    }
  };

  return (
    <GateFrame>
      <form className="stack" onSubmit={submit} noValidate>
        <div>
          <h1 className="gate__title">{held && <Icon name="lock" size={22} />}{held ? 'Locked' : 'Log in'}</h1>
          <p className="muted">
            {held && left?.how === 'idle' && 'Locked after a while without activity. '}
            {left?.how === 'logged-out' && 'You are logged out. '}
            {held ? 'Your records stay encrypted until you enter your passphrase.' : 'Each account on this device is encrypted with its own passphrase.'}
          </p>
        </div>
        {held || accounts.length === 1
          ? <p className="gate__who"><span className="muted small">Account</span><strong>{account?.name}</strong></p>
          : (
            <fieldset className="accounts" disabled={busy}>
              <legend className="field__label">Account</legend>
              {accounts.map(({ id, name, lastLoginAt }) => (
                <label key={id} className="accounts__item">
                  <input type="radio" name="account" value={id} checked={id === account?.id} onChange={() => pick(id)} />
                  <span><strong>{name}</strong>{lastLoginAt && <span className="muted small">Last login {formatDateTime(lastLoginAt)}</span>}</span>
                </label>
              ))}
            </fieldset>
          )}
        {/* Tells password managers which account the passphrase belongs to. */}
        <input type="text" autoComplete="username" value={account?.name ?? ''} readOnly hidden />
        <PassphraseField ref={field} label="Passphrase" autoComplete="current-password" autoFocus value={passphrase} onChange={(e) => setPassphrase(e.target.value)} error={error} />
        <Button type="submit" variant="primary" busy={busy}>{busy ? 'Logging in' : 'Log in'}</Button>
        <div className="gate__more">
          <Button variant="quiet" small className="btn--flush" aria-expanded={forgot} onClick={() => setForgot(!forgot)}>Forgot your passphrase?</Button>
          {held && accounts.length > 1
            ? <Button variant="quiet" small className="btn--flush" onClick={() => { setChoosing(true); setPassphrase(''); setError(''); setForgot(false); }}>Use another account</Button>
            : <Button variant="quiet" small className="btn--flush" icon="plus" onClick={onCreate}>Create account</Button>}
        </div>
        {forgot && account && (
          <div className="stack small gate__forgot">
            {hasCode ? <>
              <p>This account has a recovery code. Use it to choose a new passphrase.</p>
              <div><Button small onClick={() => setRecovering(true)}>Use your recovery code</Button></div>
            </> : hasCode === false && <p>It is not stored anywhere, and this account has no recovery code, so it cannot be reset. Backups made with it need it too.</p>}
            <p>If you have a backup and know its passphrase or recovery code, choose <em>Create account</em> and restore the backup there. If not, you can delete this account and start again.</p>
            <div><Button variant="danger" small icon="trash" onClick={() => setDeleting(true)}>Delete this account</Button></div>
          </div>
        )}
      </form>
      {recovering && account && <RecoverDialog account={account} onClose={() => setRecovering(false)} />}
      {deleting && account && <DeleteDialog account={account} onClose={() => setDeleting(false)} />}
    </GateFrame>
  );
}
