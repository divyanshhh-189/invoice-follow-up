import { useId, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type Ref, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { Icon, type IconName } from './Icon';

const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ');

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'quiet' | 'danger';
  small?: boolean;
  icon?: IconName;
  busy?: boolean;
  ref?: Ref<HTMLButtonElement>;
};

export function Button({ variant = 'secondary', small, icon, busy, className, children, onClick, type = 'button', ...rest }: ButtonProps) {
  // A busy button ignores clicks but isn't `disabled`, which would drop keyboard focus from it.
  return (
    <button {...rest} type={type} aria-disabled={busy || undefined} aria-busy={busy || undefined}
      onClick={(e) => { if (busy) e.preventDefault(); else onClick?.(e); }}
      className={cx('btn', `btn--${variant}`, small && 'btn--small', className)}>
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

export function IconButton({ label, icon, className, type = 'button', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; icon: IconName; ref?: Ref<HTMLButtonElement> }) {
  return (
    <button {...rest} type={type} aria-label={label} title={label} className={cx('btn', 'btn--icon', className)}>
      <Icon name={icon} />
    </button>
  );
}

/** After a failed check, moves to the first field that needs fixing, so its message is read out. */
export function focusInvalid(form: HTMLElement | null) {
  window.requestAnimationFrame(() => form?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus());
}

interface FieldProps { label: string; hint?: ReactNode; error?: string; optional?: boolean; }

function Field({ id, label, hint, error, optional, children }: FieldProps & { id: string; children: ReactNode }) {
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
        {optional && <span className="field__optional"> (optional)</span>}
      </label>
      {children}
      {hint && <div className="field__hint" id={`${id}-hint`}>{hint}</div>}
      {error && <div className="field__error" id={`${id}-error`}><Icon name="warn" />{error}</div>}
    </div>
  );
}

const describe = (id: string, p: FieldProps) => ({
  'aria-invalid': p.error ? (true as const) : undefined,
  'aria-describedby': cx(!!p.hint && `${id}-hint`, !!p.error && `${id}-error`) || undefined,
});

export function TextField({ label, hint, error, optional, id, className, ...rest }: FieldProps & InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  const auto = useId();
  const key = id ?? auto;
  const f = { label, hint, error, optional };
  return <Field id={key} {...f}><input {...rest} id={key} {...describe(key, f)} className={cx('input', className)} /></Field>;
}

/** Password input with a show/hide control. */
export function PassphraseField({ label, hint, error, optional, id, ...rest }: FieldProps & InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  const auto = useId();
  const key = id ?? auto;
  const [shown, setShown] = useState(false);
  const f = { label, hint, error, optional };
  return (
    <Field id={key} {...f}>
      <div className="input-group">
        <input {...rest} id={key} {...describe(key, f)} type={shown ? 'text' : 'password'} className="input" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        <button type="button" className="btn btn--quiet" aria-pressed={shown} aria-label={`Show ${label.toLowerCase()}`} onClick={() => setShown(!shown)}>{shown ? 'Hide' : 'Show'}</button>
      </div>
    </Field>
  );
}

export function TextAreaField({ label, hint, error, optional, id, className, ...rest }: FieldProps & TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement> }) {
  const auto = useId();
  const key = id ?? auto;
  const f = { label, hint, error, optional };
  return <Field id={key} {...f}><textarea {...rest} id={key} {...describe(key, f)} className={cx('input', className)} /></Field>;
}

export function SelectField({ label, hint, error, optional, id, className, children, ...rest }: FieldProps & SelectHTMLAttributes<HTMLSelectElement> & { ref?: Ref<HTMLSelectElement> }) {
  const auto = useId();
  const key = id ?? auto;
  const f = { label, hint, error, optional };
  return <Field id={key} {...f}><select {...rest} id={key} {...describe(key, f)} className={cx('input', className)}>{children}</select></Field>;
}

export function Checkbox({ label, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: ReactNode }) {
  return <label className="check"><input {...rest} type="checkbox" /><span>{label}</span></label>;
}

export interface TabOption<T extends string> { value: T; label: string; count?: number; }

/** A row of filters, one pressed at a time. */
export function FilterTabs<T extends string>({ label, options, value, onChange }: { label: string; options: TabOption<T>[]; value: T; onChange: (value: T) => void }) {
  return (
    <div className="tabs" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className="tab" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}{o.count !== undefined && <span className="tab__count num">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}
