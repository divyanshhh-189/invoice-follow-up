import { useState } from 'react';
import { useNav } from '../../app/nav';
import { useRecords } from '../../app/records';
import { messageOf } from '../../app/messageOf';
import {
  daysBetween, deleteSamples, DUE_SOON_DAYS, formatMoney, listedAmount, nextAction, overview, RECENTLY_PAID_DAYS, statusOf,
  type Invoice, type NextAction, type OverviewGroup,
} from '../../data';
import type { InvoicesEntry } from '../invoices';
import { Button, EmptyState, formatLongDate, Icon, PageHeader, relativeDay, StatusMark, useConfirm, useToast } from '../../ui';
import { BackupNudge } from './BackupNudge';
import './overview.css';

const DO_NOW_LIMIT = 6;
const LATER_LIMIT = 4;

interface Task { invoice: Invoice; action: NextAction; }

export function OverviewScreen() {
  const { invoices, activity, today } = useRecords();
  const { go } = useNav();
  const active = invoices.filter((i) => !i.archived);
  const totals = overview(invoices, today);
  const tasks: Task[] = active.map((invoice) => ({ invoice, action: nextAction(invoice, activity, today) }));
  const now = tasks.filter((t) => t.action.now).sort((a, b) => a.invoice.dueDate.localeCompare(b.invoice.dueDate));
  const later = tasks.filter((t) => !t.action.now && t.action.on && t.action.kind !== 'none')
    .sort((a, b) => (a.action.on ?? '').localeCompare(b.action.on ?? '')).slice(0, LATER_LIMIT);
  const openList = (filter: Extract<InvoicesEntry, { view: 'list' }>['filter']) => go({ screen: 'invoices', entry: { view: 'list', filter } });
  const add = <Button variant="primary" icon="plus" onClick={() => go({ screen: 'invoices', entry: { view: 'new' } })}>Add invoice</Button>;

  if (invoices.length === 0) {
    return <>
      <PageHeader title={formatLongDate(today)} />
      <EmptyState title="Add your first invoice" action={add}>Once an invoice is here, this page shows what is overdue, what is due soon and who to contact next.</EmptyState>
    </>;
  }

  return <>
    <PageHeader title={formatLongDate(today)}
      sub={now.length === 0 ? 'Nothing needs you today.' : `${now.length} ${now.length === 1 ? 'invoice needs' : 'invoices need'} you today.`} />
    <BackupNudge />
    {invoices.some((i) => i.isSample) && <SampleNote />}

    <section aria-label="Summary" className="tally">
      <TallyRow label="Overdue" group={totals.overdue} alarm none="Nothing overdue" onOpen={() => openList('overdue')} />
      <TallyRow label={`Due within ${DUE_SOON_DAYS} days`} group={totals.dueSoon} none="Nothing due soon" onOpen={() => openList('due-soon')} />
      <TallyRow label={`Paid in the last ${RECENTLY_PAID_DAYS} days`} group={totals.recentlyPaid} none="No recent payments" onOpen={() => openList('recently-paid')} />
    </section>

    <section className="tasks" aria-labelledby="do-now">
      <div className="tasks__head">
        <h2 id="do-now">To do today</h2>
        <Button variant="quiet" small className="btn--flush" onClick={() => openList('all')}>See all invoices</Button>
      </div>
      {now.length === 0
        ? <p className="muted tasks__none">You are caught up. The next follow-ups are listed below when there are any.</p>
        : <TaskList tasks={now.slice(0, DO_NOW_LIMIT)} today={today} />}
      {now.length > DO_NOW_LIMIT && <p className="muted small tasks__none">{now.length - DO_NOW_LIMIT} more in the invoice list.</p>}
    </section>

    {later.length > 0 && (
      <section className="tasks" aria-labelledby="do-later">
        <div className="tasks__head"><h2 id="do-later">Coming up</h2></div>
        <TaskList tasks={later} today={today} later />
      </section>
    )}
  </>;
}

function TallyRow({ label, group, none, alarm, onOpen }: { label: string; group: OverviewGroup; none: string; alarm?: boolean; onOpen: () => void }) {
  const empty = group.count === 0;
  return (
    <button type="button" className={alarm && !empty ? 'tally__row tally__row--alarm' : 'tally__row'} onClick={onOpen}>
      <span className="tally__label">{label}</span>
      <span className="tally__count num">{empty ? none : `${group.count} ${group.count === 1 ? 'invoice' : 'invoices'}`}</span>
      <span className="tally__sum num">{group.totals.map((t) => <span key={t.currency}>{formatMoney(t.amountMinor, t.currency)}</span>)}</span>
      <span className="tally__go"><Icon name="back" /></span>
    </button>
  );
}

function TaskList({ tasks, today, later }: { tasks: Task[]; today: string; later?: boolean }) {
  const { go } = useNav();
  return (
    <ul className="task-list">
      {tasks.map(({ invoice, action }) => (
        <li key={invoice.id}>
          <button type="button" className="task" onClick={() => go({ screen: 'invoices', entry: { view: 'detail', id: invoice.id } })}>
            <span className="task__what">
              <span className="task__action">{action.label}</span>
              <span className="muted small">{invoice.customerName}, {invoice.number}</span>
            </span>
            <span className="task__when small">
              {later && action.on ? <span className="muted">{capital(relativeDay(action.on, today))}</span> : <><StatusMark status={statusOf(invoice, today)} /><span className="muted">{dueText(invoice, today)}</span></>}
            </span>
            <span className="task__amount num">{formatMoney(listedAmount(invoice).amountMinor, invoice.currency)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function SampleNote() {
  const confirm = useConfirm();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    if (!(await confirm({ title: 'Delete the sample invoices?', body: 'Only the fictional samples and their history are removed. Invoices you added stay.', confirmLabel: 'Delete samples', danger: true }))) return;
    setBusy(true);
    try { await deleteSamples(); toast('Sample invoices deleted'); }
    catch (error) { toast(messageOf(error, 'The samples could not be deleted. Try again.'), { tone: 'error' }); setBusy(false); }
  };
  return (
    <div className="sample-note">
      <p>This workspace includes sample invoices. The customers and amounts are fictional.</p>
      <Button variant="quiet" small className="btn--flush" busy={busy} onClick={() => void remove()}>Delete samples</Button>
    </div>
  );
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
function dueText(invoice: Invoice, today: string) {
  const days = daysBetween(invoice.dueDate, today);
  if (statusOf(invoice, today) === 'draft') return '';
  return days > 0 ? `${days} ${days === 1 ? 'day' : 'days'} late` : `Due ${relativeDay(invoice.dueDate, today)}`;
}
