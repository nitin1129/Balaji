'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { CheckIcon, PlusIcon } from '@/components/icons';
import { BAD_PHONE, normalizePhone } from '@/lib/domain/contact';
import { documentStatus, documentTitle, documentTypesFor, type DocumentType } from '@/lib/domain/documents';
import { formatPhone, initials } from '@/lib/format';
import { createCrewAction, updateCrewAction, type CrewActionResult } from '@/lib/server/crew-actions';
import type { CrewErrors, CrewRole } from '@/lib/server/crew';
import Badge from '../Badge';
import Button from '../Button';
import { ErrorSummary, Field, Segmented } from '../Field';
import FormBar, { barState } from '../FormBar';
import { AsideCard, FormLayout, FormSection, Tips } from '../FormLayout';
import { toast } from '../Toast';
import { useFormGuard, useSavedFlash } from '../formGuard';

/* Add a driver or cleaner (/admin/crew/new) or change one's details (/admin/crew/[id]). They never
   sign in, so it is short: role, name, mobile number, and a licence number for drivers. Beside it,
   their ID card follows what is typed (and on their page shows how each paper stands). A phone that
   can't be used says so as soon as the field is left; every problem shows next to its field and at
   the top; what was typed always stays. On their page, `before` and `after` are the rest of the
   main column (documents, photo, personal details, status). */

const OFFLINE = 'Not saved. Check the connection and try again.';

const ROLES: { value: CrewRole; label: string }[] = [
  { value: 'driver', label: 'Driver' },
  { value: 'cleaner', label: 'Cleaner' },
];

const ROLE_HINT: Record<CrewRole, string> = {
  driver: 'Drives the bus. Every route allocation needs one.',
  cleaner: 'Travels with the bus and keeps it ready. Optional on a route.',
};

const TITLE: Record<CrewRole, string> = { driver: 'Driver', cleaner: 'Cleaner' };

/** Run a Server Action; a dropped connection comes back as a readable error, never a crash. */
export async function callCrewAction(run: () => Promise<CrewActionResult>): Promise<CrewActionResult | null> {
  try {
    // undefined when the action redirected (signed out meanwhile): the router is already moving
    return (await run()) ?? null;
  } catch {
    return { ok: false, errors: { form: OFFLINE } };
  }
}

export const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

type Existing = { id: number; role: CrewRole; name: string; phone: string; licenceNo: string | null };

/** What the ID card shows of a person's file on their page: photo, licence class, each paper's expiry. */
export type CardFile = {
  photoPath: string | null;
  licenceClass: string | null;
  papers: { type: DocumentType; expiresOn: string | null }[];
  today: string;
};

type Values = { role: CrewRole; name: string; phone: string; licenceNo: string };

export default function CrewForm({
  existing,
  defaultRole = 'driver',
  file,
  before,
  after,
}: {
  existing?: Existing;
  defaultRole?: CrewRole;
  file?: CardFile;
  before?: React.ReactNode;
  after?: React.ReactNode;
}) {
  const router = useRouter();
  const editing = existing !== undefined;
  const [initial, setInitial] = useState<Values>(() => ({
    role: existing?.role ?? defaultRole,
    name: existing?.name ?? '',
    phone: existing ? formatPhone(existing.phone) : '',
    licenceNo: existing?.licenceNo ?? '',
  }));
  const [role, setRole] = useState<CrewRole>(initial.role);
  const [name, setName] = useState(initial.name);
  const [phone, setPhone] = useState(initial.phone);
  const [licenceNo, setLicenceNo] = useState(initial.licenceNo);
  const [errors, setErrors] = useState<CrewErrors>({});
  const [phoneLeft, setPhoneLeft] = useState(false);
  const [pending, setPending] = useState(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [saved, markSaved] = useSavedFlash(`crew-${existing?.id ?? 'new'}`);

  const dirty = JSON.stringify({ role, name, phone, licenceNo }) !== JSON.stringify(initial);
  useFormGuard({ dirty, root: formRef });

  // a problem is fixed as soon as that field changes: drop its message
  const clear = (key: keyof CrewErrors) => setErrors((e) => (e[key] || e.form ? { ...e, [key]: undefined, form: undefined } : e));
  const phoneProblem = phone.trim() && !normalizePhone(phone) ? BAD_PHONE : undefined;

  function discard() {
    setName(initial.name);
    setPhone(initial.phone);
    setLicenceNo(initial.licenceNo);
    setErrors({});
    setPhoneLeft(false);
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setErrors({});
    const details = { name, phone, licenceNo: role === 'driver' ? licenceNo : '' };
    const result = await callCrewAction(() => (existing ? updateCrewAction(existing.id, details) : createCrewAction({ ...details, role })));
    if (!result) {
      setPending(false);
      return;
    }
    if (!result.ok) {
      setPending(false);
      setErrors(result.errors);
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    if (existing) {
      // what was saved is the new starting point, tidied as the server stores it
      const stored = normalizePhone(phone);
      const next: Values = {
        role,
        name: name.trim().replace(/\s+/g, ' '),
        phone: stored ? formatPhone(stored) : phone.trim(),
        licenceNo: role === 'driver' ? licenceNo.trim().replace(/\s+/g, ' ').toUpperCase() : '',
      };
      setInitial(next);
      setName(next.name);
      setPhone(next.phone);
      setLicenceNo(next.licenceNo);
      setPhoneLeft(false);
      setPending(false);
      markSaved();
      toast('Changes saved');
      router.refresh();
      return;
    }
    toast(`${firstName(name)} added as a ${role}`);
    // stays busy while the list opens, filtered to the role just added
    router.push(`/admin/crew?role=${role}`);
  }

  const summaryFields = [
    { key: 'role', id: 'cw-role', label: 'Role' },
    { key: 'name', id: 'cw-name', label: 'Name' },
    { key: 'phone', id: 'cw-phone', label: 'Mobile number' },
    { key: 'licenceNo', id: 'cw-licence', label: 'Licence number' },
  ];

  const aside = (
    <>
      <CrewCard role={role} name={name} phone={phone} licenceNo={role === 'driver' ? licenceNo : ''} file={file} />
      <Tips
        items={
          editing
            ? ['Papers that run out within 30 days are flagged here and on the overview.', 'Disable someone who has left, at the foot of this page. Their trips keep their name.']
            : [
                'Drivers and cleaners don’t sign in. You pick them when you put a bus on a route.',
                'After adding, open their page to add their licence, Aadhaar and other papers, and a photo.',
              ]
        }
      />
    </>
  );

  return (
    <FormLayout aside={aside}>
      {before}
      <form ref={formRef} className="fp-form" onSubmit={save} noValidate aria-busy={pending || undefined} data-saved={saved || undefined}>
        <ErrorSummary ref={summaryRef} errors={errors} fields={summaryFields} />

        {editing ? null : (
          <FormSection id="cw-h-role" title="Role" description="What they do on the bus.">
            <Segmented
              name="cw-role"
              legend="Role"
              value={role}
              options={ROLES}
              onChange={(r) => {
                setRole(r);
                setErrors({});
              }}
              hint={ROLE_HINT[role]}
              hideLegend
            />
          </FormSection>
        )}

        <FormSection
          id="cw-h-details"
          title="Details"
          description={editing ? `Who they are and how the office reaches them. Role can’t be changed: add them again as a ${role === 'driver' ? 'cleaner' : 'driver'} if needed.` : 'Who they are and how the office and conductors reach them.'}
        >
          <Field id="cw-name" label="Name" error={errors.name}>
            {(c) => (
              <input
                {...c}
                className="st-input"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  clear('name');
                }}
                autoComplete="off"
                maxLength={191}
              />
            )}
          </Field>
          <Field
            id="cw-phone"
            label="Mobile number"
            span={role === 'driver' ? 6 : 12}
            error={errors.phone}
            valid={phoneLeft && phone.trim() !== '' && !errors.phone && !phoneProblem}
            hint="10 digits, like 98400 12345."
          >
            {(c) => (
              <input
                {...c}
                className="st-input"
                type="tel"
                inputMode="tel"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  clear('phone');
                }}
                onBlur={() => {
                  setPhoneLeft(true);
                  if (phoneProblem) setErrors((e) => ({ ...e, phone: phoneProblem }));
                }}
                autoComplete="off"
                maxLength={32}
              />
            )}
          </Field>
          {role === 'driver' ? (
            <Field id="cw-licence" label="Driving licence number" span={6} optional error={errors.licenceNo} hint="Like TN01 20190001234.">
              {(c) => (
                <input
                  {...c}
                  className="st-input"
                  value={licenceNo}
                  onChange={(e) => {
                    setLicenceNo(e.target.value);
                    clear('licenceNo');
                  }}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  maxLength={32}
                />
              )}
            </Field>
          ) : null}
        </FormSection>

        <FormBar float={editing ? 'dirty' : 'always'} state={barState({ pending, saved, dirty })} idle={editing ? 'All changes saved' : 'Add their papers and photo after this'}>
          {editing ? (
            dirty && !pending ? (
              <Button variant="ghost" onClick={discard}>
                Discard
              </Button>
            ) : null
          ) : (
            <Button href="/admin/crew" variant="ghost">
              Cancel
            </Button>
          )}
          <Button type="submit" variant="primary" icon={editing ? CheckIcon : PlusIcon} loading={pending} disabled={editing && !dirty}>
            {pending ? (editing ? 'Saving' : 'Adding') : editing ? 'Save changes' : `Add ${role}`}
          </Button>
        </FormBar>
      </form>
      {after}
    </FormLayout>
  );
}

/** Short names for the paper pills on the card. */
const SHORT: Record<DocumentType, string> = {
  licence: 'Licence',
  badge: 'PSV badge',
  aadhaar: 'Aadhaar',
  police: 'Police',
  medical: 'Medical',
  address: 'Address',
  other: 'Other',
};

const PILL_WORD = { ok: 'in date', soon: 'renew soon', expired: 'expired', missing: 'not on file' } as const;

/** The ID card beside the form: photo or initials, name, role, phone, licence, and each paper's state. */
function CrewCard({ role, name, phone, licenceNo, file }: { role: CrewRole; name: string; phone: string; licenceNo: string; file?: CardFile }) {
  const stored = normalizePhone(phone);
  const phoneShown = phone.trim() ? (stored ? formatPhone(stored) : phone.trim()) : '';
  const kinds = documentTypesFor(role).filter((t) => t !== 'other');
  const pill = (t: DocumentType): keyof typeof PILL_WORD => {
    const doc = file?.papers.find((p) => p.type === t);
    if (!doc) return 'missing';
    const s = documentStatus(doc.expiresOn, file!.today).status;
    return s === 'none' ? 'ok' : s;
  };
  return (
    <AsideCard title="ID card" meta={file ? undefined : 'Follows what you type'}>
      <div className="pv-id">
        <span className="pv-id__avatar pv-id__avatar--square" aria-hidden={file?.photoPath ? undefined : true}>
          {file?.photoPath ? (
            // eslint-disable-next-line @next/next/no-img-element -- private file, admin-only route
            <img src={`/admin/files/${file.photoPath}`} alt={`Photo of ${name}`} />
          ) : name.trim() ? (
            initials(name)
          ) : (
            '?'
          )}
        </span>
        <div className="pv-id__text">
          <p className={`pv-id__name${name.trim() ? '' : ' is-blank'}`}>{name.trim() || 'Their name'}</p>
          <Badge tone="plain">{TITLE[role]}</Badge>
        </div>
      </div>
      <dl className="pv-rows">
        <div>
          <dt>Mobile</dt>
          <dd className={phoneShown ? undefined : 'is-blank'}>{phoneShown || 'Not given'}</dd>
        </div>
        {role === 'driver' ? (
          <div>
            <dt>Licence</dt>
            <dd className={licenceNo.trim() ? undefined : 'is-blank'}>
              {licenceNo.trim() ? licenceNo.trim().replace(/\s+/g, ' ').toUpperCase() : 'Not added'}
              {licenceNo.trim() && file?.licenceClass ? <span className="pv-id__sub">{` (${file.licenceClass})`}</span> : null}
            </dd>
          </div>
        ) : null}
        <div>
          <dt>Papers</dt>
          <dd>
            <ul className="pv-dots" aria-label="Papers">
              {kinds.map((t) => {
                const s = pill(t);
                return (
                  <li key={t} className="pv-dot" data-status={s}>
                    {SHORT[t]}
                    <span className="sr-only">{`: ${documentTitle(t)} ${PILL_WORD[s]}`}</span>
                  </li>
                );
              })}
            </ul>
          </dd>
        </div>
      </dl>
      <p className="pv-note">{file ? 'Green is in date, amber runs out within 30 days, red has run out, dashed is not on file.' : 'Papers and a photo are added on their page, after this.'}</p>
    </AsideCard>
  );
}
