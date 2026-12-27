import { useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { downloadFile } from '../../app/files';
import { useUndoToast } from '../../app/useUndo';
import {
  balanceOf, exportCsv, formatDate, formatMoney, listedAmount, setArchived, setStatus,
  type Activity, type Invoice, type InvoiceStatus,
} from '../../data';
import {
  Button, EmptyState, FilterTabs, Icon, IconButton, Menu, PageHeader, StatusMark, relativeDay, statusLabels, useConfirm,
} from '../../ui';
import {
  DEFAULT_DIRECTION, FILTER_TABS, PRESET_LABELS, buildRows, countByFilter, visibleRows,
  type InvoiceRow, type ListState, type SortKey,
} from './listModel';
import { dueTiming } from './timing';
import { useRun } from './useRun';

const SORTS: { value: SortKey; label: string }[] = [
  { value: 'due', label: 'Due date' },
  { value: 'customer', label: 'Customer' },
  { value: 'amount', label: 'Amount' },
  { value: 'follow-up', label: 'Last follow-up' },
];

const STATUSES: InvoiceStatus[] = ['draft', 'upcoming', 'due', 'overdue', 'paid'];

const count = (n: number) => `${n} ${n === 1 ? 'invoice' : 'invoices'}`;

interface Props {
  invoices: Invoice[];
  activity: Activity[];
  today: string;
  state: ListState;
  onStateChange: (state: ListState) => void;
  /** The invoice whose row gets focus when the list comes back. */
  focusId?: string;
  onAdd: () => void;
  onImport: () => void;
  onRepeats: () => void;
  /** Puts the cursor in the search field when the list opens. */
  startInSearch?: boolean;
  onOpen: (id: string) => void;
  onEdit: (id: string) => void;
  onCompose: (id: string) => void;
  /** Starts the reminders for these invoices, one after another. */
  onRemind: (ids: string[]) => void;
}

export function InvoiceList({ invoices, activity, today, state, onStateChange, focusId, onAdd, onImport, onRepeats, startInSearch, onOpen, onEdit, onCompose, onRemind }: Props) {
  const confirm = useConfirm();
  const run = useRun();
  const toastWithUndo = useUndoToast();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const table = useRef<HTMLTableElement>(null);

  const rows = useMemo(() => buildRows(invoices, activity, today), [invoices, activity, today]);
  const search = useDeferredValue(state.search);
  const visible = useMemo(() => visibleRows(rows, { ...state, search }, today), [rows, state, search, today]);

  const preset = PRESET_LABELS[state.filter];
  const tabs = useMemo(() => {
    const all = preset ? [{ value: state.filter, label: preset }, ...FILTER_TABS] : FILTER_TABS;
    const counts = countByFilter(rows, all.map((tab) => tab.value), today);
    return all.map((tab) => ({ ...tab, count: counts.get(tab.value) }));
  }, [rows, today, preset, state.filter]);

  // Bulk actions only ever touch rows that are on screen.
  const selected = visible.filter((row) => picked.has(row.invoice.id)).map((row) => row.invoice.id);
  const allSelected = visible.length > 0 && selected.length === visible.length;

  // After PageHeader has taken focus, hand it back to the row the user came from.
  useEffect(() => {
    if (startInSearch) document.getElementById('invoice-search')?.focus();
    else if (focusId) document.getElementById(`invoice-${focusId}`)?.focus();
  }, []); // Only when the list opens.

  const update = (patch: Partial<ListState>) => onStateChange({ ...state, ...patch });
  const sortBy = (sort: SortKey) => update(sort === state.sort
    ? { direction: state.direction === 'asc' ? 'desc' : 'asc' }
    : { sort, direction: DEFAULT_DIRECTION[sort] });

  const toggle = (id: string) => {
    const next = new Set(picked);
    if (!next.delete(id)) next.add(id);
    setPicked(next);
  };
  const clear = () => setPicked(new Set());

  const changeStatus = async (status: InvoiceStatus | 'auto') => {
    let keptPaid = 0;
    if (!(await run(async () => { ({ keptPaid } = await setStatus(selected, status)); }))) return;
    const kept = keptPaid > 0 ? `. ${count(keptPaid)} stayed paid, because recorded payments cover the amount` : '';
    toastWithUndo(`Status changed on ${count(selected.length - keptPaid)}${kept}`);
    clear();
  };
  const archive = async (archived: boolean) => {
    const done = archived ? `${count(selected.length)} archived` : `${count(selected.length)} restored`;
    if (await run(() => setArchived(selected, archived), done)) clear();
  };
  const exportSelected = async () => {
    const ok = await confirm({
      title: `Export ${count(selected.length)} as an unencrypted file?`,
      body: 'Anyone who can open the CSV file can read the customer and invoice details in it. It is saved to your downloads folder, outside this app\'s protection.',
      confirmLabel: 'Export unencrypted CSV',
    });
    if (!ok) return;
    await run(async () => downloadFile(await exportCsv(selected), `invoices-${today}.csv`), 'CSV file handed to your browser to save');
  };

  /** Up and down move between rows, as in a desktop list. */
  const onKeyDown = (event: KeyboardEvent) => {
    if (!(event.target instanceof HTMLElement) || !event.target.classList.contains('inv-open')) return;
    const all = [...(table.current?.querySelectorAll<HTMLElement>('.inv-open') ?? [])];
    const at = all.indexOf(event.target);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    all[to]?.focus();
  };

  const act = (row: InvoiceRow) => {
    const { id } = row.invoice;
    if (row.action.kind === 'finish-draft') onEdit(id);
    else if (row.action.kind === 'remind') onCompose(id);
    else onOpen(id);
  };

  const sortHeader = (sort: SortKey, label: string, className: string) => {
    const active = state.sort === sort;
    return (
      <th role="columnheader" scope="col" className={className} aria-sort={active ? (state.direction === 'asc' ? 'ascending' : 'descending') : undefined}>
        <button type="button" className="inv-sort" onClick={() => sortBy(sort)}>
          {label}
          <span className={active ? `inv-sort__mark inv-sort__mark--${state.direction}` : 'inv-sort__mark inv-sort__mark--off'} aria-hidden="true">
            <Icon name="down" size={12} />
          </span>
        </button>
      </th>
    );
  };

  return (
    <>
      <PageHeader title="Invoices" actions={<><Button icon="repeat" onClick={onRepeats}>Repeating</Button><Button icon="upload" onClick={onImport}>Import</Button></>} />

      {invoices.length === 0 ? (
        <EmptyState title="No invoices yet" action={<Button variant="primary" icon="plus" onClick={onAdd}>Add invoice</Button>}>
          Add your first invoice, or import an Excel or CSV file, and this list will show when each is due and what to do next.
        </EmptyState>
      ) : (
        <>
          <div className="inv-tools">
            <div className="inv-search">
              <Icon name="search" />
              <label className="sr-only" htmlFor="invoice-search">Search customer, number or notes</label>
              <input
                id="invoice-search" type="search" className="input" placeholder="Search customer, number or notes"
                autoComplete="off" autoCorrect="off" spellCheck={false}
                value={state.search} onChange={(e) => update({ search: e.target.value })}
              />
            </div>
            <div className="inv-sort-mobile">
              <label className="sr-only" htmlFor="invoice-sort">Sort by</label>
              <select id="invoice-sort" className="input" value={state.sort}
                onChange={(e) => sortBy(e.target.value as SortKey)}>
                {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
              <IconButton
                icon="sort" label={state.direction === 'asc' ? 'Reverse order, now ascending' : 'Reverse order, now descending'}
                onClick={() => sortBy(state.sort)}
              />
            </div>
          </div>

          <FilterTabs label="Show invoices" options={tabs} value={state.filter} onChange={(filter) => update({ filter })} />

          <p className="sr-only" role="status">{count(visible.length)} shown</p>

          {selected.length > 0 && (
            <div className="inv-bulk" role="region" aria-label="Actions for selected invoices">
              <strong className="num">{selected.length} selected</strong>
              {state.filter !== 'archived' && <Button variant="primary" icon="external" onClick={() => onRemind(selected)}>Remind selected</Button>}
              <Menu
                label="Change status" align="start" trigger={{ text: 'Change status' }}
                items={[
                  { label: 'Follow the due date', onSelect: () => void changeStatus('auto') },
                  ...STATUSES.map((status) => ({ label: statusLabels[status], onSelect: () => void changeStatus(status) })),
                ]}
              />
              {state.filter === 'archived'
                ? <Button icon="archive" onClick={() => void archive(false)}>Restore</Button>
                : <Button icon="archive" onClick={() => void archive(true)}>Archive</Button>}
              <Button icon="download" onClick={() => void exportSelected()}>Export CSV</Button>
              <Button variant="quiet" onClick={clear}>Clear selection</Button>
            </div>
          )}

          {visible.length === 0 ? (
            <NoMatches state={state} onReset={() => update({ search: '', filter: state.search ? state.filter : 'all' })} />
          ) : (
            <table role="table" className="inv-table" ref={table} onKeyDown={onKeyDown}>
              <caption className="sr-only">Invoices. Use the up and down arrow keys to move between rows.</caption>
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader" scope="col" className="inv-c-pick">
                    <label className="inv-pick">
                      <input
                        type="checkbox" checked={allSelected} aria-label="Select all invoices shown"
                        ref={(el) => { if (el) el.indeterminate = selected.length > 0 && !allSelected; }}
                        onChange={() => (allSelected ? clear() : setPicked(new Set(visible.map((row) => row.invoice.id))))}
                      />
                      <span className="inv-only-mobile" aria-hidden="true">Select all</span>
                    </label>
                  </th>
                  {sortHeader('due', 'Due', 'inv-c-due')}
                  {sortHeader('customer', 'Customer', 'inv-c-customer')}
                  {sortHeader('amount', 'Amount', 'inv-c-amount')}
                  <th role="columnheader" scope="col" className="inv-c-status">Status</th>
                  {sortHeader('follow-up', 'Last follow-up', 'inv-c-last')}
                  <th role="columnheader" scope="col" className="inv-c-next">Next step</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {visible.map((row) => (
                  <Row
                    key={row.invoice.id} row={row} today={today}
                    picked={picked.has(row.invoice.id)} onPick={() => toggle(row.invoice.id)}
                    onOpen={() => onOpen(row.invoice.id)} onAct={() => act(row)}
                  />
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </>
  );
}

function Row({ row, today, picked, onPick, onOpen, onAct }: {
  row: InvoiceRow; today: string; picked: boolean; onPick: () => void; onOpen: () => void; onAct: () => void;
}) {
  const { invoice, status, action } = row;
  const partly = balanceOf(invoice) > 0 && balanceOf(invoice) < invoice.amountMinor;
  // The whole row opens the invoice for a mouse. The customer name is the control for everyone else.
  const onClick = (event: MouseEvent) => {
    if (event.target instanceof Element && event.target.closest('button, label, input')) return;
    if (window.getSelection()?.toString()) return;
    onOpen();
  };
  return (
    <tr role="row" className={`inv-row inv-row--${status}${picked ? ' inv-row--picked' : ''}`} onClick={onClick}>
      <td role="cell" className="inv-c-pick">
        <label className="inv-pick">
          <input type="checkbox" checked={picked} onChange={onPick} aria-label={`Select invoice ${invoice.number}, ${invoice.customerName}`} />
        </label>
      </td>
      <td role="cell" className="inv-c-due num">
        <span className="inv-timing">{dueTiming(invoice, status, today)}</span>
        <span className="inv-minor">{status === 'paid' ? 'Due ' : ''}{formatDate(invoice.dueDate)}</span>
      </td>
      <td role="cell" className="inv-c-customer">
        <button type="button" id={`invoice-${invoice.id}`} className="inv-open" onClick={onOpen}>{invoice.customerName}</button>
        <span className="inv-minor num">
          {invoice.number}{invoice.isSample && <span className="inv-sample">Sample</span>}
        </span>
      </td>
      <td role="cell" className="inv-c-amount num">
        {formatMoney(listedAmount(invoice).amountMinor, invoice.currency)}
        {partly && <span className="inv-minor">left of {formatMoney(invoice.amountMinor, invoice.currency)}</span>}
      </td>
      <td role="cell" className="inv-c-status"><StatusMark status={status} /></td>
      <td role="cell" className="inv-c-last num muted">
        <span className="inv-only-mobile">Last follow-up </span>
        {row.lastFollowUp ? relativeDay(row.lastFollowUp, today) : 'None yet'}
      </td>
      <td role="cell" className="inv-c-next">
        {action.kind === 'none' || !action.now ? (
          <span className="muted">
            {action.label}
            {action.on && <span className="inv-minor">{relativeDay(action.on, today)}</span>}
          </span>
        ) : (
          <Button small onClick={onAct} aria-label={`${action.label}, invoice ${invoice.number}`}>{action.label}</Button>
        )}
      </td>
    </tr>
  );
}

function NoMatches({ state, onReset }: { state: ListState; onReset: () => void }) {
  if (state.search) {
    return (
      <EmptyState title="Nothing matches that search" action={<Button onClick={onReset}>Clear search</Button>}>
        Search looks at customer names, invoice numbers and notes within the filter you picked.
      </EmptyState>
    );
  }
  const messages: Partial<Record<ListState['filter'], string>> = {
    open: 'Every invoice is paid. Nothing needs following up.',
    overdue: 'No invoices are past their due date.',
    due: 'No invoices are due today.',
    upcoming: 'No invoices are waiting on a future due date.',
    draft: 'No drafts are waiting to be finished.',
    paid: 'No invoices are marked paid yet.',
    'due-soon': 'No invoices are due soon.',
    'recently-paid': 'No payments were recorded recently.',
    archived: 'Archived invoices are kept here, out of the way of daily work.',
    all: 'Every invoice is archived.',
  };
  return (
    <EmptyState title="Nothing here" action={state.filter !== 'all' && <Button onClick={onReset}>Show all invoices</Button>}>
      {messages[state.filter]}
    </EmptyState>
  );
}
