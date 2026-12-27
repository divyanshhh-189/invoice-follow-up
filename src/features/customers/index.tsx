import { useEffect, useMemo, useState } from 'react';
import { useNav } from '../../app/nav';
import { useRecords } from '../../app/records';
import { customerSummaries, deleteItem, formatMoney, nameKey, type CustomerSummary, type MoneyTotal } from '../../data';
import { Button, EmptyState, Icon, PageHeader, useConfirm } from '../../ui';
import { useRun } from '../invoices/useRun';
import { CustomerDetail } from './CustomerDetail';
import { CustomerForm } from './CustomerForm';
import { StatementView } from './StatementView';
import './customers.css';

/** `key` is the customer's name key. */
export type CustomersEntry = { key: string };

type View = { name: 'list' } | { name: 'detail' | 'form' | 'statement'; key: string } | { name: 'new' };

const matches = (customer: CustomerSummary, search: string) => (
  nameKey(`${customer.name} ${customer.details?.email ?? ''} ${customer.details?.phone ?? ''} ${customer.details?.notes ?? ''}`).includes(nameKey(search))
);

export function CustomersScreen({ entry, onDirtyChange }: { entry?: CustomersEntry; onDirtyChange: (dirty: boolean) => void }) {
  const { invoices, customers, activity, today } = useRecords();
  const { pushInner, replaceTarget, back } = useNav();
  const confirm = useConfirm();
  const run = useRun();
  const [stack, setStack] = useState<View[]>(() => [entry ? { name: 'detail', key: entry.key } : { name: 'list' }]);
  const [search, setSearch] = useState('');
  const all = useMemo(() => customerSummaries(invoices, customers, activity, today), [invoices, customers, activity, today]);
  const view = stack[stack.length - 1] ?? { name: 'list' };
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);
  useEffect(() => { if (view.name !== 'list') window.scrollTo(0, 0); }, [view]);

  const open = (next: View) => {
    setStack((views) => [...views, next]);
    pushInner(() => setStack((views) => views.slice(0, -1)), { screen: 'customers', ...('key' in next && { entry: { key: next.key } }) });
  };

  if (view.name === 'list') {
    const shown = all.filter((customer) => matches(customer, search));
    return (
      <div className="inv-view" key="list">
        <PageHeader title="Customers" actions={<Button icon="plus" onClick={() => open({ name: 'new' })}>Add customer</Button>} />
        {all.length === 0 ? (
          <EmptyState title="No customers yet">Anyone you add an invoice for appears here, with what they owe and how they usually pay.</EmptyState>
        ) : <>
          <div className="inv-tools">
            <div className="inv-search">
              <Icon name="search" />
              <input className="input" type="search" aria-label="Search customers" placeholder="Search name, email, phone or notes" autoComplete="off" spellCheck={false}
                value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          </div>
          <p className="sr-only" role="status">{shown.length} shown</p>
          {shown.length === 0 ? <EmptyState title="Nothing matches that search" action={<Button onClick={() => setSearch('')}>Clear search</Button>} /> : (
            <ul className="cust-list">
              {shown.map((customer) => (
                <li key={customer.key}>
                  <button type="button" className="cust-row" onClick={() => open({ name: 'detail', key: customer.key })}>
                    <span className="cust-row__name"><strong>{customer.name}</strong><span className="small muted num">{customer.invoiceCount} {customer.invoiceCount === 1 ? 'invoice' : 'invoices'}</span></span>
                    <span className="small"><Habit customer={customer} /></span>
                    <span className="cust-row__sum num">
                      {customer.owed.length ? <><strong><Totals totals={customer.owed} /></strong><span className="small muted">{customer.overdue.length > 0 ? <><Totals totals={customer.overdue} /> overdue</> : 'none overdue'}</span></> : <span className="muted">Nothing owed</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>}
      </div>
    );
  }

  if (view.name === 'new') {
    return <CustomerForm onCancel={back} onDirtyChange={onDirtyChange} onSaved={(saved) => {
      const key = nameKey(saved.name);
      setStack((views) => [...views.slice(0, -1), { name: 'detail', key }]);
      replaceTarget({ screen: 'customers', entry: { key } });
    }} />;
  }

  const customer = all.find(({ key }) => key === view.key);
  if (!customer) {
    return <>
      <PageHeader title="Customer not found" back={{ label: 'Back', onClick: back }} />
      <EmptyState title="This customer is no longer here" action={<Button onClick={back}>Go back</Button>}>The last invoice for them may have been deleted or renamed.</EmptyState>
    </>;
  }
  const own = invoices.filter(({ customerName }) => nameKey(customerName) === customer.key);

  if (view.name === 'form') {
    return <CustomerForm existing={customer} invoices={own} onCancel={back} onDirtyChange={onDirtyChange} onSaved={(saved) => {
      // A new name is a new key, for this view and for the one it returns to.
      const key = nameKey(saved.name);
      setStack((views) => views.map((one) => ('key' in one && one.key === customer.key ? { ...one, key } : one)));
      onDirtyChange(false);
      back();
    }} />;
  }
  if (view.name === 'statement') return <StatementView customer={customer} invoices={own} today={today} onBack={back} />;

  const forget = async () => {
    if (!customer.details || !(await confirm({
      title: 'Delete the saved details?', confirmLabel: 'Delete details', danger: true,
      body: customer.invoiceCount ? 'The address, GSTIN, terms and notes go. The invoices stay, and so does the customer in this list.' : 'This customer has no invoices, so they leave this list.',
    }))) return;
    const id = customer.details.id;
    if (await run(() => deleteItem(id), 'Details deleted') && !customer.invoiceCount) back();
  };
  return (
    <CustomerDetail
      customer={customer} invoices={own} activity={activity} today={today} onBack={back}
      onEdit={() => open({ name: 'form', key: customer.key })} onStatement={() => open({ name: 'statement', key: customer.key })}
      onForget={() => void forget()}
    />
  );
}

export const Totals = ({ totals }: { totals: MoneyTotal[] }) => totals.map(({ currency, amountMinor }) => formatMoney(amountMinor, currency)).join(' + ');

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
export function habitText({ usualDaysLate: late }: CustomerSummary): string {
  if (late === undefined) return 'Too few paid invoices to tell how they pay';
  if (late === 0) return 'Usually pays on the due date';
  return late > 0 ? `Usually pays ${days(late)} late` : `Usually pays ${days(-late)} early`;
}
export function Habit({ customer }: { customer: CustomerSummary }) {
  const broken = customer.brokenPromises;
  return (
    <span className="cust-habit">
      {customer.usualDaysLate !== undefined && <span className={customer.paysLate ? 'cust-flag' : 'muted'}>{customer.paysLate && <Icon name="warn" size={14} />}{habitText(customer)}</span>}
      {broken > 0 && <span className="cust-flag"><Icon name="warn" size={14} />{broken} {broken === 1 ? 'promise' : 'promises'} not kept</span>}
    </span>
  );
}
