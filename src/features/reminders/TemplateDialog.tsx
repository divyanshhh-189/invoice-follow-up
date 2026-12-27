import { useRef, useState, type FormEvent } from 'react';
import { messageOf } from '../../app/messageOf';
import { useUndoToast } from '../../app/useUndo';
import { saveItem, type MessageTemplate, type ReminderStage } from '../../data';
import { Button, Dialog, focusInvalid, Notice, SelectField, TextAreaField, TextField } from '../../ui';
import { PLACEHOLDERS, STAGES, unknownPlaceholders } from './templates';
import './reminders.css';

type Start = Pick<MessageTemplate, 'name' | 'stage' | 'subject' | 'body'> & { id?: string };

/** Writes or changes one of the user's own templates. */
export function TemplateDialog({ start, onClose, onSaved }: { start: Start; onClose: () => void; onSaved?: (saved: MessageTemplate) => void }) {
  const toast = useUndoToast();
  const [values, setValues] = useState(start);
  const [errors, setErrors] = useState<{ name?: string; body?: string }>({});
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const unknown = unknownPlaceholders(`${values.subject} ${values.body}`);
  const set = (patch: Partial<Start>) => { setValues({ ...values, ...patch }); setErrors({}); };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found: typeof errors = {};
    if (!values.name.trim()) found.name = 'Give the template a name.';
    if (!values.body.trim()) found.body = 'Write the message.';
    setErrors(found);
    if (Object.keys(found).length) { focusInvalid(form.current); return; }
    setBusy(true);
    try {
      const saved = await saveItem({ ...values, kind: 'template', name: values.name.trim() });
      toast('Template saved');
      onSaved?.(saved);
      onClose();
    } catch (error) {
      setBusy(false);
      setFailure(messageOf(error, 'The template could not be saved. Try again.'));
    }
  };

  return (
    <Dialog wide title={start.id ? 'Edit template' : 'New template'} onClose={onClose} footer={<>
      <Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="template-form" busy={busy}>Save template</Button>
    </>}>
      <form id="template-form" ref={form} className="stack" noValidate autoComplete="off" onSubmit={(e) => void submit(e)}>
        <TextField label="Template name" maxLength={60} autoComplete="off" spellCheck={false} value={values.name} error={errors.name} onChange={(e) => set({ name: e.target.value })} />
        <SelectField label="When to use it" value={values.stage} onChange={(e) => set({ stage: e.target.value as ReminderStage })}>{STAGES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}</SelectField>
        <TextField label="Email subject" maxLength={200} autoComplete="off" spellCheck={false} value={values.subject} onChange={(e) => set({ subject: e.target.value })} />
        <TextAreaField label="Message" rows={9} autoComplete="off" spellCheck={false} value={values.body} error={errors.body} onChange={(e) => set({ body: e.target.value })}
          hint="Words in curly brackets are filled in from each invoice." />
        {unknown.length > 0 && <Notice tone="warn">{unknown.join(', ')} {unknown.length === 1 ? 'is not a word' : 'are not words'} the app fills in, so it stays as typed.</Notice>}
        <details>
          <summary>Words you can use</summary>
          <dl className="tpl-names small">{Object.entries(PLACEHOLDERS).map(([name, meaning]) => <div key={name}><dt>{`{${name}}`}</dt><dd>{meaning}</dd></div>)}</dl>
        </details>
        {failure && <Notice tone="warn">{failure}</Notice>}
      </form>
    </Dialog>
  );
}
