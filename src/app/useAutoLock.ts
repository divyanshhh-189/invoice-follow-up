import { useEffect, useState } from 'react';
import { lock } from '../data';

const WARN_SECONDS = 30;
const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;

/**
 * Locks this tab after `minutes` without activity.
 * Compares clock times instead of counting, so waking a sleeping computer locks at once.
 * Returns the seconds left once the lock is close, otherwise null.
 */
export function useAutoLock(minutes: number, onLock: () => void): number | null {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const limit = minutes * 60_000;
    let last = Date.now();
    const check = () => {
      const remaining = last + limit - Date.now();
      if (remaining <= 0) { onLock(); lock({ thisTabOnly: true }); return false; }
      const seconds = Math.ceil(remaining / 1000);
      setLeft(seconds <= Math.min(WARN_SECONDS, minutes * 30) ? seconds : null);
      return true;
    };
    const active = () => {
      if (Date.now() - last < 500) return;
      if (check()) { last = Date.now(); setLeft(null); }
    };
    const timer = window.setInterval(check, 1000);
    events.forEach((e) => window.addEventListener(e, active, { passive: true, capture: true }));
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(timer);
      events.forEach((e) => window.removeEventListener(e, active, { capture: true }));
      document.removeEventListener('visibilitychange', check);
    };
  }, [minutes, onLock]);
  return left;
}
