import { useState } from 'react';
import { useRecords } from '../../app/records';
import { formatDate, formatMoney, isValidDate, statement, type CustomerSummary, type Invoice } from '../../data';
import { Button, Notice, PageHeader, TextField } from '../../ui';
import { Letterhead } from '../print/Letterhead';

/** The Indian financial year starts on 1 April. */
const yearStart = (today: string) => `${Number(today.slice(0, 4)) - (today.slice(5) < '04-01' ? 1 : 0)}-04-01`;

export function StatementView({ customer, invoices, today, onBack }: { customer: CustomerSummary; invoices: Invoice[]; today: string; onBack: () => void }) {
  const { business } = useRecords();
  const [from, setFrom] = useState(() => yearStart(today));
  const [to, setTo] = useState(today);
  const valid = isValidDate(from) && isValidDate(to) && from <= to;
  const parts = valid ? statement(invoices, from, to) : [];
  return (
    <div className="inv-view">
      <div className="no-print">
        <PageHeader title="Statement" sub={customer.name} back={{ label: 'Back', onClick: onBack }}
          actions={<Button variant="primary" icon="print" disabled={!parts.length} onClick={() => window.print()}>Print or save as PDF</Button>} />
        <div className="doc-tools">
          <TextField label="From" type="date" className="num" value={from} max={to} error={isValidDate(from) ? undefined : 'Pick a date.'} onChange={(e) => setFrom(e.target.value)} />
          <TextField label="To" type="date" className="num" value={to} min={from} error={!isValidDate(to) ? 'Pick a date.' : from > to ? 'Pick a date after the start.' : undefined} onChange={(e) => setTo(e.target.value)} />
        </div>
        <p className="small muted">To get a PDF, choose “Save as PDF” as the printer. The PDF is not encrypted.</p>
        {!business?.name && <Notice>Add your business details in Settings to show your name at the top.</Notice>}
      </div>
      {valid && (parts.length === 0 ? <p className="doc-none muted">Nothing was charged or paid between these dates.</p> : (
        <article className="doc" aria-label="Statement preview">
          <Letterhead business={business} title="Statement of account" />
          <div className="doc__parties">
            <div><h3>To</h3><p><strong>{customer.name}</strong></p><p className="doc__lines">{customer.details?.address}</p>{customer.details?.gstin && <p>GSTIN {customer.details.gstin}</p>}</div>
            <div><h3>Period</h3><p className="num">{formatDate(from)} to {formatDate(to)}</p></div>
          </div>
          {parts.map(({ currency, openingMinor, entries, closingMinor }) => {
            const money = (minor: number) => formatMoney(minor, currency);
            return (
              <div key={currency} className="doc__scroll" role="region" aria-label={`Entries in ${currency}`} tabIndex={0}>
                <table className="doc__table num">
                  <thead><tr><th scope="col">Date</th><th scope="col">Entry</th><th scope="col">Charged</th><th scope="col">Paid</th><th scope="col">Balance</th></tr></thead>
                  <tbody>
                    <tr><td>{formatDate(from)}</td><td>Balance brought forward</td><td /><td /><td>{money(openingMinor)}</td></tr>
                    {entries.map((entry, index) => (
                      <tr key={index}><td>{formatDate(entry.on)}</td><td>{entry.text}</td><td>{entry.chargeMinor > 0 && money(entry.chargeMinor)}</td><td>{entry.creditMinor > 0 && money(entry.creditMinor)}</td><td>{money(entry.balanceMinor)}</td></tr>
                    ))}
                  </tbody>
                  <tfoot><tr><th scope="row" colSpan={4}>Balance on {formatDate(to)}</th><td>{money(closingMinor)}</td></tr></tfoot>
                </table>
              </div>
            );
          })}
          {business?.paymentInstructions && <div><h3>How to pay</h3><p className="doc__lines">{business.paymentInstructions}</p></div>}
        </article>
      ))}
    </div>
  );
}
