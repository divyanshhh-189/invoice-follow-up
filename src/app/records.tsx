import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { backupFolderName, backupStatus, hasRecovery, isUnlocked, listActivity, listInvoices, listItems, subscribe, todayLocal } from '../data';
import type { Activity, Attachment, BackupStatus, Business, Customer, FormDraft, Invoice, MessageTemplate, RepeatingInvoice } from '../data/types';

interface Records {
  status: 'loading' | 'ready' | 'error';
  invoices: Invoice[];
  activity: Activity[];
  backup: BackupStatus;
  /** Whether a recovery code is on. */
  recovery: boolean;
  /** The folder automatic backups go to. */
  folder?: string;
  customers: Customer[];
  templates: MessageTemplate[];
  business?: Business;
  repeats: RepeatingInvoice[];
  attachments: Attachment[];
  drafts: FormDraft[];
  /** Local calendar date; moves on at midnight. */
  today: string;
  reload: () => void;
}
const RecordsContext = createContext<Records | null>(null);

/** All records while unlocked. Refreshes by itself after any change made through the data API. */
export function useRecords(): Records {
  const value = useContext(RecordsContext);
  if (!value) throw new Error('RecordsProvider is missing');
  return value;
}

export function RecordsProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Omit<Records, 'today' | 'reload'>>({
    status: 'loading', invoices: [], activity: [], backup: { changed: false }, recovery: false, customers: [], templates: [], repeats: [], attachments: [], drafts: [],
  });
  const [today, setToday] = useState(() => todayLocal());

  const reload = useCallback(async () => {
    if (!isUnlocked()) return;
    try {
      const [invoices, activity, customers, templates, [business], repeats, attachments, drafts] = await Promise.all([
        listInvoices(), listActivity(), listItems('customer'), listItems('template'), listItems('business'), listItems('repeat'),
        listItems('attachment'), listItems('draft'),
      ]);
      setState({ status: 'ready', invoices, activity, backup: backupStatus(), recovery: hasRecovery(), folder: backupFolderName(), customers, templates, business, repeats, attachments, drafts });
    } catch {
      if (isUnlocked()) setState((s) => ({ ...s, status: 'error' }));
    }
  }, []);

  useEffect(() => { void reload(); return subscribe(() => void reload()); }, [reload]);
  useEffect(() => {
    const tick = () => setToday(todayLocal());
    const timer = window.setInterval(tick, 30_000);
    document.addEventListener('visibilitychange', tick);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, []);

  const value = useMemo(() => ({ ...state, today, reload: () => void reload() }), [state, today, reload]);
  return <RecordsContext.Provider value={value}>{children}</RecordsContext.Provider>;
}
