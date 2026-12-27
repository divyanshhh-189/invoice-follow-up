import { useState } from 'react';
import { runPrivacyCheck, type PrivacyCheckResult } from '../../data';
import { Button, formatDateTime, Icon, Notice } from '../../ui';

const words = { pass: 'Passed', warn: 'Note', fail: 'Failed' } as const;

export function PrivacyCheck() {
  const [result, setResult] = useState<PrivacyCheckResult | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const run = async () => {
    setState('busy');
    try { setResult(await runPrivacyCheck()); setState('idle'); } catch { setState('failed'); }
  };
  return (
    <div className="stack">
      <div><Button busy={state === 'busy'} onClick={() => void run()}>{result ? 'Run the check again' : 'Run privacy check'}</Button></div>
      <div role="status" className="stack">
        {state === 'failed' && <Notice tone="warn">The check could not finish. Reload the app and run it again.</Notice>}
        {result && <>
          <p><strong>{result.ok ? 'No remote data endpoints are configured.' : 'The check found a problem.'}</strong>{' '}
            <span className="muted small">Checked {formatDateTime(result.checkedAt)}</span></p>
          {result.remoteEndpoints.length > 0 && <Notice tone="warn" title="Remote addresses found"><ul>{result.remoteEndpoints.map((e) => <li key={e}>{e}</li>)}</ul></Notice>}
          <ul className="checks">
            {result.checks.map((c) => (
              <li key={c.id} className={`checks__item checks__item--${c.status}`}>
                <Icon name={c.status === 'pass' ? 'check' : 'warn'} />
                <div><strong>{c.label}</strong> <span className="small">{words[c.status]}</span><p className="muted small">{c.detail}</p></div>
              </li>
            ))}
          </ul>
        </>}
      </div>
    </div>
  );
}
