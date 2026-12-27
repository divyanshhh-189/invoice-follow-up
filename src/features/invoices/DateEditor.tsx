import { useRef, useState, type FormEvent } from 'react';
import { Button, TextField, focusInvalid } from '../../ui';

interface Props {
  label: string;
  value?: string;
  min?: string;
  max?: string;
  /** Resolves to true when saved, which closes the editor. */
  onSave: (date: string) => Promise<boolean>;
  onClose: () => void;
}

/** A single date edited in place. */
export function DateEditor({ label, value = '', min, max, onSave, onClose }: Props) {
  const [date, setDate] = useState(value);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const refuse = (message: string) => { setError(message); focusInvalid(form.current); };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!date) { refuse('Pick a full date.'); return; }
    if (min && date < min) { refuse('Pick today or a later date.'); return; }
    if (max && date > max) { refuse('Pick today or an earlier date.'); return; }
    setBusy(true);
    if (await onSave(date)) onClose();
    else setBusy(false);
  };

  return (
    <form ref={form} className="inv-date" noValidate onSubmit={(e) => void submit(e)}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <TextField label={label} type="date" className="num" min={min} max={max} autoFocus value={date} error={error}
        onChange={(e) => { setDate(e.target.value); setError(undefined); }} />
      <div className="row">
        <Button type="submit" variant="primary" busy={busy}>Save date</Button>
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </form>
  );
}
