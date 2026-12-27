import { useRef, useState, type FormEvent } from 'react';
import { messageOf } from '../../app/messageOf';
import { useRecords } from '../../app/records';
import {
  addDays, createRepeats, daysBetween, deleteItem, formatDate, formatMoney, isValidDate, nextRepeat, saveItem, type Invoice, type ItemInput, type RepeatEvery, type RepeatingInvoice,
} from '../../data';
import { Button, Dialog, EmptyState, focusInvalid, Notice, PageHeader, SelectField, TextField, useConfirm } from '../../ui';
import { useUndoToast } from '../../app/useUndo';
import { useRun } from './useRun';

const EVERY: Record<RepeatEvery, string> = { week: 'Every week', month: 'Every month', quarter: 'Every 3 months', year: 'Every year' };

export function Repeats({ onBack }: { onBack: () => void }) {
  const { repeats, today } = useRecords();
  const run = useRun();
  const confirm = useConfirm();
  const [editing, setEditing] = useState<RepeatingInvoice>();
  const remove = async (repeat: RepeatingInvoice) => {
    if (await confirm({ title: 'Stop repeating this invoice?', body: 'No more drafts are made. Invoices it already made stay.', confirmLabel: 'Stop repeating', danger: true })) {
      await run(() => deleteItem(repeat.id), 'It no longer repeats');
    }
  };
  return (
    <>
      <PageHeader title="Repeating invoices" back={{ label: 'Back', onClick: onBack }} sub="On each date the app adds a draft for you to check and issue. It happens when you next open the app." />
      {repeats.length === 0 ? (
        <EmptyState title="Nothing repeats yet">Open an invoice you send regularly, then choose “Repeat this invoice” from its menu.</EmptyState>
      ) : (
        <ul className="repeats">
          {repeats.map((repeat) => {
            const name = repeat.invoice.customerName;
            return (
              <li key={repeat.id}>
                <span><strong>{name}</strong><span className="inv-minor num">{EVERY[repeat.every]}, numbered {repeat.numberPrefix}…</span></span>
                <span className="num">{repeat.active ? `Next on ${formatDate(repeat.nextOn)}` : <span className="muted">Paused</span>}</span>
                <strong className="num">{formatMoney(repeat.invoice.amountMinor, repeat.invoice.currency)}</strong>
                <span className="row">
                  <Button small variant="quiet" aria-label={`Edit the repeating invoice for ${name}`} onClick={() => setEditing(repeat)}>Edit</Button>
                  <Button small variant="quiet" aria-label={`${repeat.active ? 'Pause' : 'Resume'} the repeating invoice for ${name}`}
                    onClick={() => void run(() => saveItem({ ...repeat, active: !repeat.active, nextOn: repeat.active ? repeat.nextOn : upcoming(repeat, today) }), repeat.active ? 'Paused' : 'Repeating again')}>{repeat.active ? 'Pause' : 'Resume'}</Button>
                  <Button small variant="quiet" aria-label={`Stop the repeating invoice for ${name}`} onClick={() => void remove(repeat)}>Stop</Button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {editing && <RepeatDialog existing={editing} today={today} onClose={() => setEditing(undefined)} />}
    </>
  );
}

/** Resuming starts from now and does not make up for the dates missed while paused. */
function upcoming({ nextOn, every, day }: RepeatingInvoice, today: string): string {
  let next = nextOn;
  while (next < today) next = nextRepeat(next, every, day);
  return next;
}

type Props = { today: string; onClose: () => void } & ({ invoice: Invoice; existing?: undefined } | { existing: RepeatingInvoice; invoice?: undefined });

export function RepeatDialog({ invoice, existing, today, onClose }: Props) {
  const toast = useUndoToast();
  const issued = invoice?.issueDate ?? '';
  const [every, setEvery] = useState<RepeatEvery>(existing?.every ?? 'month');
  const [nextOn, setNextOn] = useState(() => {
    if (existing) return existing.nextOn;
    let next = nextRepeat(issued, 'month', Number(issued.slice(8)));
    while (next <= today) next = nextRepeat(next, 'month', Number(issued.slice(8)));
    return next;
  });
  const [term, setTerm] = useState(String(existing?.termDays ?? (invoice ? daysBetween(invoice.issueDate, invoice.dueDate) : 30)));
  const [prefix, setPrefix] = useState(existing?.numberPrefix ?? invoice?.number.replace(/\d+$/, '') ?? '');
  const [errors, setErrors] = useState<{ next?: string; term?: string }>({});
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const source = existing?.invoice ?? invoice!;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found: typeof errors = {};
    if (!isValidDate(nextOn) || nextOn < addDays(today, -31)) found.next = 'Pick a date no more than a month ago.';
    if (!/^\d{1,3}$/.test(term.trim()) || Number(term) > 365) found.term = 'Enter a number of days up to 365.';
    setErrors(found);
    if (Object.keys(found).length) { focusInvalid(form.current); return; }
    setBusy(true);
    setFailure('');
    const { customerName, customerEmail, customerPhone, amountMinor, currency, notes, paymentInstructions, lines, tax } = source;
    const item: ItemInput = {
      ...existing, kind: 'repeat', every, nextOn, day: existing?.nextOn === nextOn ? existing.day : Number(nextOn.slice(8)),
      active: existing?.active ?? true, termDays: Number(term), numberPrefix: prefix,
      invoice: { customerName, customerEmail, customerPhone, amountMinor, currency, notes, paymentInstructions, lines, tax },
    };
    try {
      await saveItem(item);
      const made = item.active && nextOn <= today ? await createRepeats(today) : 0;
      toast(made ? 'Repeating. The first draft is in your invoices' : existing ? 'Changes saved' : `Set to repeat. The next draft comes on ${formatDate(nextOn)}`);
      onClose();
    } catch (error) {
      setBusy(false);
      setFailure(messageOf(error, 'That could not be saved. Try again.'));
    }
  };

  return (
    <Dialog title={existing ? 'Edit repeating invoice' : 'Repeat this invoice'} onClose={onClose} footer={<>
      <Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="repeat-form" busy={busy}>{existing ? 'Save changes' : 'Start repeating'}</Button>
    </>}>
      <form id="repeat-form" ref={form} className="stack" noValidate onSubmit={(e) => void submit(e)}>
        <p>Each draft bills {source.customerName} <strong className="num">{formatMoney(source.amountMinor, source.currency)}</strong> with the same details.{existing && ' To bill something else, stop this one and repeat a newer invoice.'}</p>
        <SelectField label="How often" value={every} onChange={(e) => setEvery(e.target.value as RepeatEvery)}>{Object.entries(EVERY).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</SelectField>
        <TextField label="Next invoice on" type="date" className="num" value={nextOn} error={errors.next} onChange={(e) => setNextOn(e.target.value)} />
        <TextField label="Days to pay" inputMode="numeric" className="num" value={term} error={errors.term} onChange={(e) => setTerm(e.target.value)} />
        <TextField label="Numbers start with" autoComplete="off" spellCheck={false} maxLength={40} value={prefix} onChange={(e) => setPrefix(e.target.value)} hint="The next free number is added to the end." />
        {failure && <Notice tone="warn">{failure}</Notice>}
      </form>
    </Dialog>
  );
}
