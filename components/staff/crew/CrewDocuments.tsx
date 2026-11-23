'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { AlertIcon, CheckIcon, CloseIcon, EyeIcon, EyeOffIcon, FileIcon, LockIcon, PlusIcon, TrashIcon } from '@/components/icons';
import {
  MAX_DOCUMENT_FILES,
  documentStatus,
  documentTitle,
  documentTypesFor,
  formatDateKey,
  type DocumentType,
} from '@/lib/domain/documents';
import {
  addCrewDocumentAction,
  addCrewDocumentFileAction,
  deleteCrewDocumentAction,
  removeCrewDocumentFileAction,
  showCrewDocumentNumberAction,
  updateCrewDocumentAction,
  type PlainResult,
  type UploadActionResult,
} from '@/lib/server/crew-actions';
import type { CrewDocument, DocumentErrors } from '@/lib/server/crew-documents';
import type { CrewRole } from '@/lib/server/crew';
import Badge from '../Badge';
import Button, { buttonClass } from '../Button';
import { Field } from '../Field';
import { toast } from '../Toast';
import { useFormGuard } from '../formGuard';
import { callFileAction } from './CrewProfileForm';
import { expiryLabel } from './ExpiryBadge';

/* A driver's or cleaner's paperwork, as a checklist: every kind their role keeps (licence, badge,
   Aadhaar, police verification, medical, address proof) is a row, on file or not, then any other
   documents. Each row says how near it is to running out, holds up to 4 copies (images or PDFs,
   opened in a new tab through the admin-only /admin/files route) and opens its own form in place
   to add or change it. An Aadhaar number shows masked until an admin presses Show (logged). */

const MAX_BYTES = 10 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const ACCEPT = TYPES.join(',');
const OFFLINE = 'Not saved. Check the connection and try again.';

const NUMBER_LABEL: Record<DocumentType, string> = {
  licence: 'Licence number',
  badge: 'Badge number',
  aadhaar: 'Aadhaar number',
  police: 'Reference number',
  medical: 'Certificate number',
  address: 'Reference number',
  other: 'Number',
};

/** Kinds that run out: their form asks for an expiry date. */
const EXPIRES: Record<DocumentType, boolean> = {
  licence: true,
  badge: true,
  aadhaar: false,
  police: true,
  medical: true,
  address: false,
  other: true,
};

async function safely<T extends { ok: boolean }>(run: () => Promise<T>, offline: T): Promise<T> {
  try {
    return (await run()) ?? offline;
  } catch {
    return offline;
  }
}

/** A file picked in the browser: refused before it is sent if it cannot be saved anyway. */
function precheck(file: File): string | null {
  if (file.type && !TYPES.includes(file.type)) return 'Only JPEG, PNG, WebP or PDF files';
  if (file.size >= MAX_BYTES) return 'Files must be under 10 MB';
  return null;
}

type Failed = { name: string; message: string };

/** "driving licence" inside a sentence; names that start with a capital stay so (PSV, Aadhaar). */
const inSentence = (title: string) => (/^(PSV|Aadhaar)/.test(title) ? title : title.charAt(0).toLowerCase() + title.slice(1));

/** Send each file in order, one request each; the ones that fail come back with the reason. */
async function sendFiles(documentId: number, files: File[]): Promise<Failed[]> {
  const failed: Failed[] = [];
  for (const file of files) {
    const early = precheck(file);
    if (early) {
      failed.push({ name: file.name, message: early });
      continue;
    }
    const form = new FormData();
    form.set('documentId', String(documentId));
    form.set('file', file);
    const result = await safely<UploadActionResult>(() => addCrewDocumentFileAction(form), { ok: false, error: OFFLINE });
    if (!result.ok) failed.push({ name: file.name, message: result.error });
  }
  return failed;
}

type Props = { crewId: number; role: CrewRole; name: string; documents: CrewDocument[]; today: string };

export default function CrewDocuments({ crewId, role, name, documents, today }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const kinds = documentTypesFor(role).filter((t) => t !== 'other');
  const others = documents.filter((d) => d.type === 'other');
  const missing = kinds.filter((t) => !documents.some((d) => d.type === t)).length;

  return (
    <section className="st-panel cw-docs-panel" aria-labelledby="cw-h-docs" id="cw-h-docs-sec">
      <div className="st-panel__head">
        <div>
          <h2 className="st-panel__title" id="cw-h-docs">
            Documents
          </h2>
          <p className="cw-docs-panel__lede">
            <LockIcon />
            Private. Only admins can open these copies.
          </p>
        </div>
        <p className="st-panel__meta">{missing === 0 ? 'All on file' : missing === kinds.length ? 'None on file yet' : `${missing} of ${kinds.length} not on file`}</p>
      </div>

      <ul className="cw-doclist">
        {kinds.map((type) => {
          const doc = documents.find((d) => d.type === type);
          return (
            <DocumentRow
              key={type}
              crewId={crewId}
              name={name}
              type={type}
              doc={doc}
              today={today}
              open={open === type}
              onOpen={(on) => setOpen(on ? type : null)}
            />
          );
        })}
        {others.map((doc) => (
          <DocumentRow
            key={doc.id}
            crewId={crewId}
            name={name}
            type="other"
            doc={doc}
            today={today}
            open={open === `doc-${doc.id}`}
            onOpen={(on) => setOpen(on ? `doc-${doc.id}` : null)}
          />
        ))}
        {open === 'new-other' ? (
          <li className="cw-doc cw-doc--form">
            <DocumentForm crewId={crewId} type="other" onDone={() => setOpen(null)} />
          </li>
        ) : null}
      </ul>

      {open === 'new-other' ? null : (
        <div className="cw-docs-panel__foot">
          <Button icon={PlusIcon} onClick={() => setOpen('new-other')}>
            Add another document
          </Button>
        </div>
      )}
    </section>
  );
}

/* ---------- one document ---------- */

function DocumentRow({
  crewId,
  name,
  type,
  doc,
  today,
  open,
  onOpen,
}: {
  crewId: number;
  name: string;
  type: DocumentType;
  doc: CrewDocument | undefined;
  today: string;
  open: boolean;
  onOpen: (open: boolean) => void;
}) {
  const router = useRouter();
  const title = documentTitle(type, doc?.label);
  const headId = useId();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (confirming) cancelRef.current?.focus();
  }, [confirming]);

  if (!doc) {
    return (
      <li className={`cw-doc is-missing${open ? ' cw-doc--form' : ''}`}>
        {open ? (
          <DocumentForm crewId={crewId} type={type} onDone={() => onOpen(false)} />
        ) : (
          <div className="cw-doc__row">
            <div className="cw-doc__main">
              <h3 className="cw-doc__title" id={headId}>
                {title}
              </h3>
              <p className="cw-doc__none">Not on file</p>
            </div>
            <div className="cw-doc__actions">
              <Button size="sm" icon={PlusIcon} onClick={() => onOpen(true)}>
                Add<span className="sr-only"> {title}</span>
              </Button>
            </div>
          </div>
        )}
      </li>
    );
  }

  const status = documentStatus(doc.expiresOn, today);
  const label = expiryLabel(status);

  async function remove() {
    setBusy(true);
    setError(null);
    const result = await safely<PlainResult>(() => deleteCrewDocumentAction(doc!.id), { ok: false, error: OFFLINE });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setConfirming(false);
    toast(`${title} deleted`);
    router.refresh();
  }

  return (
    <li className={`cw-doc is-${status.status}${open ? ' cw-doc--form' : ''}`}>
      {open ? (
        <DocumentForm crewId={crewId} type={type} doc={doc} onDone={() => onOpen(false)} />
      ) : (
        <>
          <div className="cw-doc__row">
            <div className="cw-doc__main">
              <h3 className="cw-doc__title" id={headId}>
                {title}
                {label && status.status !== 'ok' ? (
                  <Badge tone={status.status === 'expired' ? 'danger' : 'warning'}>{label}</Badge>
                ) : null}
              </h3>
              <dl className="cw-doc__facts">
                {doc.number ? (
                  <div>
                    <dt>{NUMBER_LABEL[type]}</dt>
                    <dd>{type === 'aadhaar' ? <AadhaarNumber documentId={doc.id} masked={doc.number} /> : <span className="cw-num">{doc.number}</span>}</dd>
                  </div>
                ) : null}
                {doc.issuedOn ? (
                  <div>
                    <dt>Issued</dt>
                    <dd>{formatDateKey(doc.issuedOn)}</dd>
                  </div>
                ) : null}
                {EXPIRES[type] || doc.expiresOn ? (
                  <div>
                    <dt>Valid till</dt>
                    <dd className={status.status === 'expired' ? 'is-bad' : status.status === 'soon' ? 'is-soon' : undefined}>
                      {doc.expiresOn ? formatDateKey(doc.expiresOn) : 'No date given'}
                    </dd>
                  </div>
                ) : null}
              </dl>
              {doc.notes ? <p className="cw-doc__notes">{doc.notes}</p> : null}
            </div>
            <div className="cw-doc__actions">
              <Button size="sm" variant="ghost" onClick={() => onOpen(true)}>
                Edit<span className="sr-only"> {title}</span>
              </Button>
              {confirming ? null : (
                <Button size="sm" variant="ghost" icon={TrashIcon} onClick={() => setConfirming(true)}>
                  Delete<span className="sr-only"> {title}</span>
                </Button>
              )}
            </div>
          </div>

          <DocumentFiles documentId={doc.id} title={title} files={doc.files} />

          {confirming ? (
            <div
              className="st-callout st-callout--danger sf-confirm cw-doc__confirm"
              role="group"
              aria-label={`Delete ${title}`}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setConfirming(false);
              }}
            >
              <p>
                <strong>Delete {name}’s {inSentence(title)}?</strong>{' '}
                {doc.files.length > 0 ? `Its ${doc.files.length === 1 ? 'copy is' : `${doc.files.length} copies are`} deleted too. This can’t be undone.` : 'This can’t be undone.'}
              </p>
              <div className="sf-confirm__actions">
                <Button variant="danger" className="st-btn--danger-solid" loading={busy} onClick={remove}>
                  {busy ? 'Deleting' : 'Delete document'}
                </Button>
                <button ref={cancelRef} type="button" className="st-btn st-btn--ghost st-btn--md" disabled={busy} onClick={() => setConfirming(false)}>
                  Cancel
                </button>
              </div>
            </div>
          ) : null}
          {error ? (
            <p className="st-field__error" role="alert">
              <AlertIcon />
              {error}
            </p>
          ) : null}
        </>
      )}
    </li>
  );
}

/* ---------- Aadhaar: masked until asked ---------- */

function AadhaarNumber({ documentId, masked }: { documentId: number; masked: string }) {
  const [full, setFull] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function show() {
    setBusy(true);
    setError(null);
    const result = await safely(() => showCrewDocumentNumberAction(documentId), { ok: false as const, error: 'Check the connection and try again.' });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setFull(result.number.replace(/(\d{4})(?=\d)/g, '$1 '));
  }

  return (
    <span className="cw-aadhaar">
      <span className="cw-num" aria-live="polite">
        {full ?? masked}
      </span>
      <button type="button" className="st-link cw-aadhaar__btn" onClick={full ? () => setFull(null) : show} disabled={busy} aria-busy={busy || undefined}>
        {full ? <EyeOffIcon /> : <EyeIcon />}
        {full ? 'Hide' : 'Show'}
        <span className="sr-only"> Aadhaar number</span>
      </button>
      {error ? (
        <span className="st-field__error" role="alert">
          <AlertIcon />
          {error}
        </span>
      ) : null}
    </span>
  );
}

/* ---------- a document's copies ---------- */

function DocumentFiles({ documentId, title, files }: { documentId: number; title: string; files: CrewDocument['files'] }) {
  const router = useRouter();
  const pickId = useId();
  const picker = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState<number>(0);
  const [failed, setFailed] = useState<Failed[]>([]);
  const [removing, setRemoving] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<number | null>(null);
  const room = MAX_DOCUMENT_FILES - files.length;

  async function choose(list: FileList | null) {
    const picked = Array.from(list ?? []);
    if (picker.current) picker.current.value = '';
    if (picked.length === 0) return;
    const tooMany = picked.slice(room).map((f) => ({ name: f.name, message: `A document can have up to ${MAX_DOCUMENT_FILES} files` }));
    const go = picked.slice(0, room);
    setFailed([]);
    setSending(go.length);
    const bad = await sendFiles(documentId, go);
    setSending(0);
    setFailed([...bad, ...tooMany]);
    const saved = go.length - bad.length;
    if (saved > 0) {
      toast(saved === 1 ? 'Copy added' : `${saved} copies added`);
      router.refresh();
    }
  }

  async function removeFile(id: number) {
    setRemoving(id);
    const result = await safely<PlainResult>(() => removeCrewDocumentFileAction(id), { ok: false, error: OFFLINE });
    setRemoving(null);
    setConfirm(null);
    if (!result.ok) {
      setFailed([{ name: 'Copy', message: result.error }]);
      return;
    }
    toast('Copy removed');
    router.refresh();
  }

  return (
    <div className="cw-files">
      {files.length > 0 ? (
        <ul className="cw-files__list" aria-label={`Copies of ${title}`}>
          {files.map((f, i) => {
            const href = `/admin/files/${f.path}`;
            const isPdf = f.mime === 'application/pdf';
            const what = `${title}, copy ${i + 1}${isPdf ? ' (PDF)' : ''}`;
            return (
              <li className="cw-file" key={f.id}>
                <a className="cw-file__open" href={href} target="_blank" rel="noopener noreferrer">
                  {isPdf ? (
                    <span className="cw-file__pdf" aria-hidden="true">
                      <FileIcon />
                      PDF
                    </span>
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element -- private file, admin-only route
                    <img className="cw-file__img" src={`${href}?thumb=1`} alt="" loading="lazy" width={72} height={72} />
                  )}
                  <span className="sr-only">Open {what} in a new tab</span>
                </a>
                {confirm === f.id ? (
                  <span className="cw-file__confirm">
                    <button type="button" className="st-btn st-btn--danger st-btn--sm" disabled={removing !== null} onClick={() => removeFile(f.id)}>
                      {removing === f.id ? 'Removing' : 'Remove'}
                    </button>
                    <button type="button" className="st-iconbtn cw-file__x" onClick={() => setConfirm(null)} disabled={removing !== null}>
                      <CloseIcon />
                      <span className="sr-only">Keep {what}</span>
                    </button>
                  </span>
                ) : (
                  <button type="button" className="st-iconbtn cw-file__x" onClick={() => setConfirm(f.id)}>
                    <TrashIcon />
                    <span className="sr-only">Remove {what}</span>
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}

      <div className="cw-files__add">
        <input
          ref={picker}
          id={pickId}
          className="sr-only"
          type="file"
          accept={ACCEPT}
          multiple
          disabled={room <= 0 || sending > 0}
          onChange={(e) => choose(e.target.files)}
        />
        <label
          className={buttonClass({ size: 'sm', variant: files.length === 0 ? 'secondary' : 'ghost', className: `cw-pick${room <= 0 || sending > 0 ? ' is-disabled' : ''}` })}
          htmlFor={pickId}
          aria-disabled={room <= 0 || sending > 0 || undefined}
        >
          {sending > 0 ? <span className="st-btn__spinner" aria-hidden="true" /> : <PlusIcon />}
          <span className="st-btn__label">
            {sending > 0 ? `Uploading ${sending === 1 ? 'copy' : `${sending} copies`}` : files.length === 0 ? 'Add copies' : 'Add a copy'}
            <span className="sr-only"> of {title}</span>
          </span>
        </label>
        <span className="cw-files__hint">
          {room <= 0 ? `${MAX_DOCUMENT_FILES} copies is the most.` : files.length === 0 ? 'No copies yet. Photos or PDF, up to 4, each under 10 MB.' : `${files.length} of ${MAX_DOCUMENT_FILES}`}
        </span>
      </div>

      {failed.length > 0 ? (
        <ul className="cw-files__failed" role="alert">
          {failed.map((f, i) => (
            <li key={`${f.name}-${i}`} className="st-field__error">
              <AlertIcon />
              <span>
                <strong>{f.name}</strong> was not added. {f.message}.
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/* ---------- add or change a document, in place ---------- */

function DocumentForm({ crewId, type, doc, onDone }: { crewId: number; type: DocumentType; doc?: CrewDocument; onDone: () => void }) {
  const router = useRouter();
  const base = useId();
  const editing = doc !== undefined;
  const title = type === 'other' ? (editing ? documentTitle(type, doc.label) : 'Another document') : documentTitle(type);
  const [label, setLabel] = useState(doc?.label ?? '');
  // an Aadhaar number comes masked: it is only sent again if the admin types a new one
  const [number, setNumber] = useState(type === 'aadhaar' ? '' : (doc?.number ?? ''));
  const [issuedOn, setIssuedOn] = useState(doc?.issuedOn ?? '');
  const [expiresOn, setExpiresOn] = useState(doc?.expiresOn ?? '');
  const [notes, setNotes] = useState(doc?.notes ?? '');
  const [files, setFiles] = useState<File[]>([]);
  const [errors, setErrors] = useState<DocumentErrors>({});
  const [pending, setPending] = useState(false);
  const firstRef = useRef<HTMLInputElement>(null);
  const headRef = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const dirty =
    label !== (doc?.label ?? '') ||
    number !== (type === 'aadhaar' ? '' : (doc?.number ?? '')) ||
    issuedOn !== (doc?.issuedOn ?? '') ||
    expiresOn !== (doc?.expiresOn ?? '') ||
    notes !== (doc?.notes ?? '') ||
    files.length > 0;
  useFormGuard({ dirty, root: formRef });

  useEffect(() => {
    (firstRef.current ?? headRef.current)?.focus();
  }, []);

  const clear = (key: keyof DocumentErrors) => setErrors((e) => (e[key] || e.form ? { ...e, [key]: undefined, form: undefined } : e));

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setErrors({});
    const details: Record<string, string> = { label, issuedOn, expiresOn, notes };
    if (type !== 'aadhaar' || number.trim() || !editing) details.number = number;
    const result = await callFileAction(() =>
      editing ? updateCrewDocumentAction(doc.id, details) : addCrewDocumentAction(crewId, { ...details, type }),
    );
    if (!result) {
      setPending(false);
      return;
    }
    if (!result.ok) {
      setPending(false);
      setErrors(result.errors);
      return;
    }
    const failed = files.length > 0 ? await sendFiles(result.id, files.slice(0, MAX_DOCUMENT_FILES)) : [];
    setPending(false);
    if (failed.length > 0) {
      toast(`${title} saved, but ${failed.length === 1 ? 'a copy was' : `${failed.length} copies were`} not added: ${failed[0].message}`, 'error');
    } else {
      toast(editing ? `${title} saved` : `${title} added`);
    }
    onDone();
    router.refresh();
  }

  const id = (part: string) => `${base}-${part}`;
  const errorList = Object.entries(errors).filter(([, m]) => m);

  return (
    <form ref={formRef} className="cw-docform" onSubmit={save} noValidate aria-busy={pending || undefined} aria-labelledby={id('h')}>
      <h3 className="cw-doc__title" id={id('h')} ref={headRef} tabIndex={-1}>
        {editing ? title : `Add ${inSentence(title)}`}
      </h3>

      {errors.form || errors.type ? (
        <p className="st-callout st-callout--danger" role="alert">
          {errors.form ?? errors.type}
        </p>
      ) : errorList.length > 1 ? (
        <p className="sr-only" role="alert">
          {`${errorList.length} things to fix`}
        </p>
      ) : null}

      <div className="cw-docform__grid">
        {type === 'other' ? (
          <Field id={id('label')} label="What it is" error={errors.label} hint="Like Bank passbook or Training certificate.">
            {(c) => (
              <input
                {...c}
                ref={firstRef}
                className="st-input"
                value={label}
                onChange={(e) => {
                  setLabel(e.target.value);
                  clear('label');
                }}
                maxLength={64}
                autoComplete="off"
              />
            )}
          </Field>
        ) : null}
        <Field
          id={id('number')}
          label={NUMBER_LABEL[type]}
          optional
          error={errors.number}
          hint={
            type === 'aadhaar'
              ? editing && doc?.number
                ? `On file as ${doc.number}. Type a new one only to change it.`
                : '12 digits. Shown masked, as XXXX XXXX 1234.'
              : undefined
          }
        >
          {(c) => (
            <input
              {...c}
              ref={type === 'other' ? undefined : firstRef}
              className="st-input cw-num-input"
              value={number}
              onChange={(e) => {
                setNumber(e.target.value);
                clear('number');
              }}
              inputMode={type === 'aadhaar' ? 'numeric' : undefined}
              maxLength={type === 'aadhaar' ? 14 : 64}
              autoCapitalize="characters"
              spellCheck={false}
              autoComplete="off"
            />
          )}
        </Field>
        <Field id={id('issued')} label="Issued on" optional error={errors.issuedOn}>
          {(c) => (
            <input
              {...c}
              className="st-input"
              type="date"
              value={issuedOn}
              onChange={(e) => {
                setIssuedOn(e.target.value);
                clear('issuedOn');
              }}
            />
          )}
        </Field>
        {EXPIRES[type] || expiresOn ? (
          <Field id={id('expires')} label="Valid till" optional error={errors.expiresOn} hint="We flag it 30 days before.">
            {(c) => (
              <input
                {...c}
                className="st-input"
                type="date"
                value={expiresOn}
                min={issuedOn || undefined}
                onChange={(e) => {
                  setExpiresOn(e.target.value);
                  clear('expiresOn');
                }}
              />
            )}
          </Field>
        ) : null}
        <Field id={id('notes')} label="Notes" optional error={errors.notes}>
          {(c) => (
            <input
              {...c}
              className="st-input"
              value={notes}
              onChange={(e) => {
                setNotes(e.target.value);
                clear('notes');
              }}
              maxLength={500}
              autoComplete="off"
            />
          )}
        </Field>
        {editing ? null : (
          <Field
            id={id('files')}
            label="Copies"
            optional
            hint="Photos of the front and back, or a PDF. Up to 4, each under 10 MB."
          >
            {(c) => (
              <input
                {...c}
                className="st-input cw-fileinput"
                type="file"
                accept={ACCEPT}
                multiple
                onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
              />
            )}
          </Field>
        )}
      </div>

      <div className="cw-docform__actions">
        <Button variant="ghost" icon={CloseIcon} onClick={onDone} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" icon={editing ? CheckIcon : PlusIcon} loading={pending}>
          {pending ? (files.length > 0 ? 'Saving and uploading' : 'Saving') : editing ? 'Save changes' : 'Add document'}
        </Button>
      </div>
    </form>
  );
}
