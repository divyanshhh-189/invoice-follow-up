import { useState } from 'react';
import { dropDraft, type FormDraft } from '../data';
import type { InvoicesEntry } from '../features/invoices';
import { Button, Icon } from '../ui';
import { useNav } from './nav';
import { useRecords } from './records';

/** The names forms save their unsaved text under. */
export const draftForm = {
  newInvoice: 'invoice',
  invoice: (id: string) => `invoice/${id}`,
  reminder: (id: string) => `reminder/${id}`,
};

/** Offers unsaved text from before the last lock. Only what was there at login counts: later drafts are still open. */
export function Leftovers() {
  const { drafts, invoices } = useRecords();
  const { go } = useNav();
  const [left, setLeft] = useState(drafts);

  const describe = (draft: FormDraft): { what: string; entry: InvoicesEntry } | undefined => {
    const [form, id] = draft.form.split('/');
    if (!id) {
      const name = (draft.values as { customerName?: string }).customerName;
      return { what: `an invoice${name ? ` for ${name}` : ''}`, entry: { view: 'new', resume: draft.values } };
    }
    const invoice = invoices.find((one) => one.id === id);
    if (!invoice) return undefined;
    const about = `${invoice.customerName}, invoice ${invoice.number}`;
    return form === 'reminder'
      ? { what: `a reminder to ${about}`, entry: { view: 'compose', id, resume: draft.values } }
      : { what: `changes to ${about}`, entry: { view: 'edit', id, resume: draft.values } };
  };
  const forget = (draft: FormDraft) => setLeft((all) => all.filter((one) => one !== draft));

  return left.map((draft) => {
    const found = describe(draft);
    return found && (
      <aside key={draft.id} className="leftover" aria-label="Unsaved work">
        <Icon name="note" />
        <p>You have not saved {found.what}. It was kept, encrypted, when the app locked or closed.</p>
        <div className="row">
          <Button onClick={() => { forget(draft); go({ screen: 'invoices', entry: found.entry }); }}>Continue</Button>
          <Button variant="quiet" onClick={() => { forget(draft); void dropDraft(draft.form).catch(() => undefined); }}>Discard</Button>
        </div>
      </aside>
    );
  });
}
