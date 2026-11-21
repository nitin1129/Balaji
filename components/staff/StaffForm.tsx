'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { CheckIcon, PlusIcon } from '@/components/icons';
import { formatPhone } from '@/lib/format';
import { roleTitle, type StaffRole } from '@/lib/roles';
import { createStaffAction, updateStaffAction, type StaffActionResult } from '@/lib/server/staff-actions';
import type { BusChoice, StaffErrors } from '@/lib/server/staff';
import Badge from './Badge';
import Button from './Button';
import { ErrorSummary, Field, Segmented, Switch } from './Field';
import PasswordField, { CopyButton } from './PasswordField';
import { toast } from './Toast';

/* Add a staff member (/admin/staff/new) or change one's details (/admin/staff/[id]). Role comes
   first because it decides the rest: a conductor needs a phone and a bus, the ticket team may be
   allowed to edit UPI IDs, an admin needs nothing more. Every problem is shown next to its field
   and listed at the top; what was typed always stays. */

export const OFFLINE = 'Not saved. Check the connection and try again.';

const ROLES: { value: StaffRole; label: string }[] = [
  { value: 'conductor', label: 'Conductor' },
  { value: 'team', label: 'Ticket team' },
  { value: 'admin', label: 'Admin' },
];

const ROLE_HINT: Record<StaffRole, string> = {
  conductor: 'Works on one bus: sells and checks tickets on board. Passengers and agents call them.',
  team: 'Handles bookings and questions from customers on the website.',
  admin: 'Can change everything here, including staff accounts.',
};

const SUBMIT: Record<StaffRole, string> = {
  conductor: 'Add conductor',
  team: 'Add to ticket team',
  admin: 'Add admin',
};

/** Run a Server Action; a dropped connection comes back as a readable error, never a crash. */
export async function callAction(run: () => Promise<StaffActionResult>): Promise<StaffActionResult | null> {
  try {
    // undefined when the action redirected (signed out meanwhile): the router is already moving
    return (await run()) ?? null;
  } catch {
    return { ok: false, errors: { form: OFFLINE } };
  }
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

type Existing = {
  id: number;
  role: StaffRole;
  name: string;
  phone: string | null;
  email: string | null;
  busId: number | null;
  canEditUpi: boolean;
  status: 'active' | 'disabled';
};

type Created = { name: string; phone: string; email: string; password: string };

export default function StaffForm({
  buses,
  existing,
  defaultRole = 'conductor',
}: {
  buses: BusChoice[];
  /** The person being edited; absent when adding someone new. */
  existing?: Existing;
  defaultRole?: StaffRole;
}) {
  const router = useRouter();
  const editing = existing !== undefined;
  const [role, setRole] = useState<StaffRole>(existing?.role ?? defaultRole);
  const [name, setName] = useState(existing?.name ?? '');
  const [phone, setPhone] = useState(existing?.phone ? formatPhone(existing.phone) : '');
  const [email, setEmail] = useState(existing?.email ?? '');
  const [busId, setBusId] = useState(existing?.busId ? String(existing.busId) : '');
  const [canEditUpi, setCanEditUpi] = useState(existing?.canEditUpi ?? false);
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<StaffErrors>({});
  const [pending, setPending] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  const summaryRef = useRef<HTMLDivElement>(null);

  // a problem is fixed as soon as that field changes: drop its message
  const clear = (key: keyof StaffErrors) => setErrors((e) => (e[key] || e.form ? { ...e, [key]: undefined, form: undefined } : e));

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setErrors({});
    const details = { name, phone, email, busId: role === 'conductor' ? busId : '', canEditUpi: role === 'team' && canEditUpi };
    const result = await callAction(() =>
      existing ? updateStaffAction(existing.id, details) : createStaffAction({ ...details, role, password }),
    );
    setPending(false);
    if (!result) return;
    if (!result.ok) {
      setErrors(result.errors);
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    if (existing) {
      toast('Changes saved');
      router.refresh();
      return;
    }
    toast(`${firstName(name)} added`);
    setCreated({ name: name.trim(), phone: phone.trim(), email: email.trim().toLowerCase(), password });
    router.refresh();
  }

  if (created) {
    return (
      <SignInDetails
        created={created}
        onAnother={() => {
          setCreated(null);
          setName('');
          setPhone('');
          setEmail('');
          setBusId('');
          setCanEditUpi(false);
          setPassword('');
        }}
      />
    );
  }

  const takenNote = buses.some((b) => b.conductor && b.conductor.id !== existing?.id);
  const summaryFields = [
    { key: 'role', id: 'sf-role', label: 'Role' },
    { key: 'name', id: 'sf-name', label: 'Name' },
    { key: 'phone', id: 'sf-phone', label: 'Phone' },
    { key: 'email', id: 'sf-email', label: 'Email' },
    { key: 'busId', id: 'sf-bus', label: 'Bus' },
    { key: 'password', id: 'sf-password', label: 'Password' },
  ];

  return (
    <form className="st-panel sf-form" onSubmit={save} noValidate aria-busy={pending || undefined}>
      <ErrorSummary ref={summaryRef} errors={errors} fields={summaryFields} />

      <section className="sf-section" aria-labelledby="sf-h-role">
        <div className="sf-section__head">
          <h2 className="sf-section__title" id="sf-h-role">
            Role
          </h2>
          <p className="sf-section__desc">
            {editing ? 'Fixed once the account exists.' : 'Decides what they can do and which details they need.'}
          </p>
        </div>
        <div className="sf-section__body">
          {editing ? (
            <div className="st-field">
              <p className="sr-only" id="sf-role">
                Role
              </p>
              <p>
                <Badge tone="plain">{roleTitle(role)}</Badge>
              </p>
              <p className="st-field__hint">
                Role can’t be changed. To give someone another role, add a new account for them and disable this one.
              </p>
            </div>
          ) : (
            <Segmented
              name="sf-role"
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

      <section className="sf-section" aria-labelledby="sf-h-details">
        <div className="sf-section__head">
          <h2 className="sf-section__title" id="sf-h-details">
            Details
          </h2>
          <p className="sf-section__desc">Who they are and how to reach them.</p>
        </div>
        <div className="sf-section__body">
          <Field id="sf-name" label="Name" error={errors.name}>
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
            id="sf-phone"
            label="Mobile number"
            optional={role !== 'conductor'}
            error={errors.phone}
            hint={
              role === 'conductor'
                ? 'Required. Passengers and agents call this number. 10 digits, like 98400 12345.'
                : '10 digits, like 98400 12345. Add a phone or an email, or both.'
            }
          >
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
          <Field id="sf-email" label="Email" optional error={errors.email}>
            {(c) => (
              <input
                {...c}
                className="st-input"
                type="email"
                inputMode="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  clear('email');
                  if (errors.phone?.startsWith('Add a phone')) clear('phone');
                }}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                maxLength={191}
              />
            )}
          </Field>
          {role !== 'conductor' ? null : buses.length === 0 ? (
            <div className="st-callout st-callout--warning">
              <p>
                <strong>There are no buses yet.</strong> Add a bus first, then its conductor.
              </p>
            </div>
          ) : (
            <Field
              id="sf-bus"
              label="Bus"
              error={errors.busId}
              hint={`Each bus has one conductor.${takenNote ? ' A bus that already has one is listed but can’t be chosen.' : ''}`}
            >
              {(c) => (
                <select
                  {...c}
                  className="st-select st-input--short"
                  value={busId}
                  onChange={(e) => {
                    setBusId(e.target.value);
                    clear('busId');
                  }}
                >
                  <option value="" disabled>
                    Choose a bus
                  </option>
                  {buses.map((b) => {
                    const taken = b.conductor && b.conductor.id !== existing?.id;
                    return (
                      <option key={b.id} value={b.id} disabled={Boolean(taken)}>
                        {taken ? `${b.code} (conductor: ${b.conductor!.name})` : b.code}
                      </option>
                    );
                  })}
                </select>
              )}
            </Field>
          )}
        </div>
      </section>

      {role === 'team' ? (
        <section className="sf-section" aria-labelledby="sf-h-perm">
          <div className="sf-section__head">
            <h2 className="sf-section__title" id="sf-h-perm">
              Permissions
            </h2>
            <p className="sf-section__desc">Extra things this person may do.</p>
          </div>
          <div className="sf-section__body">
            <Switch
              id="sf-upi"
              label="May edit UPI IDs"
              checked={canEditUpi}
              onChange={setCanEditUpi}
              hint="Lets them add and change the UPI IDs customers pay to. Leave off unless they handle payments."
            />
          </div>
        </section>
      ) : null}

      {!editing ? (
        <section className="sf-section" aria-labelledby="sf-h-pass">
          <div className="sf-section__head">
            <h2 className="sf-section__title" id="sf-h-pass">
              Sign-in
            </h2>
            <p className="sf-section__desc">The password they type with their phone or email. You can set a new one later.</p>
          </div>
          <div className="sf-section__body">
            <PasswordField
              id="sf-password"
              value={password}
              onChange={(v) => {
                setPassword(v);
                clear('password');
              }}
              error={errors.password}
              forWhom={name}
            />
          </div>
        </section>
      ) : null}

      <div className="sf-actions">
        {editing ? null : (
          <Button href="/admin/staff" variant="ghost">
            Cancel
          </Button>
        )}
        <Button type="submit" variant="primary" icon={editing ? CheckIcon : PlusIcon} loading={pending}>
          {pending ? (editing ? 'Saving' : 'Adding') : editing ? 'Save changes' : SUBMIT[role]}
        </Button>
      </div>
    </form>
  );
}

/** After adding someone: everything they need to sign in, once, ready to copy and send. */
function SignInDetails({ created, onAnother }: { created: Created; onAnother: () => void }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [origin, setOrigin] = useState('');
  useEffect(() => {
    setOrigin(window.location.origin);
    headingRef.current?.focus();
  }, []);

  const loginUrl = `${origin}/login`;
  const lines = [
    'Bus Radio Tickets: your staff sign-in',
    loginUrl,
    created.phone ? `Phone: ${created.phone}` : '',
    created.email ? `Email: ${created.email}` : '',
    `Password: ${created.password}`,
  ].filter(Boolean);

  return (
    <section className="st-panel sf-done" aria-labelledby="sf-done-title">
      <div className="sf-done__head">
        <span className="sf-done__mark" aria-hidden="true">
          <CheckIcon />
        </span>
        <div>
          <h2 className="sf-done__title" id="sf-done-title" ref={headingRef} tabIndex={-1}>
            {created.name} can sign in now
          </h2>
          <p className="sf-done__lede">Send them these details. The password is not shown again once you leave this page.</p>
        </div>
      </div>
      <dl className="sf-done__list">
        <div>
          <dt>Sign in at</dt>
          <dd>{loginUrl}</dd>
        </div>
        {created.phone ? (
          <div>
            <dt>Phone</dt>
            <dd>{created.phone}</dd>
          </div>
        ) : null}
        {created.email ? (
          <div>
            <dt>Email</dt>
            <dd>{created.email}</dd>
          </div>
        ) : null}
        <div>
          <dt>Password</dt>
          <dd className="sf-done__secret">{created.password}</dd>
        </div>
      </dl>
      <div className="sf-done__actions">
        <CopyButton text={lines.join('\n')} label="Copy sign-in details" what="Sign-in details" />
        <span className="sf-done__spacer" />
        <Button variant="ghost" onClick={onAnother}>
          Add another
        </Button>
        <Button href="/admin/staff" variant="primary">
          Back to staff
        </Button>
      </div>
    </section>
  );
}
