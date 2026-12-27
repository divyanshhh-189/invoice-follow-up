import { useMemo } from 'react';
import { useNav } from '../../app/nav';
import { useRecords } from '../../app/records';
import { AGE_LABELS, ageing, forecast, formatDate, formatMoney, nameKey, type ForecastGroup } from '../../data';
import { Button, EmptyState, PageHeader } from '../../ui';
import { Totals } from '../customers';
import './reports.css';

/** Two questions: who owes what for how long, and what should come in when. */
export function ReportsScreen() {
  const { invoices, activity, today } = useRecords();
  const { go } = useNav();
  const rows = useMemo(() => ageing(invoices, today), [invoices, today]);
  const { weeks, undated, later } = useMemo(() => forecast(invoices, activity, today), [invoices, activity, today]);
  const currencies = [...new Set(rows.map(({ currency }) => currency))];

  if (rows.length === 0) {
    return <>
      <PageHeader title="Reports" />
      <EmptyState title="Nobody owes you anything" action={<Button onClick={() => go({ screen: 'invoices' })}>See invoices</Button>}>Once an issued invoice is waiting for payment, this page shows how long it has been owed and when the money may come in.</EmptyState>
    </>;
  }
  return <>
    <PageHeader title="Reports" sub="Drafts, paid and archived invoices are left out." />
    <section className="rep" aria-labelledby="rep-age">
      <h2 id="rep-age">Who owes what, by days past due</h2>
      {currencies.map((currency) => {
        const own = rows.filter((row) => row.currency === currency);
        const sum = (index: number) => own.reduce((total, { buckets }) => total + (buckets[index] ?? 0), 0);
        const money = (minor: number) => (minor ? formatMoney(minor, currency) : <span className="muted" aria-label="none">–</span>);
        return (
          <div key={currency} className="rep__scroll" role="region" aria-label={`Amounts owed in ${currency}`} tabIndex={0}>
            <table className="rep__table num">
              <thead><tr><th scope="col">Customer</th>{AGE_LABELS.map((label) => <th key={label} scope="col">{label}</th>)}<th scope="col">Total</th></tr></thead>
              <tbody>
                {own.map(({ customer, buckets, totalMinor }) => (
                  <tr key={customer}>
                    <th scope="row"><button type="button" className="inv-open" onClick={() => go({ screen: 'customers', entry: { key: nameKey(customer) } })}>{customer}</button></th>
                    {buckets.map((minor, index) => <td key={index} className={index > 0 && minor ? 'rep__late' : undefined}>{money(minor)}</td>)}
                    <td><strong>{money(totalMinor)}</strong></td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><th scope="row">Total</th>{AGE_LABELS.map((label, index) => <td key={label}>{money(sum(index))}</td>)}<td>{money(own.reduce((total, row) => total + row.totalMinor, 0))}</td></tr></tfoot>
            </table>
          </div>
        );
      })}
    </section>

    <section className="rep" aria-labelledby="rep-cash">
      <h2 id="rep-cash">Cash you can expect</h2>
      <p className="muted small rep__how">An estimate. It uses the date a customer promised, or else the due date, moved later for customers who usually pay late.</p>
      <dl className="rep__weeks">
        {weeks.map((week, index) => <Line key={week.from} label={index === 0 ? 'This week' : index === 1 ? 'Next week' : 'Week'} dates={week.from === week.to ? formatDate(week.from) : `${formatDate(week.from)} to ${formatDate(week.to)}`} group={week} />)}
        <Line label="Later" dates={`After ${formatDate(weeks.at(-1)!.to)}`} group={later} />
        <Line label="No date to go by" dates="Already late, with no promise for a day still to come" group={undated} />
      </dl>
    </section>
  </>;
}

function Line({ label, dates, group }: { label: string; dates: string; group: ForecastGroup }) {
  const count = group.ids.length;
  return (
    <div>
      <dt>{label}<span className="inv-minor num">{dates}</span></dt>
      <dd className="num">{count ? <><strong><Totals totals={group.totals} /></strong><span className="inv-minor">{count} {count === 1 ? 'invoice' : 'invoices'}</span></> : <span className="muted">Nothing expected</span>}</dd>
    </div>
  );
}
