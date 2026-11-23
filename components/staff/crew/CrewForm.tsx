'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { CheckIcon, PlusIcon } from '@/components/icons';
import { formatPhone } from '@/lib/format';
import { createCrewAction, updateCrewAction, type CrewActionResult } from '@/lib/server/crew-actions';
import type { CrewErrors, CrewRole } from '@/lib/server/crew';
import Badge from '../Badge';
import Button from '../Button';
import { ErrorSummary, Field, Segmented } from '../Field';
import { toast } from '../Toast';

/* Add a driver or cleaner (/admin/crew/new) or change one's details (/admin/crew/[id]). They never
   sign in, so it is short: role, name, mobile number, and a licence number for drivers. Every
   problem shows next to its field and at the top; what was typed always stays. */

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

export default function CrewForm({ existing, defaultRole = 'driver' }: { existing?: Existing; defaultRole?: CrewRole }) {
  const router = useRouter();
  const editing = existing !== undefined;
  const [role, setRole] = useState<CrewRole>(existing?.role ?? defaultRole);
  const [name, setName] = useState(existing?.name ?? '');
  const [phone, setPhone] = useState(existing ? formatPhone(existing.phone) : '');
  const [licenceNo, setLicenceNo] = useState(existing?.licenceNo ?? '');
  const [errors, setErrors] = useState<CrewErrors>({});
  const [pending, setPending] = useState(false);
  const summaryRef = useRef<HTMLDivElement>(null);

  // a problem is fixed as soon as that field changes: drop its message
  const clear = (key: keyof CrewErrors) => setErrors((e) => (e[key] || e.form ? { ...e, [key]: undefined, form: undefined } : e));

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setErrors({});
    const details = { name, phone, licenceNo: role === 'driver' ? licenceNo : '' };
    const result = await callCrewAction(() => (existing ? updateCrewAction(existing.id, details) : createCrewAction({ ...details, role })));
    if (!result) return;
    if (!result.ok) {
      setPending(false);
      setErrors(result.errors);
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    if (existing) {
      setPending(false);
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

  return (
    <form className="st-panel sf-form" onSubmit={save} noValidate aria-busy={pending || undefined}>
      <ErrorSummary ref={summaryRef} errors={errors} fields={summaryFields} />

      <section className="sf-section" aria-labelledby="cw-h-role">
        <div className="sf-section__head">
          <h2 className="sf-section__title" id="cw-h-role">
            Role
          </h2>
          <p className="sf-section__desc">{editing ? 'Fixed once they are added.' : 'What they do on the bus.'}</p>
        </div>
        <div className="sf-section__body">
          {editing ? (
            <div className="st-field">
              <p className="sr-only" id="cw-role">
                Role
              </p>
              <p>
                <Badge tone="plain">{TITLE[role]}</Badge>
              </p>
              <p className="st-field__hint">
                Role can’t be changed. If they now work as a {role === 'driver' ? 'cleaner' : 'driver'}, add them again in that role.
              </p>
            </div>
          ) : (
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
          )}
        </div>
      </section>

      <section className="sf-section" aria-labelledby="cw-h-details">
        <div className="sf-section__head">
          <h2 className="sf-section__title" id="cw-h-details">
            Details
          </h2>
          <p className="sf-section__desc">Who they are and how the office and conductors reach them.</p>
        </div>
        <div className="sf-section__body">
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
          <Field id="cw-phone" label="Mobile number" error={errors.phone} hint="10 digits, like 98400 12345.">
            {(c) => (
              <input
                {...c}
                className="st-input st-input--short"
                type="tel"
                inputMode="tel"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  clear('phone');
                }}
                autoComplete="off"
                maxLength={32}
              />
            )}
          </Field>
          {role === 'driver' ? (
            <Field id="cw-licence" label="Driving licence number" optional error={errors.licenceNo} hint="Like TN01 20190001234. Handy for checks on the road.">
              {(c) => (
                <input
                  {...c}
                  className="st-input st-input--short"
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
        </div>
      </section>

      <div className="sf-actions">
        {editing ? null : (
          <Button href="/admin/crew" variant="ghost">
            Cancel
          </Button>
        )}
        <Button type="submit" variant="primary" icon={editing ? CheckIcon : PlusIcon} loading={pending}>
          {pending ? (editing ? 'Saving' : 'Adding') : editing ? 'Save changes' : `Add ${role}`}
        </Button>
      </div>
    </form>
  );
}
