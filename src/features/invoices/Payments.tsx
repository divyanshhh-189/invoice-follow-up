import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  addPayment, balanceOf, formatDate, formatMoney, isCovered, paidSoFar, parseAmount, removePayment, toAmountText,
  type Invoice, type Payment,
} from '../../data';
import { Button, TextField, focusInvalid, useConfirm } from '../../ui';
import { useRun } from './useRun';

interface Props {
  invoice: Invoice;
  today: string;
  /** False while payments can't be added: for drafts, archived and paid invoices. */
  canAdd: boolean;
  /** True while typed amounts would be lost by leaving. */
  onDirtyChange: (dirty: boolean) => void;
}

export function Payments({ invoice, today, canAdd, onDirtyChange }: Props) {
  const confirm = useConfirm();
  const run = useRun();
  const payments = invoice.payments ?? [];
  if (!canAdd && payments.length === 0) return null;

  const money = (minor: number) => formatMoney(minor, invoice.currency);
  const { receivedMinor, tdsMinor } = paidSoFar(invoice);
  const unrecorded = invoice.amountMinor - receivedMinor - tdsMinor;

  const remove = async (payment: Payment) => {
    if (!(await confirm({
      title: 'Remove this payment?',
      body: isCovered(invoice)
        ? 'The amount is owed again and the invoice reopens. The activity log keeps a line about it.'
        : 'The amount is owed again. The activity log keeps a line about it.',
      confirmLabel: 'Remove payment', danger: true,
    }))) return;
    await run(() => removePayment(invoice.id, payment.id), 'Payment removed');
  };

  return (
    <section className="inv-pay" aria-labelledby="payments-title">
      <h2 id="payments-title">Payments</h2>
      {payments.length > 0 && (
        <ul className="inv-pay__list">
          {payments.map((payment) => (
            <li key={payment.id}>
              <span className="muted small num">{formatDate(payment.on)}</span>
              <span className="num">
                {payment.receivedMinor > 0 && <strong>{money(payment.receivedMinor)}</strong>}
                {payment.receivedMinor > 0 && payment.tdsMinor > 0 && ' and '}
                {payment.tdsMinor > 0 && <>{money(payment.tdsMinor)} TDS</>}
                {payment.note && <span className="inv-minor">{payment.note}</span>}
              </span>
              <Button small variant="quiet" onClick={() => void remove(payment)} aria-label={`Remove the payment of ${formatDate(payment.on)}`}>Remove</Button>
            </li>
          ))}
        </ul>
      )}
      {invoice.statusOverride === 'paid' && unrecorded > 0 && (
        <p className="small muted">You marked this invoice paid by hand. {money(unrecorded)} of it has no payment recorded.</p>
      )}
      {canAdd && <PaymentForm invoice={invoice} today={today} onDirtyChange={onDirtyChange} />}
    </section>
  );
}

type Errors = { received?: string; tds?: string; date?: string };

function PaymentForm({ invoice, today, onDirtyChange }: Omit<Props, 'canAdd'>) {
  const run = useRun();
  const form = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState(false);
  /** Once the form has been closed, its button takes the focus back. */
  const [closed, setClosed] = useState(false);
  const [received, setReceived] = useState('');
  const [tds, setTds] = useState('');
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);

  const dirty = open && [received, tds, note].some((text) => text.trim() !== '');
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  const balance = balanceOf(invoice);
  const money = (minor: number) => formatMoney(minor, invoice.currency);
  /** Zero when empty, undefined when it isn't an amount. */
  const read = (text: string) => (/^0*(\.0*)?$/.test(text.trim()) ? 0 : parseAmount(text, invoice.currency));
  const receivedMinor = read(received);
  const tdsMinor = read(tds);
  const left = receivedMinor === undefined || tdsMinor === undefined ? undefined : balance - receivedMinor - tdsMinor;

  const close = () => {
    setOpen(false); setClosed(true); setReceived(''); setTds(''); setDate(today); setNote(''); setErrors({});
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found: Errors = {};
    if (receivedMinor === undefined) found.received = `Enter an amount such as ${toAmountText(balance, invoice.currency)}.`;
    if (tdsMinor === undefined) found.tds = 'Enter an amount, or leave it empty.';
    if (receivedMinor === 0 && tdsMinor === 0) found.received = 'Enter what you received.';
    if (left !== undefined && left < 0) found.received = `This is ${money(-left)} more than the balance of ${money(balance)}.`;
    if (!date || date > today) found.date = 'Pick today or an earlier date.';
    setErrors(found);
    if (Object.keys(found).length > 0) { focusInvalid(form.current); return; }

    setBusy(true);
    const ok = await run(
      () => addPayment(invoice.id, { on: date, receivedMinor: receivedMinor ?? 0, tdsMinor: tdsMinor ?? 0, note }),
      left === 0 ? 'Payment recorded. The invoice is fully paid' : 'Payment recorded',
    );
    setBusy(false);
    if (ok) close();
  };

  if (!open) return <div><Button icon="plus" autoFocus={closed} onClick={() => setOpen(true)}>Record a payment</Button></div>;

  return (
    <form ref={form} className="inv-record" noValidate autoComplete="off" onSubmit={(e) => void submit(e)}>
      <TextField
        label="Amount received" inputMode="decimal" className="num" autoFocus autoComplete="off"
        value={received} error={errors.received} onChange={(e) => { setReceived(e.target.value); setErrors({}); }}
      />
      <TextField
        label="TDS deducted" optional inputMode="decimal" className="num" autoComplete="off" hint="Tax the customer held back. It counts towards the invoice."
        value={tds} error={errors.tds} onChange={(e) => { setTds(e.target.value); setErrors({}); }}
      />
      <div className="row inv-span">
        <span className="small num" role="status">
          {left === undefined || left < 0 ? `Balance ${money(balance)}` : left === 0 ? 'This pays the invoice in full.' : `Leaves ${money(left)} to pay.`}
        </span>
        {tdsMinor !== undefined && tdsMinor < balance && left !== 0 && (
          <Button small variant="quiet" onClick={() => { setReceived(toAmountText(balance - tdsMinor, invoice.currency)); setErrors({}); }}>
            Fill in the full balance
          </Button>
        )}
      </div>
      <TextField label="Payment date" type="date" className="num" max={today} value={date} error={errors.date} onChange={(e) => setDate(e.target.value)} />
      <TextField label="Payment note" optional autoComplete="off" spellCheck={false} maxLength={200} hint="Such as a UPI or NEFT reference." value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="row inv-span">
        <Button type="submit" variant="primary" busy={busy}>Save payment</Button>
        <Button onClick={close}>Cancel</Button>
      </div>
    </form>
  );
}
