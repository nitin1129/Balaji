'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { CheckIcon, PlusIcon } from '@/components/icons';
import { BAD_EMAIL, BAD_PHONE, isEmail, normalizePhone } from '@/lib/domain/contact';
import { andMore, formatPhone, initials } from '@/lib/format';
import { roleTitle, type StaffRole } from '@/lib/roles';
import { createStaffAction, updateStaffAction, type StaffActionResult } from '@/lib/server/staff-actions';
import type { BusChoice, StaffErrors } from '@/lib/server/staff';
import Badge from './Badge';
import Button from './Button';
import { ErrorSummary, Field, Switch } from './Field';
import FormBar, { barState } from './FormBar';
import { AsideCard, FormLayout, FormSection, Tips } from './FormLayout';
import { useEditCard } from './EditCard';
import { ChoiceCards, GuidedBar, GuidedFrame, Rail, Step, Ticket, TicketPart, stampPause, useGuided, type Choice } from './Guided';
import PasswordField, { CopyButton } from './PasswordField';
import { toast } from './Toast';
import { useFormGuard, useSavedFlash } from './formGuard';

/* Add a staff member (/admin/staff/new) or change one's details (on /admin/staff/[id], inside its
   Contact card). Adding is a short journey: the role first, because it decides the rest (a conductor
   needs a phone, a usual bus is optional; the ticket team may be allowed to edit UPI IDs; an admin
   needs nothing more), then their details, the password, and a ticket to check before adding.
   Beside it, their sign-in card follows what is typed. A phone or email that can't be used says so
   as soon as the field is left; every problem the server finds is shown next to its field and
   listed at the top, opening the step it is on; what was typed always stays. */

export const OFFLINE = 'Not saved. Check the connection and try again.';

const ROLES: Choice<StaffRole>[] = [
  { value: 'conductor', title: 'Conductor', text: 'Sells and checks tickets on board.', glyph: 'conductor' },
  { value: 'team', title: 'Ticket team', text: 'Bookings and customer questions.', glyph: 'team' },
  { value: 'admin', title: 'Admin', text: 'Runs everything here.', glyph: 'admin' },
];

/** The shortest password the server takes (MIN_PASSWORD in lib/server/users.ts). */
const MIN_PASSWORD = 10;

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
}: {
  buses: BusChoice[];
  /** The person being edited (inside their Contact card); absent when adding someone new. */
  existing?: Existing;
  defaultRole?: StaffRole;
}) {
  const router = useRouter();
  const card = useEditCard();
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
  const [stamped, setStamped] = useState(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [saved, markSaved] = useSavedFlash(`staff-${existing?.id ?? 'new'}`);

  const values: Values = { role, name, phone, email, busId, canEditUpi, password };
  const dirty = created === null && JSON.stringify(values) !== JSON.stringify(initial);

  // the steps of adding someone, each with what it still needs (the server's own rules)
  const phoneBad = phone.trim() !== '' && !normalizePhone(phone);
  const emailBad = email.trim() !== '' && !isEmail(email.trim().toLowerCase());
  const g = useGuided([
    { id: 'role', label: 'Role', fields: ['role'] },
    {
      id: 'details',
      label: 'Details',
      fields: ['name', 'phone', 'email', 'busId'],
      need: !name.trim()
        ? 'Type their name'
        : phoneBad
          ? BAD_PHONE
          : role === 'conductor' && !phone.trim()
            ? 'Conductors need a phone number'
            : emailBad
              ? BAD_EMAIL
              : !phone.trim() && !email.trim()
                ? 'Add a phone number or an email to sign in with'
                : null,
    },
    { id: 'signin', label: 'Sign-in', fields: ['password'], need: password.length < MIN_PASSWORD ? `Set a password of at least ${MIN_PASSWORD} characters` : null },
    { id: 'check', label: 'Check' },
  ]);

  // Ctrl+S adds at once from any step (the bar's Add is on the last)
  useFormGuard({ dirty, root: formRef, submit: editing ? undefined : () => void save() });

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

  /** Continue pressed on a step that isn't ready: its fields say what is wrong. */
  function showStepProblems() {
    const id = g.current.id;
    if (id === 'details') {
      const e: StaffErrors = {};
      if (!name.trim()) e.name = 'Type their name';
      if (phoneBad) e.phone = BAD_PHONE;
      else if (role === 'conductor' && !phone.trim()) e.phone = 'Conductors need a phone number';
      else if (!phone.trim() && !email.trim()) e.phone = 'Add a phone number or an email to sign in with';
      if (emailBad) e.email = BAD_EMAIL;
      setErrors((old) => ({ ...old, ...e }));
      const first = e.name ? 'sf-name' : e.phone ? 'sf-phone' : e.email ? 'sf-email' : null;
      if (first) document.getElementById(first)?.focus();
    } else if (id === 'signin') {
      setErrors((old) => ({ ...old, password: `Use at least ${MIN_PASSWORD} characters` }));
      document.getElementById('sf-password')?.focus();
    }
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    if (editing) {
      event.preventDefault();
      void save();
      return;
    }
    g.submit(event, () => void save(), showStepProblems);
  }

  async function save() {
    if (pending) return;
    setPending(true);
    setErrors({});
    const details = { name, phone, email, busId: role === 'conductor' ? busId : '', canEditUpi: role === 'team' && canEditUpi };
    const result = await callAction(() =>
      existing ? updateStaffAction(existing.id, details) : createStaffAction({ ...details, role, password }),
    );
    if (!result?.ok) setPending(false);
    if (!result) return;
    if (!result.ok) {
      setErrors(result.errors);
      // one place for focus: the summary (the guided form also opens the step with the first problem)
      if (editing) requestAnimationFrame(() => summaryRef.current?.focus());
      else g.showProblems(result.errors);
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
      setPending(false);
      markSaved();
      toast('Changes saved');
      // in its card: the card refreshes the page and closes once the saved values have landed
      if (card) card.close(true);
      else router.refresh();
      return;
    }
    // stamp the ticket, then show the sign-in details (still busy meanwhile, so nothing is sent twice)
    setStamped(true);
    toast(`${firstName(name)} added`);
    const made = { name: name.trim(), phone: phone.trim(), email: email.trim().toLowerCase(), password };
    window.setTimeout(() => {
      setPending(false);
      setStamped(false);
      setCreated(made);
      router.refresh();
    }, stampPause());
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
            g.go(0);
          }}
        />
      </FormLayout>
    );
  }

  const summaryFields = [
    { key: 'role', id: 'sf-role', label: 'Role' },
    { key: 'name', id: 'sf-name', label: 'Name' },
    { key: 'phone', id: 'sf-phone', label: 'Phone' },
    { key: 'email', id: 'sf-email', label: 'Email' },
    { key: 'busId', id: 'sf-bus', label: 'Usual bus' },
    { key: 'password', id: 'sf-password', label: 'Password' },
  ];

  const detailFields = (
    <>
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
      {role !== 'conductor' ? null : (
        <Field
          id="sf-bus"
          label="Usual bus"
          optional
          span={6}
          error={errors.busId}
          hint="They are picked first when this bus is allocated. Several conductors can share one."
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
              <option value="">No usual bus</option>
              {buses.map((b) => {
                const others = b.conductors.filter((p) => p.id !== existing?.id).map((p) => p.name);
                return (
                  <option key={b.id} value={b.id}>
                    {others.length > 0 ? `${b.code} (usually ${andMore(others)} too)` : b.code}
                  </option>
                );
              })}
            </select>
          )}
        </Field>
      )}
      {role === 'team' ? (
        <Switch
          id="sf-upi"
          label="May edit UPI IDs"
          checked={canEditUpi}
          onChange={setCanEditUpi}
          hint="Lets them add and change the UPI IDs customers pay to. Leave off unless they handle payments."
        />
      ) : null}
    </>
  );

  /* ---------- their Contact card on their page: the details as a small form ---------- */
  if (editing) {
    return (
      <form ref={formRef} className="fp-form ic-form" onSubmit={onSubmit} noValidate aria-busy={pending || undefined} data-saved={saved || undefined}>
        <ErrorSummary ref={summaryRef} errors={errors} fields={summaryFields} />
        <div className="fp-grid">{detailFields}</div>
        <FormBar float="never" state={barState({ pending, saved, dirty })} idle="Change what you need, then save">
          <Button
            variant="ghost"
            onClick={() => {
              discard();
              card?.close();
            }}
            disabled={pending}
          >
            Cancel
          </Button>
          <Button type="submit" variant="primary" icon={CheckIcon} loading={pending} disabled={!dirty}>
            {pending ? 'Saving' : 'Save changes'}
          </Button>
        </FormBar>
      </form>
    );
  }

  /* ---------- adding someone: the journey ---------- */
  const aside = (
    <>
      <StaffCard role={role} name={name} phone={phone} email={email} busCode={busCode} canEditUpi={canEditUpi} />
      <Tips
        items={[
          'They sign in with the phone or email you give here, and the password you set.',
          'After adding, copy the sign-in details and send them. The password is shown once.',
          role === 'conductor' ? 'Their usual bus only decides who is picked first when that bus is allocated. Any conductor can work any trip.' : 'Disable an account when someone leaves, instead of sharing it.',
        ]}
      />
    </>
  );
  const stored = normalizePhone(phone);
  const phoneShown = phone.trim() ? (stored ? formatPhone(stored) : phone.trim()) : '';

  return (
    <FormLayout aside={aside}>
      <form ref={formRef} className="fp-form" onSubmit={onSubmit} noValidate aria-busy={pending || undefined}>
        <GuidedFrame g={g}>
          <Rail g={g} label="Adding a staff member" />
          <ErrorSummary ref={summaryRef} errors={errors} fields={summaryFields} />

          <Step g={g} id="role">
            <FormSection id="sf-h-role" title="What will they do?" description="Decides what they can do and which details they need.">
              <ChoiceCards
                name="sf-role"
                legend="Role"
                hideLegend
                firstId="sf-role"
                value={role}
                options={ROLES}
                onChange={(r) => {
                  setRole(r);
                  setErrors({});
                }}
              />
            </FormSection>
          </Step>

          <Step g={g} id="details">
            <FormSection id="sf-h-details" title="Who are they?" description="Their name, and the phone or email they sign in with.">
              {detailFields}
            </FormSection>
          </Step>

          <Step g={g} id="signin">
            <FormSection id="sf-h-pass" title="Their password" description="What they type with their phone or email. You can set a new one later.">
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
          </Step>

          <Step g={g} id="check">
            <Ticket kind="Staff pass" title={name.trim() || 'New staff member'} sub={`${roleTitle(role)}. They can sign in as soon as you add them.`} stamped={stamped} stamp="Added">
              <TicketPart
                g={g}
                step="role"
                title="Role"
                rows={[{ label: 'Role', value: roleTitle(role) }, ...(role === 'team' ? [{ label: 'UPI IDs', value: canEditUpi ? 'May edit' : 'Can’t edit' }] : [])]}
              />
              <TicketPart
                g={g}
                step="details"
                title="Details"
                rows={[
                  { label: 'Name', value: name.trim() || 'Not given', blank: !name.trim() },
                  { label: 'Mobile', value: phoneShown || 'Not given', blank: !phoneShown },
                  { label: 'Email', value: email.trim().toLowerCase() || 'Not given', blank: !email.trim() },
                  ...(role === 'conductor' ? [{ label: 'Usual bus', value: busCode ?? 'None', blank: !busCode }] : []),
                ]}
              />
              <TicketPart
                g={g}
                step="signin"
                title="Sign-in"
                rows={[{ label: 'Password', value: password ? `${password.length} characters, shown once after adding` : 'Not set', blank: !password }]}
              />
            </Ticket>
          </Step>

          <GuidedBar
            g={g}
            pending={pending}
            pendingLabel="Adding…"
            createLabel={SUBMIT[role]}
            createIcon={PlusIcon}
            cancelHref="/admin/staff"
            ready="Check the ticket, then add them"
          />
        </GuidedFrame>
      </form>
    </FormLayout>
  );
}

const ROLE_NOTE: Record<StaffRole, string> = {
  conductor: 'Signs in to the conductor screens for their trips.',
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
            <dt>Usual bus</dt>
            <dd className={busCode ? undefined : 'is-blank'}>{busCode ?? 'None'}</dd>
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
