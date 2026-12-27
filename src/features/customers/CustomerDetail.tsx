import { useNav } from '../../app/nav';
import { formatDate, formatMoney, lastContact, listedAmount, localDateOf, STATES, statusOf, type Activity, type CustomerSummary, type Invoice } from '../../data';
import { Button, Menu, PageHeader, StatusMark } from '../../ui';
import { Habit, habitText, Totals } from '.';

interface Props {
  customer: CustomerSummary;
  /** This customer's own. */
  invoices: Invoice[];
  activity: Activity[];
  today: string;
  onBack: () => void;
  onEdit: () => void;
  onStatement: () => void;
  onForget: () => void;
}

export function CustomerDetail({ customer, invoices, activity, today, onBack, onEdit, onStatement, onForget }: Props) {
  const { go } = useNav();
  const { details } = customer;
  const latest = (field: 'customerEmail' | 'customerPhone') => invoices.findLast((invoice) => invoice[field])?.[field];
  const contacts = invoices.flatMap(({ id }) => lastContact(id, activity) ?? []).sort();
  const lastSpoke = contacts.at(-1);
  const facts: [string, string | undefined][] = [
    ['Email', details?.email || latest('customerEmail')],
    ['Phone', details?.phone || latest('customerPhone')],
    ['Address', details?.address],
    ['State', details?.stateCode && STATES[details.stateCode]],
    ['GSTIN', details?.gstin],
    ['Payment terms', details?.termDays === undefined ? undefined : details.termDays === 0 ? 'On the issue date' : `${details.termDays} days`],
    ['Last contact', lastSpoke && formatDate(localDateOf(lastSpoke))],
    ['Notes', details?.notes],
  ];
  const newestFirst = [...invoices].sort((a, b) => b.issueDate.localeCompare(a.issueDate));
  return (
    <article className="inv-detail">
      <PageHeader title={customer.name} back={{ label: 'Back', onClick: onBack }} actions={<>
        <Button variant="primary" icon="plus" onClick={() => go({ screen: 'invoices', entry: { view: 'new', customerName: customer.name } })}>Add invoice for them</Button>
        <Button icon="print" disabled={invoices.length === 0} onClick={onStatement}>Statement</Button>
        <Button icon="edit" onClick={onEdit}>Edit</Button>
        {details && <Menu label="More actions" items={[{ label: 'Delete saved details', icon: 'trash', danger: true, onSelect: onForget }]} />}
      </>} />
      <div className="inv-headline">
        <p className="inv-amount num">{customer.owed.length ? <><Totals totals={customer.owed} /><span className="inv-amount__of"> owed</span></> : 'Nothing owed'}</p>
        {customer.overdue.length > 0 && <p className="num"><Totals totals={customer.overdue} /> of it is overdue.</p>}
        <p className="small">{customer.usualDaysLate === undefined && <span className="muted">{habitText(customer)}. </span>}<Habit customer={customer} /></p>
      </div>
      <div className="inv-columns">
        <section aria-labelledby="cust-invoices">
          <h2 id="cust-invoices">Invoices</h2>
          {invoices.length === 0 ? <p className="muted">None yet.</p> : (
            <ul className="cust-invoices">
              {newestFirst.map((invoice) => (
                <li key={invoice.id}>
                  <button type="button" className="cust-invoice" onClick={() => go({ screen: 'invoices', entry: { view: 'detail', id: invoice.id } })}>
                    <span className="num"><strong>{invoice.number}</strong><span className="inv-minor">Issued {formatDate(invoice.issueDate)}</span></span>
                    <span className="small">{invoice.archived ? <span className="muted">Archived</span> : <StatusMark status={statusOf(invoice, today)} />}</span>
                    <span className="num cust-row__sum">{formatMoney(listedAmount(invoice).amountMinor, invoice.currency)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="inv-side" aria-labelledby="cust-details">
          <h2 id="cust-details">Details</h2>
          <dl className="inv-facts">
            {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || <span className="muted">None</span>}</dd></div>)}
          </dl>
        </section>
      </div>
    </article>
  );
}
