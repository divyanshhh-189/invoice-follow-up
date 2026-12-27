import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, IconButton } from './controls';
import { Icon, type IconName } from './Icon';

/** Modal dialog on the native element, which traps focus and returns it on close. */
export function Dialog({ title, onClose, children, footer, wide, dismissable = true }: { title: string; onClose: () => void; children?: ReactNode; footer?: ReactNode; wide?: boolean; dismissable?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const opener = document.activeElement;
    if (!el.open) el.showModal();
    // Start in the first field; without one, on the safe first button of the footer.
    (el.querySelector<HTMLElement>('.dialog__body :is(input, select, textarea)') ?? el.querySelector<HTMLElement>('.dialog__foot button'))?.focus();
    return () => {
      el.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  return (
    <dialog ref={ref} className={wide ? 'dialog dialog--wide' : 'dialog'} aria-labelledby={id}
      onCancel={(e) => { e.preventDefault(); if (dismissable) onClose(); }}
      onMouseDown={(e) => { if (dismissable && e.target === ref.current) onClose(); }}>
      <div>
        <div className="dialog__head"><h2 id={id}>{title}</h2>{dismissable && <IconButton label="Close" icon="close" onClick={onClose} />}</div>
        <div className="dialog__body">{children}</div>
        {footer && <div className="dialog__foot">{footer}</div>}
      </div>
    </dialog>
  );
}

export interface ConfirmOptions { title: string; body?: ReactNode; confirmLabel: string; cancelLabel?: string; danger?: boolean; }
interface ToastOptions { tone?: 'ok' | 'error'; action?: { label: string; onClick: () => void }; }
interface Overlays { confirm: (o: ConfirmOptions) => Promise<boolean>; toast: (text: string, o?: ToastOptions) => void; }
const OverlayContext = createContext<Overlays | null>(null);

function useOverlays() {
  const value = useContext(OverlayContext);
  if (!value) throw new Error('OverlayProvider is missing');
  return value;
}
/** `if (await confirm({ title, confirmLabel, danger: true })) …` */
export const useConfirm = () => useOverlays().confirm;
/** `toast('Invoice saved')`. Never put invoice or customer details in a toast you would not want read aloud. */
export const useToast = () => useOverlays().toast;

interface ToastItem extends ToastOptions { id: number; text: string; }

export function OverlayProvider({ children }: { children: ReactNode }) {
  const [asking, setAsking] = useState<(ConfirmOptions & { resolve: (ok: boolean) => void }) | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const next = useRef(0);

  const confirm = useCallback((o: ConfirmOptions) => new Promise<boolean>((resolve) => setAsking({ ...o, resolve })), []);
  const dismiss = useCallback((id: number) => setToasts((all) => all.filter((t) => t.id !== id)), []);
  const toast = useCallback((text: string, o: ToastOptions = {}) => {
    const id = ++next.current;
    // Only the newest change can be undone, so an older offer goes.
    setToasts((all) => [...(o.action ? all.filter((t) => !t.action) : all).slice(-2), { id, text, ...o }]);
    window.setTimeout(() => dismiss(id), o.action || o.tone === 'error' ? 9000 : 4500);
  }, [dismiss]);
  const value = useMemo(() => ({ confirm, toast }), [confirm, toast]);
  const answer = (ok: boolean) => { asking?.resolve(ok); setAsking(null); };

  return (
    <OverlayContext.Provider value={value}>
      {children}
      {asking && (
        <Dialog title={asking.title} onClose={() => answer(false)} footer={<>
          <Button onClick={() => answer(false)}>{asking.cancelLabel ?? 'Cancel'}</Button>
          <Button variant={asking.danger ? 'danger' : 'primary'} onClick={() => answer(true)}>{asking.confirmLabel}</Button>
        </>}>{asking.body}</Dialog>
      )}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast--${t.tone ?? 'ok'}`}>
            <Icon name={t.tone === 'error' ? 'warn' : 'check'} /><span>{t.text}</span>
            {t.action && <Button variant="quiet" onClick={() => { t.action?.onClick(); dismiss(t.id); }}>{t.action.label}</Button>}
          </div>
        ))}
      </div>
    </OverlayContext.Provider>
  );
}

export interface MenuItem { label: string; icon?: IconName; danger?: boolean; disabled?: boolean; onSelect: () => void; }

export function Menu({ label, items, align = 'end', trigger }: { label: string; items: MenuItem[]; align?: 'start' | 'end'; trigger?: { text: string; icon?: IconName } }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();

  // On a narrow screen the trigger can sit near either edge, so slide the menu back into view.
  useLayoutEffect(() => {
    const el = list.current;
    if (!open || !el) return;
    const margin = 8;
    const { left, right } = el.getBoundingClientRect();
    const shift = left < margin ? margin - left : Math.min(0, document.documentElement.clientWidth - margin - right);
    if (shift) el.style.translate = `${shift}px 0`;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLButtonElement>('[role=menuitem]:not(:disabled)')?.focus();
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  const close = () => { setOpen(false); button.current?.focus(); };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return;
    const all = [...(root.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]:not(:disabled)') ?? [])];
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1 + all.length, Home: 0, End: all.length - 1 }[e.key];
    if (to !== undefined && all.length) { e.preventDefault(); all[to % all.length]?.focus(); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    if (e.key === 'Tab') setOpen(false);
  };
  const shared = { ref: button, 'aria-haspopup': 'menu' as const, 'aria-expanded': open, 'aria-controls': open ? id : undefined, onClick: () => setOpen(!open) };

  return (
    <div ref={root} className={`menu menu--${align}`} onKeyDown={onKeyDown}>
      {trigger ? <Button {...shared} icon={trigger.icon}>{trigger.text}<Icon name="down" /></Button> : <IconButton {...shared} label={label} icon="more" />}
      {open && (
        <div ref={list} className="menu__list" role="menu" id={id} aria-label={label}>
          {items.map((item) => (
            <button key={item.label} type="button" role="menuitem" tabIndex={-1} disabled={item.disabled}
              className={item.danger ? 'menu__item menu__item--danger' : 'menu__item'}
              onClick={() => { close(); item.onSelect(); }}>
              {item.icon && <Icon name={item.icon} />}{item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
