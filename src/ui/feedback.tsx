import { useEffect, useRef, type ReactNode } from 'react';
import type { InvoiceStatus } from '../data/types';
import { Button } from './controls';
import { Icon } from './Icon';

export const statusLabels: Record<InvoiceStatus, string> = {
  draft: 'Draft', upcoming: 'Upcoming', due: 'Due', overdue: 'Overdue', paid: 'Paid',
};

/** The mark fills up as an invoice needs more attention, so status never relies on colour alone. */
function Mark({ status }: { status: InvoiceStatus }) {
  const ring = { cx: 6, cy: 6, r: 4.75, fill: 'none', stroke: 'currentColor', strokeWidth: 1.5 };
  return (
    <svg key={status} width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      {status === 'draft' && <circle {...ring} strokeDasharray="2 1.900" />}
      {status === 'upcoming' && <circle {...ring} />}
      {status === 'due' && <><circle {...ring} /><path d="M6 1.250a4.750 4.750 0 0 1 0 9.500z" fill="currentColor" /></>}
      {status === 'overdue' && <circle cx="6" cy="6" r="5.500" fill="currentColor" />}
      {status === 'paid' && <path d="M1.500 6.500 4.500 9.500 10.500 2.500" fill="none" stroke="currentColor" strokeWidth="1.800" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}

export function StatusMark({ status }: { status: InvoiceStatus }) {
  return <span className={`status status--${status}`}><Mark status={status} />{statusLabels[status]}</span>;
}

export function Notice({ tone = 'info', title, children }: { tone?: 'info' | 'warn'; title?: string; children?: ReactNode }) {
  return (
    <div className={`notice notice--${tone}`} role={tone === 'warn' ? 'alert' : undefined}>
      <Icon name={tone} />
      <div>{title && <p className="notice__title">{title}</p>}{children}</div>
    </div>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="empty"><h2>{title}</h2>{children && <div className="muted">{children}</div>}{action}</div>;
}

export function Loading({ label = 'Opening your records' }: { label?: string }) {
  return <div className="loading" role="status"><span className="loading__bar" />{label}</div>;
}

export function ErrorState({ title, children, onRetry }: { title: string; children?: ReactNode; onRetry?: () => void }) {
  return <div className="empty" role="alert"><h2>{title}</h2><div className="muted">{children}</div>{onRetry && <Button onClick={onRetry}>Try again</Button>}</div>;
}

/** One per screen. Takes focus when the screen opens so the change is announced. */
export function PageHeader({ title, sub, actions, back }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; back?: { label: string; onClick: () => void } }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  return (
    <header className="page-head">
      <div>
        {back && <Button variant="quiet" small icon="back" className="page-head__back" onClick={back.onClick}>{back.label}</Button>}
        <h1 ref={heading} tabIndex={-1}>{title}</h1>
        {sub && <div className="page-head__sub">{sub}</div>}
      </div>
      {actions && <div className="row">{actions}</div>}
    </header>
  );
}
