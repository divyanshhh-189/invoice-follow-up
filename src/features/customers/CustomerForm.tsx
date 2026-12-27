import { useEffect, useRef, useState, type FormEvent } from 'react';
import { messageOf } from '../../app/messageOf';
import { CustomerExistsError, isGstin, saveCustomer, STATES, stateOfGstin, validateInvoice, type Customer, type CustomerSummary, type Invoice } from '../../data';
import { Button, focusInvalid, Notice, PageHeader, SelectField, TextAreaField, TextField } from '../../ui';
import { useUndoToast } from '../../app/useUndo';

interface Props {
  existing?: CustomerSummary;
  invoices?: Invoice[];
  onCancel: () => void;
  onSaved: (customer: Customer) => void;
  onDirtyChange: (dirty: boolean) => void;
}

const PRIVATE_INPUT = { autoComplete: 'off', autoCorrect: 'off', spellCheck: false } as const;
type Values = Record<'name' | 'email' | 'phone' | 'address' | 'gstin' | 'stateCode' | 'termDays' | 'notes', string>;

export function CustomerForm({ existing, invoices = [], onCancel, onSaved, onDirtyChange }: Props) {
  const details = existing?.details;
  const [initial] = useState((): Values => ({
    name: existing?.name ?? '',
    email: details?.email || invoices.findLast((i) => i.customerEmail)?.customerEmail || '',
    phone: details?.phone || invoices.findLast((i) => i.customerPhone)?.customerPhone || '',
    address: details?.address ?? '', gstin: details?.gstin ?? '', stateCode: details?.stateCode ?? '',
    termDays: details?.termDays === undefined ? '' : String(details.termDays), notes: details?.notes ?? '',
  }));
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Partial<Values>>({});
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const toast = useUndoToast();
  const dirty = JSON.stringify(values) !== JSON.stringify(initial);
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);

  const set = (patch: Partial<Values>) => {
    setValues({ ...values, ...patch });
    setErrors(Object.fromEntries(Object.entries(errors).filter(([field]) => !(field in patch))));
  };
  const setGstin = (typed: string) => {
    const gstin = typed.toUpperCase().trim();
    set({ gstin, ...(isGstin(gstin) && { stateCode: stateOfGstin(gstin) }) });
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found: Partial<Values> = {};
    const contact = validateInvoice({
      customerName: values.name, customerEmail: values.email, customerPhone: values.phone, number: '1', amountMinor: 1, currency: 'INR',
      issueDate: '2026-01-01', dueDate: '2026-01-01', notes: '', paymentInstructions: '',
    });
    if (contact.customerName) found.name = contact.customerName;
    if (contact.customerEmail) found.email = contact.customerEmail;
    if (contact.customerPhone) found.phone = contact.customerPhone;
    if (values.gstin && !isGstin(values.gstin)) found.gstin = 'This isn’t a valid GSTIN. Check all 15 characters, or leave it empty.';
    else if (values.gstin && values.stateCode !== stateOfGstin(values.gstin)) found.stateCode = 'The GSTIN belongs to another state.';
    if (values.termDays && !(/^\d{1,3}$/.test(values.termDays.trim()) && Number(values.termDays) <= 365)) found.termDays = 'Enter a number of days up to 365.';
    setErrors(found);
    if (Object.keys(found).length) { focusInvalid(form.current); return; }
    setBusy(true);
    setFailure('');
    try {
      const saved = await saveCustomer({
        ...details, kind: 'customer', name: values.name, email: values.email.trim(), phone: values.phone.trim(), address: values.address.trim(),
        gstin: values.gstin, stateCode: values.stateCode, notes: values.notes.trim(), termDays: values.termDays ? Number(values.termDays) : undefined,
      }, existing?.name ?? '');
      toast('Customer saved');
      onDirtyChange(false);
      onSaved(saved);
    } catch (error) {
      setBusy(false);
      if (error instanceof CustomerExistsError) { setErrors({ name: error.message }); focusInvalid(form.current); }
      else setFailure(messageOf(error, 'The customer could not be saved. Try again.'));
    }
  };

  const renamed = existing && existing.invoiceCount > 0 && values.name.trim() !== existing.name;
  return (
    <form ref={form} className="inv-form" noValidate autoComplete="off" onSubmit={(e) => void submit(e)}>
      <PageHeader title={existing ? 'Edit customer' : 'Add customer'} back={{ label: 'Back', onClick: onCancel }} />
      <fieldset className="inv-fieldset">
        <legend>Contact</legend>
        <TextField label="Customer name" required {...PRIVATE_INPUT} value={values.name} error={errors.name} onChange={(e) => set({ name: e.target.value })}
          hint={renamed ? `The new name goes on ${existing.invoiceCount === 1 ? 'their invoice' : `all ${existing.invoiceCount} of their invoices`} too.` : undefined} />
        <TextField label="Email" type="email" inputMode="email" optional {...PRIVATE_INPUT} value={values.email} error={errors.email} onChange={(e) => set({ email: e.target.value })}
          hint="Filled in on new invoices. Existing invoices keep theirs." />
        <TextField label="Phone" type="tel" inputMode="tel" optional className="num" {...PRIVATE_INPUT} value={values.phone} error={errors.phone} onChange={(e) => set({ phone: e.target.value })} />
      </fieldset>
      <fieldset className="inv-fieldset">
        <legend>Billing</legend>
        <TextAreaField label="Address" optional rows={3} {...PRIVATE_INPUT} value={values.address} onChange={(e) => set({ address: e.target.value })} />
        <TextField label="GSTIN" optional maxLength={15} {...PRIVATE_INPUT} value={values.gstin} error={errors.gstin} onChange={(e) => setGstin(e.target.value)} hint="The check digit is verified here. The app cannot look up whether it is registered." />
        <SelectField label="State" optional value={values.stateCode} error={errors.stateCode} onChange={(e) => set({ stateCode: e.target.value })}><StateOptions /></SelectField>
        <TextField label="Days to pay" optional inputMode="numeric" className="num" {...PRIVATE_INPUT} value={values.termDays} error={errors.termDays} onChange={(e) => set({ termDays: e.target.value })} hint="Sets the due date on new invoices for them." />
        <TextAreaField label="Notes" optional rows={3} {...PRIVATE_INPUT} value={values.notes} onChange={(e) => set({ notes: e.target.value })} hint="For you only." />
      </fieldset>
      {failure && <Notice tone="warn">{failure}</Notice>}
      <div className="inv-form__foot"><Button variant="primary" type="submit" busy={busy}>Save customer</Button><Button onClick={onCancel}>Cancel</Button></div>
    </form>
  );
}

export const StateOptions = () => (
  <>
    <option value="">Not set</option>
    {Object.entries(STATES).sort(([, a], [, b]) => a.localeCompare(b)).map(([code, name]) => <option key={code} value={code}>{name} ({code})</option>)}
  </>
);
