import { useRef, useState } from 'react';
import { downloadFile } from '../../app/files';
import { addAttachment, deleteItem, FILE_TYPES, readAttachment, type Attachment, type Invoice } from '../../data';
import { Button, Icon, useConfirm } from '../../ui';
import { useRun } from './useRun';

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** The invoice's PDF, payment proofs and the like, encrypted with the records. */
export function Attachments({ invoice, files }: { invoice: Invoice; files: Attachment[] }) {
  const run = useRun();
  const confirm = useConfirm();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const add = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    await run(async () => addAttachment(invoice.id, { name: file.name, type: file.type, bytes: await file.arrayBuffer() }), 'File added, encrypted');
    setBusy(false);
    if (input.current) input.current.value = '';
  };
  const save = (file: Attachment) => run(
    async () => downloadFile(new Blob([await readAttachment(file.id)], { type: file.type }), file.name), 'Copy handed to your browser to save. The copy is not encrypted',
  );
  const remove = async (file: Attachment) => {
    if (await confirm({ title: 'Delete this file?', body: <><span className="wrap">{file.name}</span> is removed from the app. This cannot be undone.</>, confirmLabel: 'Delete file', danger: true })) {
      await run(() => deleteItem(file.id), 'File deleted');
    }
  };

  return (
    <section className="inv-files" aria-labelledby="files-title">
      <h2 id="files-title">Files</h2>
      {files.length > 0 && (
        <ul>
          {files.map((file) => (
            <li key={file.id}>
              <Icon name="file" /><span className="wrap">{file.name}<span className="inv-minor num">{size(file.size)}</span></span>
              <span className="row">
                <Button small variant="quiet" onClick={() => void save(file)} aria-label={`Save a copy of ${file.name}`}>Save a copy</Button>
                <Button small variant="quiet" onClick={() => void remove(file)} aria-label={`Delete ${file.name}`}>Delete</Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <input ref={input} type="file" className="sr-only" tabIndex={-1} aria-hidden="true" data-attach accept={FILE_TYPES.join(',')} onChange={(e) => void add(e.target.files?.[0])} />
      <div><Button small icon="plus" busy={busy} onClick={() => input.current?.click()}>Add a file</Button></div>
      <p className="small muted">An invoice PDF or payment proof, up to 5 MB. Kept encrypted, and included in backups.</p>
    </section>
  );
}
