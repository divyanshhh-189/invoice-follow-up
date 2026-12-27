import { useMemo, useState } from 'react';
import { messageOf } from '../../app/messageOf';
import { useUndoToast } from '../../app/useUndo';
import { formatDate, formatMoney, importInvoices, type Invoice } from '../../data';
import { Button, Checkbox, Notice, PageHeader, SelectField, StatusMark, TextField, useToast } from '../../ui';
import { CURRENCIES, latestOwnInvoice } from '../invoices/formModel';
import { decodeText, parseCsv } from './csvFile';
import { readXlsx, type Sheet } from './xlsx';
import {
  FIELDS, findHeader, guessDateOrder, guessMapping, planImport,
  type DateOrder, type Field, type Mapping, type PlannedRow,
} from './importModel';
import './import.css';

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 5000;
/** More than this is slow to show and nobody reads it. */
const SHOWN = 50;

const count = (n: number, one = 'invoice', many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

interface Props {
  invoices: Invoice[];
  today: string;
  onBack: () => void;
  onDone: () => void;
  onDirtyChange: (dirty: boolean) => void;
}

interface Table { rows: string[][]; header: number; }

/** Reads the file on this device, shows what each row would become, and saves only on the last click. */
export function ImportScreen({ invoices, today, onBack, onDone, onDirtyChange }: Props) {
  const toast = useToast();
  const toastWithUndo = useUndoToast();
  const latest = useMemo(() => latestOwnInvoice(invoices), [invoices]);
  const [table, setTable] = useState<Table>();
  /** Of an Excel file with more than one sheet in use. */
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [sheet, setSheet] = useState(0);
  const [mapping, setMapping] = useState<Mapping>({});
  const [order, setOrder] = useState<DateOrder>();
  const [currency, setCurrency] = useState(latest?.currency ?? 'INR');
  const [term, setTerm] = useState('30');
  const [useInstructions, setUseInstructions] = useState(true);
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);

  const openFile = async (file: File | undefined) => {
    if (!file) return;
    const fail = (text: string) => { setFailure(text); setTable(undefined); onDirtyChange(false); };
    setSheets([]);
    setSheet(0);
    if (/\.(xls|xlsb|ods|numbers)$/i.test(file.name)) {
      fail('This kind of spreadsheet can’t be read here. Open it in your spreadsheet program, choose Save As, and pick “Excel Workbook (.xlsx)” or “CSV UTF-8”.');
      return;
    }
    if (file.size > MAX_BYTES) { fail('This file is larger than 5 MB. Split it into smaller files.'); return; }
    try {
      const buffer = await file.arrayBuffer();
      if (/\.xls[xm]$/i.test(file.name)) {
        const found = await readXlsx(buffer);
        if (!found.length) { fail('This workbook is empty.'); return; }
        setSheets(found);
        takeRows(found[0]!.rows);
      } else takeRows(parseCsv(decodeText(buffer)));
    } catch {
      fail('This file could not be read. Check that it opens in your spreadsheet program and has no password.');
    }
  };

  const takeRows = (rows: string[][]) => {
    const fail = (text: string) => { setFailure(text); setTable(undefined); onDirtyChange(false); };
    const header = findHeader(rows);
    const below = rows.slice(header + 1).filter((row) => row.some(Boolean)).length;
    if (below === 0) { fail('This file has no rows below its column names.'); return; }
    if (below > MAX_ROWS) { fail(`This file has more than ${MAX_ROWS} rows. Split it into smaller files.`); return; }
    setFailure('');
    setTable({ rows, header });
    setMapping(guessMapping(rows[header] ?? []));
    setOrder(undefined);
    onDirtyChange(true);
  };

  const guess = useMemo(() => {
    const columns = [mapping.issueDate, mapping.dueDate, mapping.paidOn].filter((at) => at !== undefined);
    return guessDateOrder((table?.rows.slice(table.header + 1) ?? []).flatMap((row) => columns.map((at) => row[at] ?? '')));
  }, [table, mapping]);

  const termDays = /^\d{1,3}$/.test(term.trim()) ? Number(term) : undefined;
  const missing = FIELDS.filter(({ field, required }) => required && mapping[field] === undefined);
  const planned = useMemo(() => (
    !table || missing.length > 0 || termDays === undefined ? [] : planImport(table.rows, table.header, {
      mapping, order: order ?? guess.order, currency, termDays,
      paymentInstructions: useInstructions ? latest?.paymentInstructions ?? '' : '',
    }, invoices, today)
  ), [table, missing.length, mapping, order, guess, currency, termDays, useInstructions, latest, invoices, today]);

  const ready = planned.filter((row) => row.state === 'ready');
  const problems = planned.filter((row) => row.state === 'problem');
  const duplicates = planned.filter((row) => row.state === 'duplicate');

  const save = async () => {
    setBusy(true);
    try {
      const added = await importInvoices(ready.flatMap(({ item }) => (item ? [item] : [])));
      toastWithUndo(`${count(added)} imported`);
      onDirtyChange(false);
      onDone();
    } catch (error) {
      setBusy(false);
      toast(messageOf(error, 'The invoices could not be imported. Nothing was saved. Try again.'), { tone: 'error' });
    }
  };

  const header = table?.rows[table.header] ?? [];
  const sample = table?.rows.slice(table.header + 1).find((row) => row.some(Boolean)) ?? [];
  const pick = (field: Field, value: string) => {
    const next = { ...mapping };
    if (value === '') delete next[field];
    else next[field] = Number(value);
    setMapping(next);
  };
  const usedColumns = new Set(Object.values(mapping));
  const ignored = header.filter((name, at) => name && !usedColumns.has(at));

  return (
    <div className="imp">
      <PageHeader title="Import invoices" back={{ label: 'Back', onClick: onBack }} sub="Nothing is saved until you check the result and confirm." />

      <div className="imp__file">
        <TextField
          label="Excel or CSV file" type="file" accept=".xlsx,.xlsm,.csv,.tsv,.txt,text/csv"
          hint="The file is read on this device and is not uploaded. Older .xls files need saving as .xlsx first."
          onChange={(e) => void openFile(e.target.files?.[0])}
        />
        {sheets.length > 1 && (
          <SelectField label="Sheet" value={sheet} onChange={(e) => { const at = Number(e.target.value); setSheet(at); takeRows(sheets[at]?.rows ?? []); }}>
            {sheets.map(({ name }, at) => <option key={at} value={at}>{name}</option>)}
          </SelectField>
        )}
        {failure && <Notice tone="warn">{failure}</Notice>}
      </div>

      {table && (
        <>
          <section className="imp__section" aria-labelledby="imp-columns">
            <h2 id="imp-columns">Match the columns</h2>
            <p className="muted small">Column names were read from row {table.header + 1}.</p>
            <div className="imp__grid">
              {FIELDS.map(({ field, label, required }) => {
                const at = mapping[field];
                return (
                  <SelectField
                    key={field} label={label} optional={!required} value={at ?? ''}
                    error={required && at === undefined ? 'Pick a column.' : undefined}
                    hint={at !== undefined && sample[at] ? <span className="imp__sample">First row: {sample[at]}</span> : undefined}
                    onChange={(e) => pick(field, e.target.value)}
                  >
                    <option value="">Not in this file</option>
                    {header.map((name, index) => <option key={index} value={index}>{name || `Column ${index + 1}`}</option>)}
                  </SelectField>
                );
              })}
            </div>
            {ignored.length > 0 && <p className="small muted imp__sample">Not imported: {ignored.join(', ')}.</p>}
          </section>

          <section className="imp__section" aria-labelledby="imp-rules">
            <h2 id="imp-rules">Fill the gaps</h2>
            <div className="imp__grid">
              <SelectField
                label="Dates like 03/04/2026 mean" value={order ?? guess.order} onChange={(e) => setOrder(e.target.value as DateOrder)}
                hint={guess.certain ? undefined : 'Every date in this file fits both. Check this one.'}
              >
                <option value="dmy">3 April, day first</option>
                <option value="mdy">4 March, month first</option>
              </SelectField>
              <SelectField label="Currency when none is given" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {(CURRENCIES.includes(currency) ? CURRENCIES : [currency, ...CURRENCIES]).map((code) => <option key={code} value={code}>{code}</option>)}
              </SelectField>
              <TextField
                label="Days to pay when there is no due date" inputMode="numeric" className="num" value={term}
                error={termDays === undefined ? 'Enter a number of days, such as 30.' : undefined} onChange={(e) => setTerm(e.target.value)}
              />
            </div>
            {(mapping.received !== undefined || mapping.tds !== undefined) && (
              <p className="small muted">Payments without a date are recorded on the issue date.</p>
            )}
            {latest?.paymentInstructions && (
              <Checkbox
                label="Use the payment instructions from my last invoice where the file has none"
                checked={useInstructions} onChange={(e) => setUseInstructions(e.target.checked)}
              />
            )}
          </section>

          <section className="imp__section" aria-labelledby="imp-check">
            <h2 id="imp-check">Check the result</h2>
            {missing.length > 0 ? <p className="muted">Pick a column for {missing.map(({ label }) => label.toLowerCase()).join(', ')} to see the result.</p> : (
              <>
                <p role="status" className="num">
                  <strong>{count(ready.length)} ready</strong>
                  {duplicates.length > 0 && `, ${duplicates.length} already in the app or repeated in the file`}
                  {problems.length > 0 && `, ${count(problems.length, 'row')} with a problem`}.
                </p>
                {problems.length > 0 && (
                  <Notice tone="warn" title="These rows will be left out">
                    <ul className="imp__problems">
                      {problems.slice(0, SHOWN).map((row) => <li key={row.row}><strong className="num">Row {row.row}</strong> {nameOf(row)}{row.problems.join(' ')}</li>)}
                    </ul>
                    {problems.length > SHOWN && <p>And {problems.length - SHOWN} more.</p>}
                    <p>Fix them in the file and import it again. Invoices already added are skipped.</p>
                  </Notice>
                )}
                {ready.length > 0 && <Preview rows={ready} />}
                {duplicates.length > 0 && (
                  <details>
                    <summary>Skipped, because the customer already has that invoice number ({duplicates.length})</summary>
                    <ul className="imp__problems">
                      {duplicates.slice(0, SHOWN).map((row) => <li key={row.row}><strong className="num">Row {row.row}</strong> {row.customer}, {row.number}</li>)}
                    </ul>
                    {duplicates.length > SHOWN && <p>And {duplicates.length - SHOWN} more.</p>}
                  </details>
                )}
              </>
            )}
          </section>
        </>
      )}

      <div className="inv-form__foot">
        {table && <Button variant="primary" busy={busy} disabled={ready.length === 0} onClick={() => void save()}>Import {count(ready.length)}</Button>}
        <Button onClick={onBack}>Cancel</Button>
      </div>
    </div>
  );
}

const nameOf = (row: PlannedRow) => {
  const known = [row.customer, row.number].filter(Boolean).join(', ');
  return known && `${known}: `;
};

function Preview({ rows }: { rows: PlannedRow[] }) {
  return (
    <>
      <ul className="imp__preview" aria-label="Invoices to import">
        {rows.slice(0, SHOWN).map(({ row, item, left }) => {
          if (!item) return null;
          const { invoice, payment } = item;
          const money = (minor: number) => formatMoney(minor, invoice.currency);
          const status = invoice.statusOverride;
          return (
            <li key={row}>
              <span><strong>{invoice.customerName}</strong><span className="inv-minor num">{invoice.number}</span></span>
              <span className="small num">Issued {formatDate(invoice.issueDate)}<br />Due {formatDate(invoice.dueDate)}</span>
              <span className="imp__money num">
                <strong>{money(invoice.amountMinor)}</strong>
                {status && <span className="small"><StatusMark status={status} /></span>}
                {payment && payment.receivedMinor > 0 && <span className="inv-minor">{money(payment.receivedMinor)} received</span>}
                {payment && payment.tdsMinor > 0 && <span className="inv-minor">{money(payment.tdsMinor)} TDS</span>}
              </span>
              {left.length > 0 && <span className="imp__left small muted">{left.join(' ')}</span>}
            </li>
          );
        })}
      </ul>
      {rows.length > SHOWN && <p className="small muted">The first {SHOWN} of {rows.length} are shown.</p>}
    </>
  );
}
