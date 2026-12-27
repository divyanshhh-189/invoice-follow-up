import { useEffect } from 'react';

export const SHORTCUTS: { keys: string; does: string }[] = [
  { keys: 'N', does: 'Add an invoice' },
  { keys: '/', does: 'Search invoices' },
  { keys: '1 to 5', does: 'Open Overview, Invoices, Customers, Reports or Settings' },
  { keys: 'Ctrl or ⌘ + Z', does: 'Undo the last change, outside text fields' },
  { keys: '?', does: 'Show these shortcuts' },
];

/** `onKey` gets a single key, or "undo". Typing, open dialogs and other key combinations are left alone. */
export function useShortcuts(on: boolean, onKey: (key: string) => boolean) {
  useEffect(() => {
    if (!on) return;
    const listen = (event: KeyboardEvent) => {
      const at = event.target instanceof Element ? event.target : null;
      if (event.defaultPrevented || event.repeat || event.altKey || document.querySelector('dialog[open], [role=menu]')) return;
      if (at?.closest('input:not([type=checkbox], [type=radio]), textarea, select, [contenteditable]')) return;
      const command = event.ctrlKey || event.metaKey;
      const key = command ? (event.key.toLowerCase() === 'z' && !event.shiftKey ? 'undo' : '') : event.key.toLowerCase();
      if (key && onKey(key)) event.preventDefault();
    };
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, [on, onKey]);
}
