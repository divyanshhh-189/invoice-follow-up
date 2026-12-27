import { useState } from 'react';
import { useRecords } from '../../app/records';
import { balanceOf, formatDate, formatMoney, lineAmount, STATES, taxSummary, type Invoice } from '../../data';
import { Button, PageHeader, SelectField } from '../../ui';
import { TaxLines } from '../invoices/ItemsEditor';
import { UpiImage } from '../upi/UpiCode';
import { canPayByUpi } from '../upi/upi';
import { Letterhead } from './Letterhead';

const COPIES = ['', 'Original for recipient', 'Duplicate for transporter', 'Duplicate for supplier', 'Triplicate for supplier'];

/** An itemised invoice as a page to print or save as a PDF. */
export function PrintInvoice({ invoice, onBack }: { invoice: Invoice; onBack: () => void }) {
  const { business } = useRecords();
  const [copy, setCopy] = useState('Original for recipient');
  const { lines, tax } = invoice;
  if (!lines || !tax) return <PageHeader title="This invoice has no items to print" back={{ label: 'Back', onClick: onBack }} />;
  const sums = taxSummary(lines, tax);
  const money = (minor: number) => formatMoney(minor, invoice.currency);
  const balance = balanceOf(invoice);
  return (
    <div>
      <div className="no-print">
        <PageHeader title="Print invoice" sub={`${invoice.customerName}, ${invoice.number}`} back={{ label: 'Back', onClick: onBack }}
          actions={<Button variant="primary" icon="print" onClick={() => window.print()}>Print or save as PDF</Button>} />
        <div className="doc-tools"><SelectField label="Copy" value={copy} onChange={(e) => setCopy(e.target.value)}>{COPIES.map((name) => <option key={name} value={name}>{name || 'No label'}</option>)}</SelectField></div>
        <p className="small muted">To get a PDF, choose “Save as PDF” as the printer. The PDF is not encrypted. If your business must issue e-invoices, register this one on the government portal: the app works offline and can’t add the IRN and its QR code.</p>
        {invoice.statusOverride === 'draft' && <p className="small"><strong>This is still a draft.</strong> Mark it as issued once you send it.</p>}
      </div>
      <article className="doc" aria-label="Invoice preview">
        <Letterhead business={tax.seller} title={sums.title} />
        <div className="doc__parties">
          <div>
            <h3>Billed to</h3>
            <p><strong>{invoice.customerName}</strong></p>
            <p className="doc__lines">{tax.buyer.address}</p>
            {tax.buyer.stateCode && <p>State: {STATES[tax.buyer.stateCode]} ({tax.buyer.stateCode})</p>}
            {tax.buyer.gstin && <p>GSTIN {tax.buyer.gstin}</p>}
          </div>
          <div className="num">
            {copy && <p><strong>{copy}</strong></p>}
            <p>Invoice number: <strong>{invoice.number}</strong></p>
            <p>Date: {formatDate(invoice.issueDate)}</p>
            <p>Due: {formatDate(invoice.dueDate)}</p>
            <p>Place of supply: {STATES[tax.placeOfSupply]} ({tax.placeOfSupply})</p>
            <p>Reverse charge: {tax.reverseCharge ? 'Yes' : 'No'}</p>
          </div>
        </div>
        <div className="doc__scroll" role="region" aria-label="Items" tabIndex={0}>
          <table className="doc__table num">
            <thead><tr><th scope="col">No.</th><th scope="col">Item</th><th scope="col">HSN/SAC</th><th scope="col">Quantity</th><th scope="col">Rate</th><th scope="col">Taxable value</th><th scope="col">GST</th></tr></thead>
            <tbody>
              {lines.map((line, index) => (
                <tr key={index}><td>{index + 1}</td><td>{line.description}</td><td>{line.hsn}</td><td>{line.quantity} {line.unit}</td><td>{money(line.rateMinor)}</td><td>{money(lineAmount(line))}</td><td>{line.gstPercent}%</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="doc__foot doc__foot--top">
          <table className="doc__table doc__table--rates num">
            <caption className="sr-only">Tax by rate</caption>
            <thead><tr><th scope="col">Rate</th><th scope="col">Taxable value</th>{sums.within ? <><th scope="col">CGST</th><th scope="col">{sums.stateTaxName}</th></> : <th scope="col">IGST</th>}</tr></thead>
            <tbody>{sums.rates.map(({ gstPercent, taxableMinor, taxMinor }) => (
              <tr key={gstPercent}><td>{gstPercent}%</td><td>{money(taxableMinor)}</td>{sums.within ? <><td>{money(taxMinor / 2)}</td><td>{money(taxMinor / 2)}</td></> : <td>{money(taxMinor)}</td>}</tr>
            ))}</tbody>
          </table>
          <TaxLines sums={sums} tax={tax} />
        </div>
        <div className="doc__foot">
          <div>
            {canPayByUpi(invoice, business, balance) && <><h3>Scan to pay {money(balance)} by UPI</h3><UpiImage business={business} amountMinor={balance} number={invoice.number} /></>}
            {invoice.paymentInstructions && <><h3>How to pay</h3><p className="doc__lines">{invoice.paymentInstructions}</p></>}
          </div>
          <p className="doc__sign">For {tax.seller.name}<br /><span className="muted">Authorised signature</span></p>
        </div>
      </article>
    </div>
  );
}
