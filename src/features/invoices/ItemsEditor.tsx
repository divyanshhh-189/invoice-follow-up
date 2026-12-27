import { formatMoney, GST_RATES, isGstin, lineAmount, stateOfGstin, type TaxDetails, type TaxSummary, type InvoiceLine } from '../../data';
import { Button, Checkbox, Icon, IconButton, SelectField, TextAreaField, TextField } from '../../ui';
import { StateOptions } from '../customers/CustomerForm';
import { EMPTY_LINE, type FormValues, type LineValues } from './formModel';

const PRIVATE_INPUT = { autoComplete: 'off', autoCorrect: 'off', spellCheck: false } as const;

interface Props {
  values: FormValues;
  set: (patch: Partial<FormValues>) => void;
  items: { lines: InvoiceLine[]; tax: TaxDetails; sums: TaxSummary };
  error?: string;
}

/** The buyer's tax details and the items. The amount follows from them. */
export function ItemsEditor({ values, set, items: { lines, tax, sums }, error }: Props) {
  const setLine = (at: number, patch: Partial<LineValues>) => set({ lines: values.lines.map((line, index) => (index === at ? { ...line, ...patch } : line)) });
  const money = (minor: number) => (Number.isFinite(minor) ? formatMoney(minor, 'INR') : '–');
  const setGstin = (typed: string) => {
    const buyerGstin = typed.toUpperCase().trim();
    const state = isGstin(buyerGstin) ? stateOfGstin(buyerGstin) : undefined;
    set({ buyerGstin, ...(state && { buyerState: state, placeOfSupply: state }) });
  };
  const gstinError = values.buyerGstin && !isGstin(values.buyerGstin) ? 'This isn’t a valid GSTIN yet.' : undefined;
  return (
    <>
      <fieldset className="inv-fieldset inv-fieldset--pairs">
        <legend>Billed to</legend>
        <div className="inv-span"><TextAreaField label="Billing address" optional rows={2} {...PRIVATE_INPUT} value={values.buyerAddress} onChange={(e) => set({ buyerAddress: e.target.value })} /></div>
        <TextField label="Customer GSTIN" optional maxLength={15} {...PRIVATE_INPUT} value={values.buyerGstin} error={gstinError} onChange={(e) => setGstin(e.target.value)} />
        <SelectField label="Customer’s state" value={values.buyerState} onChange={(e) => set({ buyerState: e.target.value, placeOfSupply: e.target.value })}><StateOptions /></SelectField>
        <SelectField label="Place of supply" value={values.placeOfSupply} onChange={(e) => set({ placeOfSupply: e.target.value })}
          hint={!values.placeOfSupply ? 'Decides which GST applies.' : sums.within ? `Your own state, so CGST and ${sums.stateTaxName} apply.` : 'Outside your state, so IGST applies.'}><StateOptions /></SelectField>
      </fieldset>
      <fieldset className="inv-fieldset">
        <legend>Items</legend>
        <datalist id="gst-rates">{GST_RATES.map((rate) => <option key={rate} value={rate} />)}</datalist>
        <div className="items">
          {values.lines.map((line, at) => {
            const parsed = lines[at];
            return (
              <div key={at} role="group" aria-label={`Item ${at + 1}`}>
                <div className="items__what"><TextField label="Description" required {...PRIVATE_INPUT} value={line.description} onChange={(e) => setLine(at, { description: e.target.value })} /></div>
                <TextField label="HSN or SAC" optional inputMode="numeric" className="num" {...PRIVATE_INPUT} value={line.hsn} onChange={(e) => setLine(at, { hsn: e.target.value })} />
                <TextField label="Quantity" inputMode="decimal" className="num" {...PRIVATE_INPUT} value={line.quantity} onChange={(e) => setLine(at, { quantity: e.target.value })} />
                <TextField label="Unit" optional placeholder="nos, hours" {...PRIVATE_INPUT} value={line.unit} onChange={(e) => setLine(at, { unit: e.target.value })} />
                <TextField label="Rate (₹)" inputMode="decimal" className="num" {...PRIVATE_INPUT} value={line.rate} onChange={(e) => setLine(at, { rate: e.target.value })} />
                <TextField label="GST %" inputMode="decimal" list="gst-rates" className="num" {...PRIVATE_INPUT} value={line.gst} onChange={(e) => setLine(at, { gst: e.target.value })} />
                <div className="items__sum num"><span className="small muted">Before tax</span><strong>{money(parsed ? lineAmount(parsed) : NaN)}</strong></div>
                {values.lines.length > 1 && <IconButton label={`Remove item ${at + 1}`} icon="trash" onClick={() => set({ lines: values.lines.filter((_, index) => index !== at) })} />}
              </div>
            );
          })}
        </div>
        <div><Button icon="plus" onClick={() => set({ lines: [...values.lines, EMPTY_LINE] })}>Add item</Button></div>
        {error && <p className="field__error" role="alert" tabIndex={-1} aria-invalid="true"><Icon name="warn" />{error}</p>}
        <Checkbox label="Round the total to a whole rupee" checked={values.roundOff} onChange={(e) => set({ roundOff: e.target.checked })} />
        <Checkbox label="Tax is payable by the customer (reverse charge)" checked={values.reverseCharge} onChange={(e) => set({ reverseCharge: e.target.checked })} />
        <TaxLines sums={sums} tax={tax} />
      </fieldset>
    </>
  );
}

export function TaxLines({ sums, tax }: { sums: TaxSummary; tax: TaxDetails }) {
  const money = (minor: number) => (Number.isFinite(minor) ? formatMoney(minor, 'INR') : '–');
  const rows: [string, number][] = [['Before tax', sums.taxableMinor]];
  if (sums.within) rows.push(['CGST', sums.cgstMinor], [sums.stateTaxName, sums.sgstMinor]);
  else rows.push(['IGST', sums.igstMinor]);
  if (sums.roundOffMinor) rows.push(['Rounding', sums.roundOffMinor]);
  return (
    <dl className="tax-lines num">
      {rows.map(([label, minor]) => <div key={label}><dt>{label}</dt><dd>{money(minor)}</dd></div>)}
      {tax.reverseCharge && <div><dt>Tax payable by the customer</dt><dd>not added</dd></div>}
      <div className="tax-lines__total"><dt>Total</dt><dd>{money(sums.totalMinor)}</dd></div>
    </dl>
  );
}
