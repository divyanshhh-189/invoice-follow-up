import { useEffect, useRef } from 'react';
import { dropDraft, isUnlocked, saveDraft } from '../data';

const PAUSE_MS = 800;

/**
 * Keeps unsaved text, encrypted, while a form has any, so that it survives a lock or a closed tab.
 * Leaving the form in any other way drops it: by then it was saved or given up.
 */
export function useDraft(form: string, values: unknown, dirty: boolean) {
  const kept = useRef(false);
  const text = JSON.stringify(values);
  useEffect(() => {
    if (!dirty) {
      if (kept.current) { kept.current = false; void dropDraft(form).catch(() => undefined); }
      return;
    }
    const timer = window.setTimeout(() => {
      kept.current = true;
      // The form still holds the text, so a failure here loses nothing yet.
      void saveDraft(form, JSON.parse(text)).catch(() => undefined);
    }, PAUSE_MS);
    return () => window.clearTimeout(timer);
  }, [form, text, dirty]);
  useEffect(() => () => {
    if (isUnlocked()) void dropDraft(form).catch(() => undefined);
  }, [form]);
}
