import { useState } from 'react';
import { useRecords } from '../../app/records';
import { deleteItem, type MessageTemplate } from '../../data';
import { Button, useConfirm } from '../../ui';
import { useRun } from '../invoices/useRun';
import { TemplateDialog } from '../reminders/TemplateDialog';
import { STAGES } from '../reminders/templates';

const BLANK = {
  name: '', stage: 'after-due', subject: 'Invoice {invoice}',
  body: 'Hello {customer},\n\n{balance} on invoice {invoice} was due on {due_date}.\n\n{how_to_pay}\n\n{my_name}',
} as const;

export function TemplatesSection() {
  const { templates } = useRecords();
  const [editing, setEditing] = useState<MessageTemplate | typeof BLANK>();
  const confirm = useConfirm();
  const run = useRun();
  const remove = async (template: MessageTemplate) => {
    if (await confirm({ title: 'Delete this template?', body: template.name, confirmLabel: 'Delete template', danger: true })) await run(() => deleteItem(template.id), 'Template deleted');
  };
  return (
    <>
      {templates.length > 0 && (
        <ul className="settings__list">
          {templates.map((template) => (
            <li key={template.id}>
              <span><strong>{template.name}</strong><br /><span className="small muted">{STAGES.find(({ value }) => value === template.stage)?.label}</span></span>
              <span className="row">
                <Button small variant="quiet" aria-label={`Edit ${template.name}`} onClick={() => setEditing(template)}>Edit</Button>
                <Button small variant="quiet" aria-label={`Delete ${template.name}`} onClick={() => void remove(template)}>Delete</Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <Button icon="plus" onClick={() => setEditing(BLANK)}>New template</Button>
      {editing && <TemplateDialog start={editing} onClose={() => setEditing(undefined)} />}
    </>
  );
}
