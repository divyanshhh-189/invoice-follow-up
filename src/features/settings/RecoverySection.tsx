import { useRef, useState, type FormEvent } from 'react';
import { messageOf } from '../../app/messageOf';
import { useRecords } from '../../app/records';
import { prepareRecovery, removeRecovery, WrongPassphraseError } from '../../data';
import { Button, Checkbox, Dialog, focusInvalid, Notice, PassphraseField, useConfirm, useToast } from '../../ui';

export function RecoverySection() {
  const { recovery } = useRecords();
  const confirm = useConfirm();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const remove = async () => {
    if (!(await confirm({
      title: 'Turn off the recovery code?', confirmLabel: 'Turn off', danger: true,
      body: 'Your code stops opening this account. Backups you already made still open with it.',
    }))) return;
    try { await removeRecovery(); toast('Recovery code turned off'); }
    catch (error) { toast(messageOf(error, 'The recovery code could not be turned off. Try again.'), { tone: 'error' }); }
  };
  return (
    <>
      <p className="small settings__business">{recovery ? <strong>On. Your code opens this account and the backups made since you turned it on.</strong> : 'Off. If you forget your passphrase, nobody can open your records.'}</p>
      <div className="row">
        <Button onClick={() => setOpen(true)}>{recovery ? 'Make a new code' : 'Make a recovery code'}</Button>
        {recovery && <Button variant="quiet" onClick={() => void remove()}>Turn off</Button>}
      </div>
      {open && <RecoveryDialog replacing={recovery} onClose={() => setOpen(false)} onDone={() => { setOpen(false); toast('Recovery code turned on. Save a new backup so the code opens that too.'); }} />}
    </>
  );
}

/** Asks for the passphrase, shows the code once, and turns it on only when the user says it is kept. */
function RecoveryDialog({ replacing, onClose, onDone }: { replacing: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [passphrase, setPassphrase] = useState('');
  const [ready, setReady] = useState<{ code: string; turnOn: () => Promise<void> }>();
  const [kept, setKept] = useState(false);
  const [error, setError] = useState('');
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  const make = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(''); setFailure('');
    try {
      setReady(await prepareRecovery(passphrase));
      setPassphrase('');
    } catch (problem) {
      if (problem instanceof WrongPassphraseError) { setError('This is not your current passphrase.'); focusInvalid(form.current); }
      else setFailure(messageOf(problem, 'The code could not be made. Try again.'));
    }
    setBusy(false);
  };
  const turnOn = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !ready) return;
    if (!kept) { setFailure('Tick the box once you have kept the code.'); return; }
    setBusy(true);
    try { await ready.turnOn(); onDone(); }
    catch (problem) { setFailure(messageOf(problem, 'The code was not turned on. Try again.')); setBusy(false); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(ready!.code); toast('Code copied'); }
    catch { toast('Your browser blocked copying. Write the code down instead.', { tone: 'error' }); }
  };

  if (ready) {
    return (
      <Dialog key="code" title="Keep this code safe" onClose={onClose} dismissable={false} footer={<>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="primary" type="submit" form="recovery-form" busy={busy}>Turn on</Button>
      </>}>
        <form id="recovery-form" className="stack" onSubmit={(e) => void turnOn(e)} noValidate>
          <p>It is shown only now. Write it on paper, or keep it in a password manager, away from this device.</p>
          <output className="settings__code num" aria-label="Recovery code">{ready.code}</output>
          <div><Button small icon="copy" onClick={() => void copy()}>Copy code</Button></div>
          <p className="small muted">Anyone who has this code and your device, or one of your backups, can read your records.</p>
          <Checkbox checked={kept} onChange={(e) => { setKept(e.target.checked); setFailure(''); }} label="I have kept the code somewhere safe." />
          {failure && <Notice tone="warn">{failure}</Notice>}
        </form>
      </Dialog>
    );
  }
  return (
    <Dialog key="ask" title={replacing ? 'Make a new recovery code' : 'Make a recovery code'} onClose={onClose} dismissable={!busy} footer={<>
      <Button onClick={onClose} disabled={busy}>Cancel</Button>
      <Button variant="primary" type="submit" form="recovery-form" busy={busy}>Show the code</Button>
    </>}>
      <form ref={form} id="recovery-form" className="stack" onSubmit={(e) => void make(e)} noValidate>
        {replacing && <p>The code you have now stops opening this account once you turn the new one on.</p>}
        <PassphraseField label="Current passphrase" autoComplete="current-password" value={passphrase} onChange={(e) => { setPassphrase(e.target.value); setError(''); }} error={error} />
        {failure && <Notice tone="warn">{failure}</Notice>}
      </form>
    </Dialog>
  );
}
