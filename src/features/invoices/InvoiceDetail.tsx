import { useEffect, useMemo, useState } from 'react';
import {
  balanceOf, deleteInvoice, formatDate, formatMoney, isCovered, lateFee, nameKey, nextAction, paidSoFar, saveInvoice, setArchived, setStatus, statusOf, suggestedFollowUp,
  type Activity, type Invoice, type InvoiceStatus,
} from '../../data';
import { Button, Loading, Menu, Notice, PageHeader, StatusMark, relativeDay, statusLabels, useConfirm } from '../../ui';
import { useNav } from '../../app/nav';
import { useRecords } from '../../app/records';
import { UpiCode } from '../upi/UpiCode';
import { canPayByUpi } from '../upi/upi';
import { ActivityLog } from './ActivityLog';
import { Attachments } from './Attachments';
import { DateEditor } from './DateEditor';
import { Payments } from './Payments';
import { RepeatDialog } from './Repeats';
import { dueTiming } from './timing';
import { useRun } from './useRun';

interface Props {
  invoice: Invoice;
  /** Everyone's activity; this screen picks out its own. */
  activity: Activity[];
  today: string;
  onBack: () => void;
  onEdit: () => void;
  onCompose: () => void;
  onPrint: () => void;
  onDirtyChange: (dirty: boolean) => void;
}

const STATUSES: InvoiceStatus[] = ['draft', 'upcoming', 'due', 'overdue', 'paid'];

export function InvoiceDetail({ invoice, activity, today, onBack, onEdit, onCompose, onPrint, onDirtyChange }: Props) {
  const confirm = useConfirm();
  const { business, attachments } = useRecords();
  const { go } = useNav();
  const [repeating, setRepeating] = useState(false);
  const run = useRun();
  const [editing, setEditing] = useState<'follow-up' | 'paid-on'>();
  /** The date editor that was open last: its button takes the focus back. */
  const [closed, setClosed] = useState<'follow-up' | 'paid-on'>();
  const closeEditor = () => { setClosed(editing); setEditing(undefined); };
  const [deleting, setDeleting] = useState(false);
  /** The note and the payment form share one leave guard. */
  const [noteDirty, setNoteDirty] = useState(false);
  const [paymentDirty, setPaymentDirty] = useState(false);
  useEffect(() => { onDirtyChange(noteDirty || paymentDirty); }, [noteDirty, paymentDirty, onDirtyChange]);

  const own = useMemo(() => activity.filter((entry) => entry.invoiceId === invoice.id), [activity, invoice.id]);
  const status = statusOf(invoice, today);
  const byDates = statusOf({ ...invoice, statusOverride: undefined }, today);
  const action = nextAction(invoice, own, today);
  const suggested = suggestedFollowUp({ ...invoice, nextFollowUp: undefined }, own, today);
  const followUp = invoice.nextFollowUp ?? suggested;
  // Matches statusOf: an "upcoming" or "due" set by the due date gives way to overdue after it.
  const willLapse = (status === 'upcoming' || status === 'due') 
    && invoice.statusSetOn !== undefined && invoice.statusSetOn <= invoice.dueDate;
  const tracked = !invoice.archived && status !== 'draft' && status !== 'paid';
  const covered = isCovered(invoice);
  const balance = balanceOf(invoice);
  const { receivedMinor, tdsMinor } = paidSoFar(invoice);
  const money = (minor: number) => formatMoney(minor, invoice.currency);
  const fee = business?.lateFee ? lateFee(invoice, business.lateFee, today) : 0;
  const files = attachments.filter(({ invoiceId }) => invoiceId === invoice.id);
  const partly = balance > 0 && balance < invoice.amountMinor;

  const change = (next: InvoiceStatus | 'auto', done: string) => run(() => setStatus([invoice.id], next), done);

  const remove = async () => {
    const ok = await confirm({
      title: 'Delete this invoice?',
      body: `The invoice, its activity log${files.length ? ' and its files' : ''} are removed from this device. ${files.length ? 'This cannot be undone.' : 'You can undo it only until your next change.'} To keep the record, archive it instead.`,
      confirmLabel: 'Delete invoice', danger: true,
    });
    if (!ok) return;
    setDeleting(true);
    if (await run(() => deleteInvoice(invoice.id), 'Invoice deleted')) { onDirtyChange(false); onBack(); }
    else setDeleting(false);
  };

  const archive = (archived: boolean) =>
    run(() => setArchived([invoice.id], archived), archived ? 'Invoice archived' : 'Invoice restored');

  if (deleting) return <Loading label="Deleting the invoice" />;

  const primary = invoice.archived ? <Button variant="primary" onClick={() => void archive(false)}>Restore from archive</Button>
    : status === 'draft' ? <Button variant="primary" onClick={() => void change('auto', 'Invoice issued. Its due date is now tracked')}>Mark as issued</Button>
    : covered ? null
    : status === 'paid' ? <Button onClick={() => void change('auto', 'Invoice reopened')}>Reopen</Button>
    : <Button variant="primary" onClick={onCompose}>Prepare reminder</Button>;

  return (
    <article className="inv-detail">
      <PageHeader
        title={invoice.customerName}
        sub={<span className="num">Invoice {invoice.number}{invoice.isSample && <span className="inv-sample">Sample</span>}</span>}
        back={{ label: 'Back', onClick: onBack }}
        actions={<>
          {primary}
          {tracked && <Button icon="check" onClick={() => void change('paid', 'Marked paid')}>Mark paid</Button>}
          <Button icon="edit" onClick={onEdit}>Edit</Button>
          <Menu label="More actions" items={[
            ...(invoice.lines ? [{ label: 'Print or save as PDF', icon: 'print' as const, onSelect: onPrint }] : []),
            { label: 'Repeat this invoice', icon: 'repeat' as const, onSelect: () => setRepeating(true) },
            { label: 'See this customer', icon: 'customers' as const, onSelect: () => go({ screen: 'customers', entry: { key: nameKey(invoice.customerName) } }) },
            ...(invoice.archived ? [] : [{ label: 'Archive', icon: 'archive' as const, onSelect: () => void archive(true) }]),
            { label: 'Delete', icon: 'trash' as const, danger: true, onSelect: () => void remove() },
          ]} />
        </>}
      />

      {invoice.archived && <Notice title="Archived">This invoice is left out of the overview and the everyday filters.</Notice>}

      <div className="inv-headline">
        <p className="inv-amount num">{money(partly ? balance : invoice.amountMinor)}{partly && <span className="inv-amount__of"> left to pay</span>}</p>
        {partly && (
          <p className="num">
            Of {money(invoice.amountMinor)}, {[receivedMinor > 0 && `${money(receivedMinor)} received`, tdsMinor > 0 && `${money(tdsMinor)} TDS deducted`].filter(Boolean).join(' and ')}.
          </p>
        )}
        {fee > 0 && <p className="small num">Late fee so far: <strong>{money(fee)}</strong>, at {business?.lateFee?.percentPerYear}% a year. <span className="muted">It is not part of the amount.</span></p>}
        <div className="inv-headline__status">
          <StatusMark status={status} />
          <span className="muted num">{dueTiming(invoice, status, today)}</span>
          {!covered && <Menu label="Change status" align="start" trigger={{ text: 'Change status' }} items={[
            { label: `Follow the due date (${statusLabels[byDates]})`, onSelect: () => void change('auto', 'Status now follows the due date') },
            ...STATUSES.map((s) => ({
              label: statusLabels[s], disabled: s === status,
              onSelect: () => void change(s, `Status set to ${statusLabels[s].toLowerCase()}`),
            })),
          ]} />}
        </div>
        {covered && <p className="small muted">The recorded payments cover this invoice. To reopen it, remove a payment.</p>}
        {invoice.statusOverride === status && status !== 'paid' && status !== 'draft' && (
          <p className="small muted">
            You set this status by hand{invoice.statusSetOn && ` on ${formatDate(invoice.statusSetOn)}`}. {willLapse ? 'It changes to overdue once the due date has passed.' : 'It will not change with the due date.'}
          </p>
        )}
      </div>

      <div className="inv-columns">
        <div className="inv-main">
          {tracked && (
            <section className="inv-next" aria-labelledby="next-title">
              <h2 id="next-title">Next step</h2>
              {action.now && <p>{action.label}</p>}
              {editing === 'follow-up' ? (
                <DateEditor
                  label="Next follow-up" value={followUp} min={today} onClose={closeEditor}
                  onSave={(nextFollowUp) => run(() => saveInvoice({ ...invoice, nextFollowUp }), 'Follow-up date saved')}
                />
              ) : (
                <div className="row">
                  {followUp && (
                    <span className="num">
                      Follow up on <strong>{formatDate(followUp)}</strong>, {relativeDay(followUp, today)}
                      <span className="muted"> ({invoice.nextFollowUp ? 'your date' : 'suggested'})</span>
                    </span>
                  )}
                  <Button small variant="quiet" autoFocus={closed === 'follow-up'} onClick={() => setEditing('follow-up')}>Change date</Button>
                  {invoice.nextFollowUp && suggested && (
                    <Button small variant="quiet" onClick={() => void run(() => saveInvoice({ ...invoice, nextFollowUp: undefined }), 'Using the suggested date')}>
                      Use suggested date
                    </Button>
                  )}
                </div>
              )}
            </section>
          )}
          <Payments invoice={invoice} today={today} canAdd={tracked} onDirtyChange={setPaymentDirty} />
          {tracked && canPayByUpi(invoice, business, balance) && <UpiCode invoice={invoice} business={business} amountMinor={balance} />}
          <ActivityLog invoice={invoice} activity={own} today={today} onDirtyChange={setNoteDirty} />
        </div>

        <section className="inv-side" aria-labelledby="details-title">
          <h2 id="details-title">Details</h2>
          <dl className="inv-facts">
            <div><dt>Issued</dt><dd className="num">{formatDate(invoice.issueDate)}</dd></div>
            <div><dt>Due</dt><dd className="num">{formatDate(invoice.dueDate)}</dd></div>
            {status === 'paid' && (
              <div>
                <dt>Paid on</dt>
                <dd className="num">
                  {editing === 'paid-on' ? (
                    <DateEditor
                      label="Paid on" value={invoice.paidOn} max={today} onClose={closeEditor}
                      onSave={(paidOn) => run(() => saveInvoice({ ...invoice, paidOn }), 'Payment date saved')}
                    />
                  ) : (
                    <>
                      {invoice.paidOn ? formatDate(invoice.paidOn) : 'Not recorded'}{' '}
                      {!covered && <Button small variant="quiet" autoFocus={closed === 'paid-on'} onClick={() => setEditing('paid-on')} aria-label="Change payment date">Change</Button>}
                    </>
                  )}
                </dd>
              </div>
            )}
            <div><dt>Email</dt><dd>{invoice.customerEmail || <span className="muted">None</span>}</dd></div>
            <div><dt>Phone</dt><dd className="num">{invoice.customerPhone || <span className="muted">None</span>}</dd></div>
            {invoice.lines && <div><dt>Items</dt><dd className="num">{invoice.lines.map(({ description, quantity, unit }) => `${description}, ${quantity} ${unit}`.trim()).join('\n')}</dd></div>}
            <div><dt>Payment instructions</dt><dd>{invoice.paymentInstructions || <span className="muted">None</span>}</dd></div>
            <div><dt>Notes</dt><dd>{invoice.notes || <span className="muted">None</span>}</dd></div>
          </dl>
          <Attachments invoice={invoice} files={files} />
        </section>
      </div>
      {repeating && <RepeatDialog invoice={invoice} today={today} onClose={() => setRepeating(false)} />}
    </article>
  );
}
