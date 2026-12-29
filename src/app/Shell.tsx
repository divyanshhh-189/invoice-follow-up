import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { createRepeats, lock, logOut, statusOf, suggestedFollowUp, undoToken } from '../data';
import { CustomersScreen } from '../features/customers';
import { InvoicesScreen } from '../features/invoices';
import { OverviewScreen } from '../features/overview';
import { ReportsScreen } from '../features/reports';
import { SettingsScreen } from '../features/settings';
import { Button, Dialog, ErrorState, Icon, Loading, useToast, type IconName } from '../ui';
import { useAutoBackup } from './folderBackup';
import { noteFollowUps, startAlerts } from './alerts';
import { Brand } from './GateFrame';
import { Leftovers } from './Leftovers';
import { useNav, type Target } from './nav';
import { useRecords } from './records';
import { ThemeSwitch } from './ThemeSwitch';
import { useAccounts } from './useAccounts';
import { useAutoLock } from './useAutoLock';
import { useFocusFallback } from './useFocusFallback';
import { useSettings } from './useSettings';
import { SHORTCUTS, useShortcuts } from './useShortcuts';
import { useUndo } from './useUndo';

const sections: { screen: Target['screen']; label: string; icon: IconName }[] = [
  { screen: 'overview', label: 'Overview', icon: 'overview' },
  { screen: 'invoices', label: 'Invoices', icon: 'invoices' },
  { screen: 'customers', label: 'Customers', icon: 'customers' },
  { screen: 'reports', label: 'Reports', icon: 'reports' },
  { screen: 'settings', label: 'Settings', icon: 'settings' },
];

export function Shell({ onIdleLock }: { onIdleLock: () => void }) {
  const { target, visit, go, setGuard, mayLeave } = useNav();
  const { current } = useAccounts();
  const { status, invoices, activity, today, reload } = useRecords();
  const { lockMinutes, shortcuts } = useSettings();
  const secondsLeft = useAutoLock(lockMinutes, onIdleLock);
  const toast = useToast();
  const takeBack = useUndo();
  const [helping, setHelping] = useState(false);
  useFocusFallback();
  useAutoBackup();
  const overdue = invoices.filter((i) => !i.archived && statusOf(i, today) === 'overdue').length;
  const add = () => go({ screen: 'invoices', entry: { view: 'new' } });
  const ready = status === 'ready';

  useEffect(startAlerts, []);
  useEffect(() => {
    if (ready) noteFollowUps(invoices.flatMap((invoice) => suggestedFollowUp(invoice, activity, today) ?? []));
  }, [ready, invoices, activity, today]);
  useEffect(() => {
    if (!ready) return;
    createRepeats(today).then((made) => {
      if (made) toast(`${made === 1 ? 'A draft was' : `${made} drafts were`} added from your repeating invoices`);
    }, () => toast('Drafts from your repeating invoices could not be added. They will be tried again.', { tone: 'error' }));
  }, [ready, today, toast]);

  const onKey = useCallback((key: string): boolean => {
    const section = sections[Number(key) - 1];
    if (section) go({ screen: section.screen } as Target);
    else if (key === 'n') go({ screen: 'invoices', entry: { view: 'new' } });
    else if (key === '/') {
      const search = document.querySelector<HTMLElement>('.inv-search input');
      if (search) search.focus();
      else go({ screen: 'invoices', entry: { view: 'list', search: true } });
    } else if (key === 'undo') void takeBack(undoToken());
    else if (key === '?') setHelping(true);
    else return false;
    return true;
  }, [go, takeBack]);
  useShortcuts(shortcuts && ready, onKey);

  return (
    <div className="shell">
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to content</a>
      <aside className="rail">
        <Brand />
        <Button variant="primary" icon="plus" className="rail__add" onClick={add}>Add invoice</Button>
        <nav className="rail__nav" aria-label="Main">
          {sections.map((s) => (
            <button key={s.screen} type="button" className="rail__link" aria-current={target.screen === s.screen ? 'page' : undefined} onClick={() => go({ screen: s.screen } as Target)}>
              <Icon name={s.icon} size={18} /><span>{s.label}</span>
              {s.screen === 'invoices' && overdue > 0 && <span className="rail__count num"><span aria-hidden="true">{overdue}</span><span className="sr-only">{overdue} overdue</span></span>}
            </button>
          ))}
        </nav>
        <div className="rail__foot">
          <ThemeSwitch />
          <Button icon="lock" className="rail__lock" onClick={() => lock()}>Lock now</Button>
          <div className="rail__account">
            <p className="small"><span className="muted">Logged in as</span><strong className="wrap">{current?.name}</strong></p>
            <Button icon="logout" variant="quiet" small className="btn--flush" onClick={() => void mayLeave().then((ok) => { if (ok) logOut(); })}>Log out</Button>
          </div>
        </div>
      </aside>
      <main id="main" className="sheet" tabIndex={-1}>
        {status === 'loading' && <Loading />}
        {status === 'error' && <ErrorState title="Your records could not be read" onRetry={reload}>They have not been changed. Try again, or lock the app and unlock it.</ErrorState>}
        {ready && <Leftovers />}
        {ready && (
          <div key={visit} className="sheet__screen">
            {target.screen === 'overview' && <OverviewScreen />}
            {target.screen === 'invoices' && <InvoicesScreen entry={target.entry ?? { view: 'list' }} onDirtyChange={setGuard} />}
            {target.screen === 'customers' && <CustomersScreen entry={target.entry} onDirtyChange={setGuard} />}
            {target.screen === 'reports' && <ReportsScreen />}
            {target.screen === 'settings' && <SettingsScreen />}
          </div>
        )}
      </main>
      {helping && (
        <Dialog title="Keyboard shortcuts" onClose={() => setHelping(false)} footer={<Button onClick={() => setHelping(false)}>Close</Button>}>
          <dl className="keys">{SHORTCUTS.map(({ keys, does }) => <div key={keys}><dt><kbd>{keys}</kbd></dt><dd>{does}</dd></div>)}</dl>
          <p className="small muted">You can turn these off in Settings.</p>
        </Dialog>
      )}
      {/* An open dialog hides and silences everything outside it, so the warning goes inside. */}
      {secondsLeft !== null && createPortal(
        <div className="lock-warning" role="alert">
          <Icon name="lock" /><span>Locking soon. Move the pointer or press a key to stay; an unsaved invoice or reminder is kept, encrypted, but other unsaved text is lost.</span>
          <span className="num" aria-hidden="true">{secondsLeft}s</span>
        </div>,
        document.querySelector('dialog[open]') ?? document.body,
      )}
    </div>
  );
}
