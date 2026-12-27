import { useCallback, useEffect, useRef, useState } from 'react';
import { currentAccountId, isUnlocked, subscribe, vaultExists } from '../data';
import { ErrorState, Loading, OverlayProvider } from '../ui';
import './app.css';
import { ErrorBoundary } from './ErrorBoundary';
import { CreateAccount } from './CreateAccount';
import { Gate } from './Gate';
import type { Left } from './Login';
import { messageOf } from './messageOf';
import { NavProvider } from './nav';
import { RecordsProvider } from './records';
import { Shell } from './Shell';
import { applyTheme } from './theme';

type Phase = 'checking' | 'first-run' | 'locked' | 'open' | 'failed';

export function App() {
  const [phase, setPhase] = useState<Phase>('checking');
  const [problem, setProblem] = useState('');
  const [left, setLeft] = useState<Left | null>(null);
  const opened = useRef<string>(undefined);
  const idle = useRef(false);

  const check = useCallback(async () => {
    if (isUnlocked()) { setPhase('open'); return; }
    // Leave the records off screen before the slower storage check.
    setPhase((p) => (p === 'open' ? 'locked' : p));
    try {
      const next = (await vaultExists()) ? 'locked' : 'first-run';
      if (!isUnlocked()) setPhase(next);
    } catch (error) {
      if (isUnlocked()) return;
      setProblem(messageOf(error, 'This browser did not let the app open its local storage. Private windows and strict cookie settings can cause this.'));
      setPhase('failed');
    }
  }, []);

  useEffect(() => {
    void check();
    return subscribe((event) => {
      applyTheme();
      if (event.type === 'unlock') { opened.current = currentAccountId(); idle.current = false; }
      if (event.type === 'lock') {
        setLeft(event.loggedOut ? { how: 'logged-out' } : { how: idle.current ? 'idle' : 'locked', account: opened.current });
      }
      if (event.type === 'lock' || event.type === 'unlock' || event.type === 'accounts') void check();
    });
  }, [check]);

  const onIdleLock = useCallback(() => { idle.current = true; }, []);

  return (
    <ErrorBoundary>
      {/* Keyed by phase, so locking also removes any open dialog or message. */}
      <OverlayProvider key={phase}>
        {phase === 'checking' && <div className="gate"><Loading label="Checking this device" /></div>}
        {phase === 'failed' && (
          <div className="gate"><main className="gate__sheet gate__sheet--single">
            <ErrorState title="Local storage is not available" onRetry={() => void check()}>{problem}</ErrorState>
          </main></div>
        )}
        {phase === 'first-run' && <CreateAccount />}
        {phase === 'locked' && <Gate left={left} />}
        {phase === 'open' && <NavProvider><RecordsProvider><Shell onIdleLock={onIdleLock} /></RecordsProvider></NavProvider>}
      </OverlayProvider>
    </ErrorBoundary>
  );
}
