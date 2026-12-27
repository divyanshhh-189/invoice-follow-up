import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNav } from '../../app/nav';
import { useRecords } from '../../app/records';
import { isGstin, isUpiId, saveItem, stateOfGstin, type Business } from '../../data';
import { Button, focusInvalid, SelectField, TextAreaField, TextField } from '../../ui';
import { StateOptions } from '../customers/CustomerForm';
import { useRun } from '../invoices/useRun';

const PRIVATE_INPUT = { autoComplete: 'off', autoCorrect: 'off', spellCheck: false } as const;
type Values = Record<'name' | 'address' | 'gstin' | 'stateCode' | 'upiId' | 'paymentInstructions' | 'percent' | 'grace', string>;

const valuesOf = (business?: Business): Values => ({
  name: business?.name ?? '', address: business?.address ?? '', gstin: business?.gstin ?? '', stateCode: business?.stateCode ?? '',
  upiId: business?.upiId ?? '', paymentInstructions: business?.paymentInstructions ?? '',
  percent: business?.lateFee ? String(business.lateFee.percentPerYear) : '', grace: String(business?.lateFee?.graceDays ?? 0),
});

export function BusinessSection() {
  const { business } = useRecords();
  const { setGuard } = useNav();
  const run = useRun();
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState(() => valuesOf(business));
  const [errors, setErrors] = useState<Partial<Values>>({});
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const dirty = open && JSON.stringify(values) !== JSON.stringify(valuesOf(business));
  useEffect(() => { setGuard(dirty); }, [dirty, setGuard]);

  if (!open) {
    return (
      <>
        {business && <p className="settings__business"><strong>{business.name || 'No name yet'}</strong><br /><span className="small muted">{[business.gstin && `GSTIN ${business.gstin}`, business.upiId && `UPI ${business.upiId}`, business.lateFee && `${business.lateFee.percentPerYear}% a year when late`].filter(Boolean).join(', ') || 'Name and address only'}</span></p>}
        <Button icon="edit" onClick={() => { setValues(valuesOf(business)); setErrors({}); setOpen(true); }}>{business ? 'Edit' : 'Add'} business details</Button>
      </>
    );
  }

  const set = (patch: Partial<Values>) => {
    setValues({ ...values, ...patch });
    setErrors(Object.fromEntries(Object.entries(errors).filter(([field]) => !(field in patch))));
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found: Partial<Values> = {};
    if (!values.name.trim()) found.name = 'Enter your business name.';
    if (values.gstin && !isGstin(values.gstin)) found.gstin = 'This isn’t a valid GSTIN. Check all 15 characters, or leave it empty.';
    else if (values.gstin && values.stateCode !== stateOfGstin(values.gstin)) found.stateCode = 'Your GSTIN belongs to another state.';
    if (values.upiId.trim() && !isUpiId(values.upiId)) found.upiId = 'Enter the whole UPI ID, such as name@bank.';
    const percent = Number(values.percent);
    if (values.percent.trim() && !(percent > 0 && percent <= 100)) found.percent = 'Enter a rate above 0, up to 100. Leave it empty for no fee.';
    if (!/^\d{1,3}$/.test(values.grace.trim()) || Number(values.grace) > 365) found.grace = 'Enter 0 to 365 days.';
    setErrors(found);
    if (Object.keys(found).length) { focusInvalid(form.current); return; }
    setBusy(true);
    const ok = await run(() => saveItem({
      kind: 'business', name: values.name.trim(), address: values.address.trim(), gstin: values.gstin, stateCode: values.stateCode,
      upiId: values.upiId.trim(), paymentInstructions: values.paymentInstructions.trim(),
      ...(values.percent.trim() && { lateFee: { percentPerYear: percent, graceDays: Number(values.grace) } }),
    }), 'Business details saved');
    setBusy(false);
    if (ok) setOpen(false);
  };

  return (
    <form ref={form} className="settings__form" noValidate autoComplete="off" onSubmit={(e) => void submit(e)}>
      <TextField label="Business name" autoFocus required maxLength={200} {...PRIVATE_INPUT} value={values.name} error={errors.name} onChange={(e) => set({ name: e.target.value })} />
      <TextAreaField label="Address" optional rows={3} maxLength={1000} {...PRIVATE_INPUT} value={values.address} onChange={(e) => set({ address: e.target.value })} />
      <TextField label="Your GSTIN" optional maxLength={15} {...PRIVATE_INPUT} value={values.gstin} error={errors.gstin} hint="Leave empty if you are not registered. Your invoices then charge no GST."
        onChange={(e) => { const gstin = e.target.value.toUpperCase().trim(); set({ gstin, ...(isGstin(gstin) && { stateCode: stateOfGstin(gstin) }) }); }} />
      <SelectField label="State" value={values.stateCode} error={errors.stateCode} hint="Decides between CGST with SGST, and IGST." onChange={(e) => set({ stateCode: e.target.value })}><StateOptions /></SelectField>
      <TextField label="UPI ID" optional {...PRIVATE_INPUT} value={values.upiId} error={errors.upiId} hint="Money goes to this ID when a customer scans the code, so check it letter by letter." onChange={(e) => set({ upiId: e.target.value })} />
      <TextAreaField label="Usual payment instructions" optional rows={3} {...PRIVATE_INPUT} value={values.paymentInstructions} hint="Filled in on your first invoice. After that, a new invoice copies the last one." onChange={(e) => set({ paymentInstructions: e.target.value })} />
      <div className="settings__pair">
        <TextField label="Late interest, % a year" optional inputMode="decimal" className="num" {...PRIVATE_INPUT} value={values.percent} error={errors.percent} onChange={(e) => set({ percent: e.target.value })} />
        <TextField label="Days of grace" inputMode="numeric" className="num" {...PRIVATE_INPUT} value={values.grace} error={errors.grace} onChange={(e) => set({ grace: e.target.value })} />
      </div>
      <p className="small muted">Simple interest from the due date. It is shown and can go in a reminder, but is never added to an invoice.</p>
      <div className="row"><Button type="submit" variant="primary" busy={busy}>Save details</Button><Button onClick={() => setOpen(false)}>Cancel</Button></div>
    </form>
  );
}
