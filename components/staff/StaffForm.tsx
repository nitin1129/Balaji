'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { CheckIcon, PlusIcon } from '@/components/icons';
import { BAD_EMAIL, BAD_PHONE, isEmail, normalizePhone } from '@/lib/domain/contact';
import { formatPhone, initials } from '@/lib/format';
import { roleTitle, type StaffRole } from '@/lib/roles';
import { createStaffAction, updateStaffAction, type StaffActionResult } from '@/lib/server/staff-actions';
import type { BusChoice, StaffErrors } from '@/lib/server/staff';
import Badge from './Badge';
import Button from './Button';
import { ErrorSummary, Field, Segmented, Switch } from './Field';
import FormBar, { barState } from './FormBar';
import { AsideCard, FormLayout, FormSection, Tips } from './FormLayout';
import PasswordField, { CopyButton } from './PasswordField';
import { toast } from './Toast';
import { useFormGuard, useSavedFlash } from './formGuard';

/* Add a staff member (/admin/staff/new) or change one's details (/admin/staff/[id]). Role comes
   first because it decides the rest: a conductor needs a phone and a bus, the ticket team may be
   allowed to edit UPI IDs, an admin needs nothing more. Beside the form, their sign-in card follows
   what is typed. A phone or email that can't be used says so as soon as the field is left; every
   problem the server finds is shown next to its field and listed at the top; what was typed always
   stays. `after` is the rest of the main column on the edit page (password, access). */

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

type Values = { role: StaffRole; name: string; phone: string; email: string; busId: string; canEditUpi: boolean; password: string };
type Checked = 'name' | 'phone' | 'email';

/** The values as the server keeps them: one-space names, a phone as 98400 12345, a lower-case email. */
function tidied(v: Values): Values {
  const stored = normalizePhone(v.phone);
  return {
    ...v,
    name: v.name.trim().replace(/\s+/g, ' '),
    phone: v.phone.trim() ? (stored ? formatPhone(stored) : v.phone.trim()) : '',
    email: v.email.trim().toLowerCase(),
    busId: v.role === 'conductor' ? v.busId : '',
    canEditUpi: v.role === 'team' && v.canEditUpi,
    password: '',
  };
}

/** A problem the browser can see as soon as a field is left; the server checks everything again. */
function blurProblem(key: Checked, v: Values): string | undefined {
  if (key === 'phone') return v.phone.trim() && !normalizePhone(v.phone) ? BAD_PHONE : undefined;
  if (key === 'email') return v.email.trim() && !isEmail(v.email.trim().toLowerCase()) ? BAD_EMAIL : undefined;
  return v.name.trim().length > 191 ? 'Use a shorter name' : undefined;
}

export default function StaffForm({
  buses,
  existing,
  defaultRole = 'conductor',
  after,
}: {
  buses: BusChoice[];
  /** The person being edited; absent when adding someone new. */
  existing?: Existing;
  defaultRole?: StaffRole;
  /** More of the page's main column, under the form (the edit page's password and access panels). */
  after?: React.ReactNode;
}) {
  const router = useRouter();
  const editing = existing !== undefined;
  const [initial, setInitial] = useState<Values>(() => ({
    role: existing?.role ?? defaultRole,
    name: existing?.name ?? '',
    phone: existing?.phone ? formatPhone(existing.phone) : '',
    email: existing?.email ?? '',
    busId: existing?.busId ? String(existing.busId) : '',
    canEditUpi: existing?.canEditUpi ?? false,
    password: '',
  }));
  const [role, setRole] = useState<StaffRole>(initial.role);
  const [name, setName] = useState(initial.name);
  const [phone, setPhone] = useState(initial.phone);
  const [email, setEmail] = useState(initial.email);
  const [busId, setBusId] = useState(initial.busId);
  const [canEditUpi, setCanEditUpi] = useState(initial.canEditUpi);
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<StaffErrors>({});
  const [left, setLeft] = useState<Set<Checked>>(() => new Set());
  const [pending, setPending] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [saved, markSaved] = useSavedFlash(`staff-${existing?.id ?? 'new'}`);

  const values: Values = { role, name, phone, email, busId, canEditUpi, password };
  const dirty = created === null && JSON.stringify(values) !== JSON.stringify(initial);
  useFormGuard({ dirty, root: formRef });

  // a problem is fixed as soon as that field changes: drop its message
  const clear = (key: keyof StaffErrors) => setErrors((e) => (e[key] || e.form ? { ...e, [key]: undefined, form: undefined } : e));

  /** Leaving a field: say at once if it can't be used; otherwise it gets a tick. */
  const leave = (key: Checked) => {
    setLeft((l) => (l.has(key) ? l : new Set(l).add(key)));
    const problem = blurProblem(key, values);
    if (problem) setErrors((e) => ({ ...e, [key]: problem }));
  };
  const looksRight = (key: Checked) => left.has(key) && values[key].trim() !== '' && !errors[key] && !blurProblem(key, values);

  function discard() {
    setRole(initial.role);
    setName(initial.name);
    setPhone(initial.phone);
    setEmail(initial.email);
    setBusId(initial.busId);
    setCanEditUpi(initial.canEditUpi);
    setPassword('');
    setErrors({});
    setLeft(new Set());
  }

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
      // what was saved is the new starting point, tidied as the server stores it, so nothing reads as unsaved
      const next = tidied(values);
      setInitial(next);
      setName(next.name);
      setPhone(next.phone);
      setEmail(next.email);
      setBusId(next.busId);
      setCanEditUpi(next.canEditUpi);
      setLeft(new Set());
      markSaved();
      toast('Changes saved');
      router.refresh();
      return;
    }
    toast(`${firstName(name)} added`);
    setCreated({ name: name.trim(), phone: phone.trim(), email: email.trim().toLowerCase(), password });
    router.refresh();
  }

  const busCode = buses.find((b) => String(b.id) === busId)?.code ?? null;

  if (created) {
    return (
      <FormLayout
        aside={<StaffCard role={role} name={created.name} phone={created.phone} email={created.email} busCode={busCode} canEditUpi={canEditUpi} />}
      >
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
            setLeft(new Set());
          }}
        />
      </FormLayout>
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

  const aside = (
    <>
      <StaffCard role={role} name={name} phone={phone} email={email} busCode={busCode} canEditUpi={canEditUpi} />
      <Tips
        items={
          editing
            ? ['A new phone or email changes what they sign in with. Tell them.', 'To give someone another role, add a new account and disable this one.']
            : [
                'They sign in with the phone or email you give here, and the password below.',
                'After adding, copy the sign-in details and send them. The password is shown once.',
                role === 'conductor' ? 'A conductor works on one bus. You can move them to another later.' : 'Disable an account when someone leaves, instead of sharing it.',
              ]
        }
      />
    </>
  );

  return (
    <FormLayout aside={aside}>
      <form ref={formRef} className="fp-form" onSubmit={save} noValidate aria-busy={pending || undefined} data-saved={saved || undefined}>
        <ErrorSummary ref={summaryRef} errors={errors} fields={summaryFields} />

        {editing ? null : (
          <FormSection id="sf-h-role" title="Role" description="Decides what they can do and which details they need.">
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
          </FormSection>
        )}

        <FormSection id="sf-h-details" title="Details" description="Who they are and how to reach them.">
          <Field id="sf-name" label="Name" error={errors.name} valid={looksRight('name')}>
            {(c) => (
              <input
                {...c}
                className="st-input"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  clear('name');
                }}
                onBlur={() => leave('name')}
                autoComplete="off"
                maxLength={191}
              />
            )}
          </Field>
          <Field
            id="sf-phone"
            label="Mobile number"
            span={6}
            optional={role !== 'conductor'}
            error={errors.phone}
            valid={looksRight('phone')}
            hint={role === 'conductor' ? 'Passengers and agents call it. 10 digits, like 98400 12345.' : '10 digits, like 98400 12345. A phone or an email, or both.'}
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
                onBlur={() => leave('phone')}
                autoComplete="off"
                maxLength={32}
              />
            )}
          </Field>
          <Field id="sf-email" label="Email" span={6} optional error={errors.email} valid={looksRight('email')}>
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
                onBlur={() => leave('email')}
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
              span={6}
              error={errors.busId}
              hint={`Each bus has one conductor.${takenNote ? ' A bus that already has one is listed but can’t be chosen.' : ''}`}
            >
              {(c) => (
                <select
                  {...c}
                  className="st-select"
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
        </FormSection>

        {role === 'team' ? (
          <FormSection id="sf-h-perm" title="Permissions" description="Extra things this person may do.">
            <Switch
              id="sf-upi"
              label="May edit UPI IDs"
              checked={canEditUpi}
              onChange={setCanEditUpi}
              hint="Lets them add and change the UPI IDs customers pay to. Leave off unless they handle payments."
            />
          </FormSection>
        ) : null}

        {!editing ? (
          <FormSection id="sf-h-pass" title="Sign-in" description="The password they type with their phone or email. You can set a new one later.">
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
          </FormSection>
        ) : null}

        <FormBar float={editing ? 'dirty' : 'always'} state={barState({ pending, saved, dirty })} idle={editing ? 'All changes saved' : 'They can sign in as soon as you add them'}>
          {editing ? (
            dirty && !pending ? (
              <Button variant="ghost" onClick={discard}>
                Discard
              </Button>
            ) : null
          ) : (
            <Button href="/admin/staff" variant="ghost">
              Cancel
            </Button>
          )}
          <Button type="submit" variant="primary" icon={editing ? CheckIcon : PlusIcon} loading={pending} disabled={editing && !dirty}>
            {pending ? (editing ? 'Saving' : 'Adding') : editing ? 'Save changes' : SUBMIT[role]}
          </Button>
        </FormBar>
      </form>
      {after}
    </FormLayout>
  );
}

const ROLE_NOTE: Record<StaffRole, string> = {
  conductor: 'Signs in to the conductor screens for their bus.',
  team: 'Signs in to the ticket team screens.',
  admin: 'Signs in here, to the admin area.',
};

/** The sign-in card beside the form: who it is, their role and what they sign in with, as typed. */
function StaffCard({
  role,
  name,
  phone,
  email,
  busCode,
  canEditUpi,
}: {
  role: StaffRole;
  name: string;
  phone: string;
  email: string;
  busCode: string | null;
  canEditUpi: boolean;
}) {
  const stored = normalizePhone(phone);
  const phoneShown = phone.trim() ? (stored ? formatPhone(stored) : phone.trim()) : '';
  const emailShown = email.trim().toLowerCase();
  return (
    <AsideCard title="Sign-in card" meta="Follows what you type">
      <div className="pv-id">
        <span className="pv-id__avatar" aria-hidden="true">
          {name.trim() ? initials(name) : '?'}
        </span>
        <div className="pv-id__text">
          <p className={`pv-id__name${name.trim() ? '' : ' is-blank'}`}>{name.trim() || 'Their name'}</p>
          <Badge tone="plain">{roleTitle(role)}</Badge>
        </div>
      </div>
      <dl className="pv-rows">
        <div>
          <dt>Phone</dt>
          <dd className={phoneShown ? undefined : 'is-blank'}>{phoneShown || 'Not given'}</dd>
        </div>
        <div>
          <dt>Email</dt>
          <dd className={emailShown ? undefined : 'is-blank'}>{emailShown || 'Not given'}</dd>
        </div>
        {role === 'conductor' ? (
          <div>
            <dt>Bus</dt>
            <dd className={busCode ? undefined : 'is-blank'}>{busCode ?? 'Not chosen yet'}</dd>
          </div>
        ) : null}
        {role === 'team' ? (
          <div>
            <dt>UPI IDs</dt>
            <dd>{canEditUpi ? 'May edit' : 'Can’t edit'}</dd>
          </div>
        ) : null}
      </dl>
      <p className="pv-note">{phoneShown || emailShown ? ROLE_NOTE[role] : 'Needs a phone or an email to sign in with.'}</p>
    </AsideCard>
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
          Done
        </Button>
      </div>
    </section>
  );
}
