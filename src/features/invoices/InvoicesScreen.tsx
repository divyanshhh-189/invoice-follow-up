import { useCallback, useEffect, useRef, useState } from 'react';
import { useNav, type Target } from '../../app/nav';
import { useRecords } from '../../app/records';
import type { Invoice } from '../../data';
import { Button, EmptyState, ErrorState, Loading, PageHeader, useToast } from '../../ui';
import { ImportScreen } from '../import/ImportScreen';
import { PrintInvoice } from '../print/PrintInvoice';
import { ReminderComposer } from '../reminders/ReminderComposer';
import { reminderQueue } from '../reminders/queue';
import { InvoiceDetail } from './InvoiceDetail';
import { InvoiceForm } from './InvoiceForm';
import { InvoiceList } from './InvoiceList';
import { Repeats } from './Repeats';
import { INITIAL_LIST, type ListFilter, type ListState } from './listModel';
import './invoices.css';

export type InvoicesEntry =
  /** `search` puts the cursor in the search field. */
  | { view: 'list'; filter?: ListFilter; search?: true }
  | { view: 'new'; customerName?: string; resume?: unknown }
  | { view: 'detail'; id: string }
  /** `resume` is unsaved text kept from before a lock. */
  | { view: 'edit' | 'compose'; id: string; resume?: unknown };

export interface InvoicesScreenProps {
  entry?: InvoicesEntry;
  /** True while a form or message holds edits that leaving would lose. */
  onDirtyChange: (dirty: boolean) => void;
}

type View =
  | { name: 'list' }
  | { name: 'form'; id?: string; customerName?: string; resume?: unknown }
  | { name: 'import' }
  | { name: 'repeats' }
  | { name: 'detail' | 'print'; id: string }
  | { name: 'compose'; id: string; resume?: unknown }
  /** Reminders for several invoices. `at` is the one on screen. */
  | { name: 'queue'; ids: string[]; at: number };

function firstView(entry: InvoicesEntry): View {
  switch (entry.view) {
    case 'list': return { name: 'list' };
    case 'new': return { name: 'form', customerName: entry.customerName, resume: entry.resume };
    case 'edit': return { name: 'form', id: entry.id, resume: entry.resume };
    case 'compose': return { name: 'compose', id: entry.id, resume: entry.resume };
    case 'detail': return { name: 'detail', id: entry.id };
  }
}

/** Where to land if the user leaves Invoices from this view and comes back. Edits and drafts reopen on the invoice. */
function reopens(view: View): Target {
  if (view.name === 'list' || view.name === 'import' || view.name === 'repeats' || view.name === 'queue') return { screen: 'invoices' };
  return { screen: 'invoices', entry: view.id ? { view: 'detail', id: view.id } : { view: 'new' } };
}

/** Holds which invoice is open. This stays in memory: it never reaches the address or browser history. */
export function InvoicesScreen({ entry = { view: 'list' }, onDirtyChange }: InvoicesScreenProps) {
  const { status, invoices, activity, business, today, reload } = useRecords();
  const { pushInner, replaceTarget, back, mayLeave } = useNav();
  const toast = useToast();
  const [stack, setStack] = useState<View[]>(() => [firstView(entry)]);
  const [list, setList] = useState<ListState>(() => ({
    ...INITIAL_LIST,
    filter: (entry.view === 'list' && entry.filter) || INITIAL_LIST.filter,
  }));
  /** The invoice just saved, shown until the refreshed records include it. */
  const [saved, setSaved] = useState<Invoice>();
  /** Name for the sign-off on reminders. Kept until the app locks or the user leaves Invoices. */
  const [senderName, setSenderName] = useState(business?.name ?? '');
  /** The row to return focus to when the list comes back. */
  const lastOpened = useRef<string>(undefined);

  const view = stack[stack.length - 1] ?? { name: 'list' };

  const open = useCallback(async (next: View) => {
    if (!(await mayLeave())) return;
    if ('id' in next) lastOpened.current = next.id;
    setStack((all) => [...all, next]);
    pushInner(() => setStack((all) => all.slice(0, -1)), reopens(next));
  }, [mayLeave, pushInner]);

  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);
  useEffect(() => {
    if (view.name !== 'list') window.scrollTo(0, 0);
  }, [view]);

  const remind = (picked: string[]) => {
    const ids = reminderQueue(invoices, picked, today);
    if (ids.length === 0) { toast('None of those can be reminded. Paid invoices and drafts are left out.', { tone: 'error' }); return; }
    const left = picked.length - ids.length;
    if (left > 0) toast(`${left} left out, because a paid invoice or a draft needs no reminder`);
    void open({ name: 'queue', ids, at: 0 });
  };
  /** Moves on, asking first if the wording on screen would be lost. */
  const nextInQueue = async () => {
    if (view.name !== 'queue') return;
    if (view.at + 1 >= view.ids.length) { back(); return; }
    if (!(await mayLeave())) return;
    onDirtyChange(false);
    setStack((all) => [...all.slice(0, -1), { ...view, at: view.at + 1 }]);
  };

  const onSaved = (invoice: Invoice, created: boolean) => {
    // The leave guard must be off before the browser history moves.
    onDirtyChange(false);
    setSaved(invoice);
    lastOpened.current = invoice.id;
    if (created) {
      const detail: View = { name: 'detail', id: invoice.id };
      setStack((all) => [...all.slice(0, -1), detail]);
      replaceTarget(reopens(detail));
    } else back();
  };

  if (status === 'loading') return <Loading label="Opening your invoices" />;
  if (status === 'error' && invoices.length === 0) {
    return <ErrorState title="Your invoices could not be read" onRetry={reload}>Nothing has been changed or deleted.</ErrorState>;
  }

  const find = (id?: string) => invoices.find((i) => i.id === id) ?? (saved && saved.id === id ? saved : undefined);
  const key = `${stack.length}-${view.name}${view.name === 'queue' ? `-${view.at}` : ''}`;

  if (view.name === 'list') {
    return (
      <div className="inv-view" key={key}>
        <InvoiceList
          invoices={invoices} activity={activity} today={today}
          state={list} onStateChange={setList}
          focusId={lastOpened.current}
          onAdd={() => open({ name: 'form' })}
          startInSearch={entry.view === 'list' && entry.search}
          onRepeats={() => open({ name: 'repeats' })}
          onImport={() => open({ name: 'import' })}
          onOpen={(id) => open({ name: 'detail', id })}
          onEdit={(id) => open({ name: 'form', id })}
          onCompose={(id) => open({ name: 'compose', id })}
          onRemind={remind}
        />
      </div>
    );
  }

  if (view.name === 'import') {
    return (
      <div className="inv-view" key={key}>
        <ImportScreen invoices={invoices} today={today} onBack={back} onDone={back} onDirtyChange={onDirtyChange} />
      </div>
    );
  }

  if (view.name === 'repeats') return <div className="inv-view" key={key}><Repeats onBack={back} /></div>;

  const invoice = view.name === 'queue' ? find(view.ids[view.at]) : 'id' in view ? find(view.id) : undefined;
  if (view.name !== 'form' || view.id) {
    if (!invoice) {
      return (
        <>
          <PageHeader title="Invoice not found" back={{ label: 'Back', onClick: back }} />
          <EmptyState title="This invoice is no longer here" action={<Button onClick={back}>Go back</Button>}>
            It may have been deleted in another tab.
          </EmptyState>
        </>
      );
    }
  }

  return (
    <div className="inv-view" key={key}>
      {view.name === 'form' && (
        <InvoiceForm
          existing={invoice} customerName={view.customerName} resume={view.resume} invoices={invoices} today={today}
          onCancel={back} onSaved={onSaved} onDirtyChange={onDirtyChange}
        />
      )}
      {view.name === 'detail' && invoice && (
        <InvoiceDetail
          invoice={invoice} activity={activity} today={today}
          onBack={back}
          onEdit={() => open({ name: 'form', id: invoice.id })}
          onCompose={() => open({ name: 'compose', id: invoice.id })}
          onPrint={() => open({ name: 'print', id: invoice.id })}
          onDirtyChange={onDirtyChange}
        />
      )}
      {view.name === 'print' && invoice && <PrintInvoice invoice={invoice} onBack={back} />}
      {(view.name === 'compose' || view.name === 'queue') && invoice && (
        <ReminderComposer
          invoice={invoice} activity={activity} today={today} resume={view.name === 'compose' ? view.resume : undefined}
          senderName={senderName} onSenderNameChange={setSenderName}
          onBack={back} onDirtyChange={onDirtyChange}
          queue={view.name === 'queue' ? { position: view.at + 1, total: view.ids.length, onNext: () => void nextInQueue() } : undefined}
        />
      )}
    </div>
  );
}
