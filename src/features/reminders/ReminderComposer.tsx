import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  addActivity, lateFee, formatMoney, nextAction, saveSettings, type Activity, type Invoice, type ReminderStage,
} from '../../data';
import { draftForm } from '../../app/Leftovers';
import { useRecords } from '../../app/records';
import { useDraft } from '../../app/useDraft';
import { useSettings } from '../../app/useSettings';
import { Button, Checkbox, Icon, Notice, PageHeader, SelectField, TextField, useConfirm, useToast } from '../../ui';
import { useRun } from '../invoices/useRun';
import {
  LINK_SAFE_LENGTH, STAGES, draftReminder, fillTemplate, mailtoLink, replaceSignOff, smsLink, stageWarning, toTemplate, valuesFor, whatsappLink,
  type ReminderDraft, type Wording,
} from './templates';
import { TemplateDialog } from './TemplateDialog';
import './reminders.css';

interface Props {
  invoice: Invoice;
  /** Everyone's activity; the composer picks out its own. */
  activity: Activity[];
  today: string;
  /** Unsaved wording kept from an earlier visit. */
  resume?: unknown;
  senderName: string;
  onSenderNameChange: (name: string) => void;
  onBack: () => void;
  onDirtyChange: (dirty: boolean) => void;
  /** Set when this is one of several reminders in a row. */
  queue?: { position: number; total: number; onNext: () => void };
}

/** Prepares a message. It can copy it or hand it to a mail app, but it never sends one or says it did. */
export function ReminderComposer({ invoice, activity, today, resume, senderName, onSenderNameChange, onBack, onDirtyChange, queue }: Props) {
  const kept = resume as { stage: ReminderStage; edited: ReminderDraft } | undefined;
  const { templates, business } = useRecords();
  const { wording: language } = useSettings();
  const confirm = useConfirm();
  const toast = useToast();
  const run = useRun();
  const ids = useId();
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [stage, setStage] = useState<ReminderStage>(() => kept?.stage ?? nextAction(invoice, activity, today).stage ?? 'after-due');
  /** Set once the user changes the wording. Until then the template is shown as it stands. */
  const [edited, setEdited] = useState<ReminderDraft | undefined>(kept?.edited);
  /** One of the user's own templates, instead of the built-in wording. */
  const [ownId, setOwnId] = useState<string>();
  const [withFee, setWithFee] = useState(false);
  const [saving, setSaving] = useState<ReminderDraft>();
  const [taken, setTaken] = useState(false);
  const [recorded, setRecorded] = useState(false);
  const [recording, setRecording] = useState(false);

  const fee = business?.lateFee ? lateFee(invoice, business.lateFee, today) : 0;
  const own = templates.find(({ id }) => id === ownId);
  const input = useMemo(
    () => ({ invoice, activity, today, senderName, lateFeeMinor: withFee ? fee : undefined }), [invoice, activity, today, senderName, withFee, fee],
  );
  const template = useMemo(
    () => (own ? fillTemplate(own, valuesFor({ ...input, lateFeeMinor: fee })) : draftReminder(stage, input, language)), [own, stage, input, language, fee],
  );
  const draft = edited ?? template;
  const unsaved = edited !== undefined && !taken;
  useEffect(() => { onDirtyChange(unsaved); }, [unsaved, onDirtyChange]);
  useDraft(draftForm.reminder(invoice.id), { stage, edited }, unsaved);

  // Grow the letter with its text, so the whole message can be read at once.
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [draft.body]);

  /** Changed wording is a new message: preparing or sending the last one says nothing about it. */
  const startOver = () => { setTaken(false); setRecorded(false); };
  const edit = (patch: Partial<ReminderDraft>) => { setEdited({ ...draft, ...patch }); startOver(); };

  const pickStage = async (next: ReminderStage) => {
    if (next === stage || !(await mayReplace())) return;
    setStage(next);
    setOwnId(undefined);
  };
  /** Clears changed wording, once the user agrees. */
  const mayReplace = async () => {
    if (edited && !(await confirm({
      title: 'Replace your wording?', body: 'This starts again from the template, so your changes to the message go.',
      confirmLabel: 'Replace wording', cancelLabel: 'Keep mine',
    }))) return false;
    setEdited(undefined);
    startOver();
    return true;
  };
  const pickWording = async (value: string) => {
    if (!(await mayReplace())) return;
    if (value === 'en' || value === 'hi') { setOwnId(undefined); saveSettings({ wording: value satisfies Wording }); } else setOwnId(value);
  };
  const toggleFee = async (on: boolean) => { if (await mayReplace()) setWithFee(on); };
  const forStage = templates.filter((one) => one.stage === stage);

  const rename = (name: string) => {
    if (edited) setEdited({ ...edited, body: replaceSignOff(edited.body, senderName, name) });
    onSenderNameChange(name);
  };

  /** Logged once per message, as prepared and nothing more. */
  const logPrepared = async (how: string) => {
    if (taken) return;
    setTaken(true);
    const label = STAGES.find((s) => s.value === stage)?.label.toLowerCase();
    await run(() => addActivity({ invoiceId: invoice.id, kind: 'reminder-prepared', text: `Type: ${label}. ${how}` }));
  };

  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      bodyRef.current?.focus();
      bodyRef.current?.select();
      toast('Your browser blocked copying. The message is selected, so copy it with your keyboard.', { tone: 'error' });
      return false;
    }
    toast(done);
    return true;
  };
  const copyMessage = async () => {
    if (await copy(draft.body, 'Message copied. It has not been sent')) await logPrepared('Copied to the clipboard.');
  };

  /**
   * Builds the link here, on the click, and drops it straight after. Hindi letters take nine characters each in a
   * link, so many messages don't fit. Those are copied instead, and the app opens for the user to paste.
   */
  const openApp = async (linkFor: (body: string) => string, app: string) => {
    const whole = linkFor(draft.body);
    const paste = whole.length > LINK_SAFE_LENGTH;
    const link = paste ? linkFor('') : whole;
    if (link.length > LINK_SAFE_LENGTH) {
      toast(`The subject is too long to open in ${app}. Shorten it, or copy the message.`, { tone: 'error' });
      return;
    }
    if (paste && !(await copy(draft.body, `Message copied. Paste it in ${app}, as it is too long to fill in for you`))) return;
    const anchor = document.createElement('a');
    anchor.href = link;
    anchor.rel = 'noreferrer';
    // The page stays open, but browsers treat this as leaving and would warn about unsaved wording.
    onDirtyChange(false);
    anchor.click();
    void logPrepared(paste ? `Copied to paste in ${app}.` : `Handed to ${app}.`);
  };
  const openMail = () => openApp((body) => mailtoLink(invoice.customerEmail, { ...draft, body }), 'the email app');
  const openWhatsapp = () => openApp((body) => whatsappLink(invoice.customerPhone, body), 'WhatsApp');
  const openMessages = () => openApp((body) => smsLink(invoice.customerPhone, body), 'the messages app');

  const recordSent = async () => {
    setRecording(true);
    const ok = await run(
      () => addActivity({ invoiceId: invoice.id, kind: 'contact-recorded', text: `Sent a reminder: ${draft.subject}` }),
      'Recorded as sent by you',
    );
    setRecording(false);
    setRecorded(ok);
  };

  const warning = stageWarning(stage, invoice, today);

  return (
    <div className="rem">
      <PageHeader
        title="Prepare a reminder" back={{ label: 'Back', onClick: onBack }}
        sub={<span className="num">{invoice.customerName}, invoice {invoice.number}</span>}
      />

      {queue && (
        <div className="rem-queue">
          <strong className="num" role="status">Reminder {queue.position} of {queue.total}</strong>
          <Button small onClick={queue.onNext}>{queue.position === queue.total ? 'Finish' : taken ? 'Next invoice' : 'Skip'}</Button>
        </div>
      )}

      <fieldset className="rem-stages">
        <legend className="sr-only">Type of reminder</legend>
        {STAGES.map((s) => (
          <label key={s.value} className="rem-stage">
            <input type="radio" name={`${ids}-stage`} checked={stage === s.value} onChange={() => void pickStage(s.value)} />
            <span><strong>{s.label}</strong><span className="muted small">{s.hint}</span></span>
          </label>
        ))}
      </fieldset>

      {warning && <Notice tone="warn">{warning}</Notice>}

      <div className="rem-wording">
        <SelectField label="Wording" value={own?.id ?? language} onChange={(e) => void pickWording(e.target.value)}>
          <option value="en">English</option>
          <option value="hi" lang="hi">हिन्दी (Hindi)</option>
          {forStage.length > 0 && <optgroup label="Your templates">{forStage.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</optgroup>}
        </SelectField>
        {fee > 0 && !own && <Checkbox label={`Mention the late fee so far, ${formatMoney(fee, invoice.currency)}`} checked={withFee} onChange={(e) => void toggleFee(e.target.checked)} />}
      </div>

      <div className="rem-columns">
        <section className="rem-letter" aria-label="Message">
          <div className="rem-line">
            <span className="rem-line__label">To</span>
            <span>{invoice.customerEmail || <span className="muted">No email saved for this customer</span>}</span>
          </div>
          <div className="rem-line">
            <label className="rem-line__label" htmlFor={`${ids}-subject`}>Subject</label>
            <input
              id={`${ids}-subject`} className="rem-subject" autoComplete="off" spellCheck={false}
              value={draft.subject} onChange={(e) => edit({ subject: e.target.value })}
            />
            <Button small variant="quiet" onClick={() => void copy(draft.subject, 'Subject copied')} aria-label="Copy subject">Copy</Button>
          </div>
          <label className="sr-only" htmlFor={`${ids}-body`}>Message text</label>
          <textarea
            id={`${ids}-body`} ref={bodyRef} className="rem-body" autoComplete="off" spellCheck={false}
            value={draft.body} onChange={(e) => edit({ body: e.target.value })}
          />
          <div className="rem-letter__foot">
            <Button small variant="quiet" onClick={() => setSaving(own && !edited ? own : toTemplate(draft, valuesFor({ ...input, lateFeeMinor: fee })))}>Save as a new template</Button>
          </div>
          {edited && (
            <div className="rem-letter__foot">
              <span className="small muted">You changed the wording.</span>
              <Button small variant="quiet" onClick={() => { setEdited(undefined); startOver(); }}>Go back to the template</Button>
            </div>
          )}
        </section>

        <aside className="rem-side" aria-label="Use this message">
          <TextField
            label="Your name for the sign-off" optional autoComplete="off" spellCheck={false}
            hint="Starts as your business name from Settings."
            value={senderName} onChange={(e) => rename(e.target.value)}
          />

          <div className="rem-act">
            <Button variant="primary" icon="copy" onClick={() => void copyMessage()}>Copy message</Button>
            <p className="small muted">Paste it into your own email or chat. This app never sends anything.</p>
          </div>

          <div className="rem-act">
            <Button icon="external" onClick={() => void openWhatsapp()}>Open in WhatsApp</Button>
            <p className="small muted">
              This leaves the app. The message is passed to the WhatsApp app on this device, {invoice.customerPhone
                ? <>addressed to <span className="num">{invoice.customerPhone}</span></>
                : 'where you pick the chat, because no phone number is saved'}. You press send there. If nothing opens, WhatsApp isn’t installed here, so copy the message.
            </p>
          </div>

          <div className="rem-act">
            <Button icon="external" onClick={() => void openMessages()}>Open in messages</Button>
            <p className="small muted">
              For a text message. This leaves the app, and your mobile operator may charge for it. {invoice.customerPhone ? 'The saved number is filled in.' : 'No phone number is saved, so you pick the contact.'} On a computer this may do nothing.
            </p>
          </div>

          <div className="rem-act">
            <Button icon="external" onClick={() => void openMail()}>Open in email app</Button>
            <p className="small muted">
              This leaves the app. The message{invoice.customerEmail ? ' and address are' : ' is'} passed to the email program this device uses, which may be webmail. You press send there.
            </p>
          </div>

          {taken && (
            <div className="rem-record" role="status">
              {recorded ? (
                <>
                  <p className="row"><Icon name="check" /> Recorded in the activity log.</p>
                  {!queue && <Button onClick={onBack}>Done</Button>}
                </>
              ) : (
                <>
                  <p>Prepared, not marked as sent. Once you have sent it yourself, record it here.</p>
                  <Button busy={recording} onClick={() => void recordSent()}>I sent this reminder</Button>
                </>
              )}
            </div>
          )}
        </aside>
      </div>
      {saving && <TemplateDialog start={{ name: '', stage, subject: saving.subject, body: saving.body }} onClose={() => setSaving(undefined)} onSaved={(saved) => { setEdited(undefined); setStage(saved.stage); setOwnId(saved.id); }} />}
    </div>
  );
}
