import { useEffect } from 'react';

/**
 * When the control in use disappears, such as "Mark paid" once the invoice is paid, the browser drops the focus
 * and a keyboard or screen reader user is sent back to the top of the page. This moves it to the screen's heading.
 */
export function useFocusFallback() {
  useEffect(() => {
    let last: EventTarget | null = null;
    const remember = (e: FocusEvent) => { last = e.target; };
    const observer = new MutationObserver(() => {
      if (!(last instanceof Element) || last.isConnected || document.activeElement !== document.body) return;
      if (document.querySelector('dialog[open]')) return;
      last = null;
      document.querySelector<HTMLElement>('#main h1')?.focus({ preventScroll: true });
    });
    document.addEventListener('focusin', remember);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => { document.removeEventListener('focusin', remember); observer.disconnect(); };
  }, []);
}
