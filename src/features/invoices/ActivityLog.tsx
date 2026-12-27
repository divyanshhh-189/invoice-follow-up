import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  addActivity, addDays, formatDate, localDateOf, saveInvoice, statusOf,
  type Activity, type ActivityKind, type Invoice, type UserActivityKind,
} from '../../data';
import { Button, SelectField, TextAreaField, TextField, focusInvalid, formatDateTime } from '../../ui';
import { useRun } from './useRun';

/** Honest names: a prepared reminder is not a sent one. */
const KIND_LABELS: Record<ActivityKind, string> = {
  created: 'Added',
  edited: 'Edited',
  status: 'Status changed',
  call: 'Call',
  reply: 'Reply from customer',
  promise: 'Promise to pay',
  note: 'Note',
  'reminder-prepared': 'Reminder prepared, not sent by this app',
  'contact-recorded': 'Message sent, recorded by you',
  payment: 'Payment',
  archived: 'Archive',
};

const ENTRY_KINDS: { value: UserActivityKind; label: string }[] = [
  { value: 'call', label: 'Call' },
  { value: 'reply', label: 'Reply from customer' },
  { value: 'promise', label: 'Promise to pay' },
  { value: 'contact-recorded', label: 'Message I sent' },
  { value: 'note', label: 'Other note' },
];

const DEFAULT_TEXT: Partial<Record<UserActivityKind, string>> = {
  call: 'Spoke by phone.',
  reply: 'Customer replied.',
  promise: 'Customer promised to pay.',
  'contact-recorded': 'Sent a message.',
};

/** Midday, so the entry keeps its calendar date whatever the time zone does later. */
function timestampFor(date: string): string {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
  return new Date(y, m - 1, d, 12).toISOString();
}

interface FormProps {
  invoice: Invoice;
  today: string;
  /** True while a typed note would be lost by leaving. */
  onDirtyChange: (dirty: boolean) => void;
}

export function ActivityLog({ activity, ...form }: FormProps & { activity: Activity[] }) {
  const newestFirst = [...activity].reverse();
  return (
    <section className="inv-log" aria-labelledby="activity-title">
      <h2 id="activity-title">Activity</h2>
      <ActivityForm {...form} />
      {newestFirst.length === 0 ? <p className="muted">Nothing recorded yet.</p> : (
        <ol className="inv-log__list" aria-label="Activity, newest first">
          {newestFirst.map((entry) => (
            <li key={entry.id} className={`inv-entry inv-entry--${entry.kind}`}>
              <time className="inv-entry__when num" dateTime={entry.at} title={formatDateTime(entry.at)}>{formatDate(localDateOf(entry.at))}</time>
              <div>
                <p className="inv-entry__kind">{KIND_LABELS[entry.kind]}</p>
                {entry.text && entry.text !== 'Invoice added' && <p className="inv-entry__text">{entry.text}</p>}
                {entry.promisedFor && <p className="small muted num">Promised for {formatDate(entry.promisedFor)}</p>}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function ActivityForm({ invoice, today, onDirtyChange }: FormProps) {
  const run = useRun();
  const [open, setOpen] = useState(false);
  /** Once the form has been closed, its button takes the focus back. */
  const [closed, setClosed] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const [kind, setKind] = useState<UserActivityKind>('call');
  const [text, setText] = useState('');
  const [date, setDate] = useState(today);
  const [next, setNext] = useState('');
  const [errors, setErrors] = useState<{ text?: string; date?: string; next?: string }>({});
  const [busy, setBusy] = useState(false);
  const status = statusOf(invoice, today);
  const tracked = !invoice.archived && status !== 'paid' && status !== 'draft';

  const dirty = open && text.trim() !== '';
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  const close = () => { setOpen(false); setClosed(true); setKind('call'); setText(''); setDate(today); setNext(''); setErrors({}); };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found: typeof errors = {};
    if (kind === 'note' && !text.trim()) found.text = 'Write the note first.';
    if (!date || date > today) found.date = 'Pick today or an earlier date.';
    if (next && next < today) found.next = 'Pick today or a later date.';
    setErrors(found);
    if (Object.keys(found).length > 0) { focusInvalid(form.current); return; }

    setBusy(true);
    const ok = await run(async () => {
      await addActivity({
        invoiceId: invoice.id, kind, text: text.trim() || DEFAULT_TEXT[kind] || '',
        at: date === today ? undefined : timestampFor(date),
        ...(kind === 'promise' && next && { promisedFor: next }),
      });
      // After the contact: recording one clears a follow-up date it has already met.
      if (next) await saveInvoice({ ...invoice, nextFollowUp: next });
    }, 'Added to the activity log');
    setBusy(false);
    if (ok) close();
  };

  if (!open) return <div><Button icon="note" autoFocus={closed} onClick={() => setOpen(true)}>Record a call, reply or note</Button></div>;

  return (
    <form ref={form} className="inv-record" noValidate onSubmit={(e) => void submit(e)}>
      <SelectField label="What happened" autoFocus value={kind} onChange={(e) => { setKind(e.target.value as UserActivityKind); setErrors({}); }}>
        {ENTRY_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
      </SelectField>
      <TextField label="Date" type="date" className="num" max={today} value={date} error={errors.date} onChange={(e) => setDate(e.target.value)} />
      <div className="inv-span">
        <TextAreaField
          label="Details" optional={kind !== 'note'} rows={3} autoComplete="off" spellCheck={false}
          value={text} error={errors.text} onChange={(e) => setText(e.target.value)}
        />
      </div>
      {tracked && (
        <div className="inv-span">
          <TextField
            label={kind === 'promise' ? 'Check for the payment on' : 'Next follow-up'} type="date" optional className="num"
            hint={kind === 'promise' ? 'The date they promised. It shapes the cash forecast, and a missed one is marked on the customer.' : 'Leave empty to use the suggested date.'} min={today} value={next} error={errors.next}
            onChange={(e) => setNext(e.target.value)}
          />
          <div className="row inv-quick">
            {[3, 7, 14].map((days) => (
              <Button key={days} small variant="quiet" onClick={() => setNext(addDays(today, days))}>In {days} days</Button>
            ))}
          </div>
        </div>
      )}
      <div className="row inv-span">
        <Button type="submit" variant="primary" busy={busy}>Add to log</Button>
        <Button onClick={close}>Cancel</Button>
      </div>
    </form>
  );
}
