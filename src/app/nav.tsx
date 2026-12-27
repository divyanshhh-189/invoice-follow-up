import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { CustomersEntry } from '../features/customers';
import type { InvoicesEntry } from '../features/invoices';
import { useConfirm } from '../ui';

export type Target =
  | { screen: 'overview' }
  | { screen: 'invoices'; entry?: InvoicesEntry }
  | { screen: 'customers'; entry?: CustomersEntry }
  | { screen: 'reports' }
  | { screen: 'settings' };

/**
 * One entry of the browser history. `undo` is set for a step inside a screen, such as list to detail,
 * and works only while that same visit is on screen. Otherwise the step's target is opened afresh.
 */
type Step = { target: Target; visit: number; undo?: () => void };

interface Nav {
  target: Target;
  /** Increases on every navigation; the shell uses it as a key so each visit starts fresh. */
  visit: number;
  go: (to: Target) => void;
  /**
   * Call when a screen opens something inside itself, so the browser's Back
   * button closes that instead of leaving the screen. `undo` runs on Back.
   * `target` reopens the same thing if the user leaves the screen and comes back.
   */
  pushInner: (undo: () => void, target: Target) => void;
  /** Call when the open view turns into another, such as a new invoice into its saved detail. */
  replaceTarget: (target: Target) => void;
  /** The same as the browser's Back button. Use it for in-app back controls after `pushInner`. */
  back: () => void;
  /** True while the screen has unsaved edits: leaving it then asks first. */
  setGuard: (unsaved: boolean) => void;
  /** Asks about unsaved edits, if there are any. Check it before opening something with `pushInner`. */
  mayLeave: () => Promise<boolean>;
}
const NavContext = createContext<Nav | null>(null);

export function useNav(): Nav {
  const nav = useContext(NavContext);
  if (!nav) throw new Error('NavProvider is missing');
  return nav;
}

const SECTIONS: readonly string[] = ['invoices', 'customers', 'reports', 'settings'];

const fromHash = (): Target => {
  const name = window.location.hash.slice(2);
  return SECTIONS.includes(name) ? { screen: name } as Target : { screen: 'overview' };
};

/**
 * The address and browser history hold only a section name and a step number.
 * Which invoice is open stays in memory, so it is gone on lock or reload.
 */
const hashOf = (t: Target) => `#/${t.screen}`;

export function NavProvider({ children }: { children: ReactNode }) {
  const confirm = useConfirm();
  const steps = useRef<Step[]>([]);
  const at = useRef(0);
  const guard = useRef(false);
  /** Set while we move the browser history ourselves; the next popstate is ours to swallow. */
  const swallow = useRef<(() => void) | null>(null);
  const visits = useRef(0);
  const [state, setState] = useState(() => ({ target: fromHash(), visit: 0 }));

  /** Opens the current step's target as a new visit. */
  const show = useCallback(() => {
    const step = steps.current[at.current];
    if (!step) return;
    guard.current = false;
    step.visit = ++visits.current;
    step.undo = undefined;
    setState({ target: step.target, visit: step.visit });
    window.scrollTo(0, 0);
  }, []);

  const mayLeave = useCallback(async () => {
    if (!guard.current) return true;
    const ok = await confirm({
      title: 'Leave without saving?',
      body: 'The changes on this screen have not been saved.',
      confirmLabel: 'Discard changes', cancelLabel: 'Keep editing', danger: true,
    });
    if (ok) guard.current = false;
    return ok;
  }, [confirm]);

  const push = useCallback((target: Target, undo?: () => void) => {
    at.current += 1;
    steps.current = [...steps.current.slice(0, at.current), { target, undo, visit: visits.current }];
    window.history.pushState({ step: at.current }, '', hashOf(target));
  }, []);

  const go = useCallback(async (to: Target) => {
    if (!(await mayLeave())) return;
    push(to);
    show();
  }, [mayLeave, push, show]);

  const pushInner = useCallback((undo: () => void, target: Target) => push(target, undo), [push]);
  const replaceTarget = useCallback((target: Target) => {
    const step = steps.current[at.current];
    if (step) step.target = target;
  }, []);

  const back = useCallback(() => window.history.back(), []);
  const setGuard = useCallback((on: boolean) => { guard.current = on; }, []);

  useEffect(() => {
    steps.current = [{ target: fromHash(), visit: visits.current }];
    at.current = 0;
    window.history.replaceState({ step: 0 }, '', hashOf(fromHash()));

    const silentGo = (delta: number) => new Promise<void>((resolve) => {
      if (delta === 0) { resolve(); return; }
      swallow.current = resolve;
      window.history.go(delta);
    });

    const onPop = async (e: PopStateEvent) => {
      if (swallow.current) { swallow.current(); swallow.current = null; return; }
      const from = at.current;
      const step = (e.state as { step?: number } | null)?.step;
      if (step === undefined || !steps.current[step]) {
        // An entry from before a reload or lock: only its section name is known.
        steps.current = [{ target: fromHash(), visit: 0 }];
        at.current = 0;
        window.history.replaceState({ step: 0 }, '');
        show();
        return;
      }
      if (guard.current) {
        await silentGo(from - step);
        if (!(await mayLeave())) return;
        await silentGo(step - from);
      }
      const left = steps.current[from];
      const landed = steps.current[step];
      at.current = step;
      if (step === from - 1 && left?.undo && left.visit === visits.current && landed?.visit === visits.current) left.undo();
      else show();
    };
    const onUnload = (e: BeforeUnloadEvent) => { if (guard.current) e.preventDefault(); };
    window.addEventListener('popstate', onPop);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [mayLeave, show]);

  const value = useMemo(() => ({ ...state, go, pushInner, replaceTarget, back, setGuard, mayLeave }), [state, go, pushInner, replaceTarget, back, setGuard, mayLeave]);
  return <NavContext.Provider value={value}>{children}</NavContext.Provider>;
}
