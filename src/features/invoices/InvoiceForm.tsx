import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { draftForm } from '../../app/Leftovers';
import { messageOf } from '../../app/messageOf';
import { useNav } from '../../app/nav';
import { useRecords } from '../../app/records';
import { useDraft } from '../../app/useDraft';
import { useUndoToast } from '../../app/useUndo';
import {
  addDays, InvalidInvoiceError, findDuplicate, formatDate, formatMoney, isValidDate, nameKey, parseAmount, saveInvoice,
  type Invoice, type InvoiceErrors,
} from '../../data';
import { Button, Checkbox, Notice, PageHeader, SelectField, TextAreaField, TextField, useToast } from '../../ui';
import { ItemsEditor, TaxLines } from './ItemsEditor';
import { CURRENCIES, isDirty, itemsOf, latestOwnInvoice, newValues, toInput, validateValues, valuesOf, type FormValues } from './formModel';

interface Props {
  /** Left out for a new invoice. */
  existing?: Invoice;
  /** Fills in a customer on a new invoice. */
  customerName?: string;
  /** Unsaved text kept from an earlier visit. */
  resume?: unknown;
  invoices: Invoice[];
  today: string;
  onCancel: () => void;
  onSaved: (invoice: Invoice, created: boolean) => void;
  onDirtyChange: (dirty: boolean) => void;
}

/** Keeps the browser from remembering typed details or sending them to an online spell checker. */
const PRIVATE_INPUT = { autoComplete: 'off', autoCorrect: 'off', spellCheck: false } as const;

export function InvoiceForm({ existing, customerName, resume, invoices, today, onCancel, onSaved, onDirtyChange }: Props) {
  const { business, customers: saved } = useRecords();
  const { go } = useNav();
  const [initial] = useState(() => (existing ? valuesOf(existing) : newValues(invoices, today, business)));
  const [values, setValues] = useState((): FormValues => (
    resume ? { ...initial, ...resume } : customerName ? { ...initial, ...detailsOf(customerName, initial) } : initial
  ));
  const [errors, setErrors] = useState<InvoiceErrors>({});
  const [step, setStep] = useState<'edit' | 'review'>('edit');
  const [duplicate, setDuplicate] = useState(false);
  const [saving, setSaving] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const toast = useToast();
  const toastWithUndo = useUndoToast();

  const dirty = isDirty(values, initial);
  useDraft(existing ? draftForm.invoice(existing.id) : draftForm.newInvoice, values, dirty);
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);

  // Two invoices may share a number by design, so this warns and doesn't block.
  const id = existing?.id;
  useEffect(() => {
    if (!values.customerName.trim() || !values.number.trim()) { setDuplicate(false); return; }
    let current = true;
    const timer = window.setTimeout(() => {
      findDuplicate({ id, customerName: values.customerName, number: values.number })
        .then((found) => { if (current) setDuplicate(found !== undefined); })
        .catch(() => { if (current) setDuplicate(false); });
    }, 300);
    return () => { current = false; window.clearTimeout(timer); };
  }, [id, values.customerName, values.number]);

  const customers = useMemo(() => {
    const byName = new Map(saved.map(({ name, email, phone }) => [name, { email: email || undefined, phone: phone || undefined }]));
    for (const { customerName, customerEmail, customerPhone } of invoices) {
      const known = byName.get(customerName);
      byName.set(customerName, { email: known?.email ?? customerEmail, phone: known?.phone ?? customerPhone });
    }
    return byName;
  }, [invoices, saved]);

  const set = (patch: Partial<FormValues>) => {
    const next = { ...values, ...patch };
    setValues(next);
    // Once a problem has been pointed out, clear it as soon as it is fixed.
    if (Object.keys(errors).length > 0) {
      const now = validateValues(next, existing, business);
      setErrors(Object.fromEntries(Object.entries(errors).filter(([field]) => field in now)
        .map(([field]) => [field, now[field as keyof InvoiceErrors]])));
    }
  };

  const setCustomer = (customerName: string) => {
    set({ customerName, ...detailsOf(customerName, values) });
  };

  /** What is known about a customer, without replacing anything typed. Terms apply to new invoices only. */
  function detailsOf(name: string, now: FormValues): Partial<FormValues> {
    const details = saved.find((customer) => nameKey(customer.name) === nameKey(name));
    const known = invoices.filter((invoice) => nameKey(invoice.customerName) === nameKey(name));
    const state = now.buyerState || details?.stateCode || '';
    return {
      customerName: name,
      customerEmail: now.customerEmail || details?.email || known.findLast((one) => one.customerEmail)?.customerEmail || '',
      customerPhone: now.customerPhone || details?.phone || known.findLast((one) => one.customerPhone)?.customerPhone || '',
      buyerAddress: now.buyerAddress || details?.address || '',
      buyerGstin: now.buyerGstin || details?.gstin || '',
      buyerState: state,
      placeOfSupply: now.placeOfSupply || state,
      ...(!existing && details?.termDays !== undefined && isValidDate(now.issueDate) && { dueDate: addDays(now.issueDate, details.termDays) }),
    };
  }

  const showErrors = (found: InvoiceErrors) => {
    setErrors(found);
    setStep('edit');
    window.requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus());
  };

  const review = (event: FormEvent) => {
    event.preventDefault();
    const found = validateValues(values, existing, business);
    if (Object.keys(found).length > 0) { showErrors(found); return; }
    setErrors({});
    setStep('review');
    window.scrollTo(0, 0);
  };

  const save = async () => {
    setSaving(true);
    try {
      const invoice = await saveInvoice(toInput(values, existing, business));
      toastWithUndo(existing ? 'Changes saved' : values.draft ? 'Draft saved' : 'Invoice saved');
      onSaved(invoice, !existing);
    } catch (error) {
      setSaving(false);
      if (error instanceof InvalidInvoiceError) { showErrors(error.fields); return; }
      toast(messageOf(error, 'The invoice could not be saved. Try again.'), { tone: 'error' });
    }
  };

  const duplicateNotice = duplicate && (
    <Notice tone="warn" title="This customer already has an invoice with this number">
      You can still save it, but check that this isn't the same invoice entered twice.
    </Notice>
  );

  const items = values.itemised ? itemsOf(values, existing, business) : undefined;
  /** Tax can't be worked out without knowing who sells and where from. */
  const canItemise = Boolean(existing?.tax || (business?.name && business.stateCode));

  if (step === 'review') {
    const amount = items ? items.sums.totalMinor : parseAmount(values.amount, values.currency) ?? 0;
    const facts: [string, string][] = [
      ['Customer', values.customerName],
      ['Email', values.customerEmail || 'None'],
      ['Phone', values.customerPhone || 'None'],
      ['Invoice number', values.number],
      ['Issued', formatDate(values.issueDate)],
      ['Due', formatDate(values.dueDate)],
      ['Payment instructions', values.paymentInstructions.trim() || 'None'],
      ['Notes', values.notes.trim() || 'None'],
    ];
    if (!existing) facts.push(['Saved as', values.draft ? 'Draft. Its due date is not tracked until you issue it.' : 'Issued. Its due date is tracked from now on.']);
    return (
      <div className="inv-form" key="review">
        <PageHeader title="Check the details" sub="Nothing is saved until you confirm." back={{ label: 'Keep editing', onClick: () => setStep('edit') }} />
        {duplicateNotice}
        <p className="inv-amount num">{formatMoney(amount, values.currency)}</p>
        <dl className="inv-facts">
          {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
        {items && <>
          <ol className="items-review">{items.lines.map((line, at) => <li key={at}><span>{line.description}</span><span className="num muted">{line.quantity} {line.unit} at {formatMoney(line.rateMinor, 'INR')}, {line.gstPercent}% GST</span></li>)}</ol>
          <TaxLines sums={items.sums} tax={items.tax} />
        </>}
        <div className="inv-form__foot">
          <Button variant="primary" busy={saving} onClick={() => void save()}>
            {existing ? 'Save changes' : values.draft ? 'Save draft' : 'Save invoice'}
          </Button>
          <Button onClick={() => setStep('edit')} disabled={saving}>Keep editing</Button>
        </div>
      </div>
    );
  }

  const copiedInstructions = !existing && values.paymentInstructions !== ''
    && values.paymentInstructions === latestOwnInvoice(invoices)?.paymentInstructions;
  const currencies = CURRENCIES.includes(values.currency) ? CURRENCIES : [values.currency, ...CURRENCIES];

  return (
    <form className="inv-form" key="edit" ref={form} noValidate autoComplete="off" onSubmit={review}>
      <PageHeader title={existing ? 'Edit invoice' : 'Add invoice'} back={{ label: 'Back', onClick: onCancel }} />

      <fieldset className="inv-fieldset">
        <legend>Customer</legend>
        <TextField
          label="Customer name" list="invoice-customers" required {...PRIVATE_INPUT}
          value={values.customerName} error={errors.customerName} onChange={(e) => setCustomer(e.target.value)}
        />
        <datalist id="invoice-customers">{[...customers.keys()].map((name) => <option key={name} value={name} />)}</datalist>
        <TextField
          label="Customer email" type="email" inputMode="email" optional {...PRIVATE_INPUT}
          value={values.customerEmail} error={errors.customerEmail} onChange={(e) => set({ customerEmail: e.target.value })}
        />
        <TextField
          label="Customer phone" type="tel" inputMode="tel" optional {...PRIVATE_INPUT} className="num"
          hint="For WhatsApp reminders. Ten-digit numbers are read as Indian (+91)."
          value={values.customerPhone} error={errors.customerPhone} onChange={(e) => set({ customerPhone: e.target.value })}
        />
      </fieldset>

      <fieldset className="inv-fieldset inv-fieldset--pairs">
        <legend>Invoice</legend>
        <TextField
          label="Invoice number" required {...PRIVATE_INPUT}
          value={values.number} error={errors.number} onChange={(e) => set({ number: e.target.value })}
        />
        <div className="inv-money">
          {items
            ? <div className="field"><span className="field__label">Amount, from the items</span><strong className="inv-computed num">{Number.isFinite(items.sums.totalMinor) ? formatMoney(items.sums.totalMinor, values.currency) : 'Not complete yet'}</strong>{errors.amountMinor && <div className="field__error">{errors.amountMinor}</div>}</div>
            : <TextField
              label="Amount" inputMode="decimal" required className="num" {...PRIVATE_INPUT}
              value={values.amount} error={errors.amountMinor} onChange={(e) => set({ amount: e.target.value })}
            />}
          <SelectField label="Currency" value={values.currency} error={errors.currency} onChange={(e) => set({ currency: e.target.value })}>
            {currencies.map((code) => <option key={code} value={code}>{code}</option>)}
          </SelectField>
        </div>
        <TextField
          label="Issue date" type="date" required className="num"
          value={values.issueDate} error={errors.issueDate} onChange={(e) => set({ issueDate: e.target.value })}
        />
        <TextField
          label="Due date" type="date" required className="num"
          value={values.dueDate} error={errors.dueDate} onChange={(e) => set({ dueDate: e.target.value })}
        />
        {duplicateNotice && <div className="inv-span">{duplicateNotice}</div>}
        <div className="inv-span">
          <Checkbox
            label="List the items and work out GST, so this invoice can be printed" checked={values.itemised} disabled={!canItemise}
            onChange={(e) => set({ itemised: e.target.checked, ...(e.target.checked && { currency: 'INR', placeOfSupply: values.placeOfSupply || (existing?.tax?.seller ?? business)?.stateCode || '' }) })}
          />
          {!canItemise && <p className="small muted">This needs your business name and state. <Button small variant="quiet" className="btn--flush" onClick={() => go({ screen: 'settings' })}>Add them in Settings</Button></p>}
        </div>
      </fieldset>
      {items && <ItemsEditor values={values} set={set} items={items} error={errors.lines} />}

      <fieldset className="inv-fieldset">
        <legend>Details</legend>
        <TextAreaField
          label="Payment instructions" optional rows={3} {...PRIVATE_INPUT}
          hint={copiedInstructions ? 'Copied from your last invoice. These go into reminder messages.' : 'These go into reminder messages.'}
          value={values.paymentInstructions} error={errors.paymentInstructions} onChange={(e) => set({ paymentInstructions: e.target.value })}
        />
        <TextAreaField
          label="Notes" optional rows={3} {...PRIVATE_INPUT} hint="For you only. Never added to a reminder."
          value={values.notes} error={errors.notes} onChange={(e) => set({ notes: e.target.value })}
        />
        {!existing && (
          <Checkbox label="Keep as a draft, I have not sent this invoice yet" checked={values.draft} onChange={(e) => set({ draft: e.target.checked })} />
        )}
      </fieldset>

      <div className="inv-form__foot">
        <Button variant="primary" type="submit">Review {existing ? 'changes' : 'invoice'}</Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
