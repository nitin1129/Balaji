'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertIcon, CheckIcon, CloseIcon, PlusIcon, SearchIcon } from '@/components/icons';
import { BAD_PHONE, normalizePhone } from '@/lib/domain/contact';
import { formatPhone, initials } from '@/lib/format';
import { createCrewAction } from '@/lib/server/crew-actions';
import { createStaffAction } from '@/lib/server/staff-actions';
import Button from '../Button';
import { Field } from '../Field';
import PasswordField, { CopyButton } from '../PasswordField';
import { toast } from '../Toast';

/* Pick who works a bus: a search box over the active drivers, conductors or cleaners (by name or
   mobile number), or add someone new right here without leaving the schedule. A new driver or
   cleaner is a name, a mobile and (drivers) a licence number; a new conductor is a staff account, so
   they also get a password (shown once, to copy) and a usual bus. Whoever is added is picked at once.
   The search follows the ARIA combobox pattern: arrows move, Enter picks, Escape closes. */

export type CrewRoleKey = 'driver' | 'conductor' | 'cleaner';
export type PickPerson = { id: number; name: string; phone: string | null; note?: string | null };
export type BusOption = { id: number; code: string; conductorName: string | null };

const WORD: Record<CrewRoleKey, string> = { driver: 'driver', conductor: 'conductor', cleaner: 'cleaner' };
const OFFLINE = 'Not added. Check the connection and try again.';

const digits = (s: string) => s.replace(/[\s\-().]/g, '').replace(/^\+91(?=\d)/, '').replace(/^\+/, '');

function matches(p: PickPerson, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  if (p.name.toLowerCase().includes(needle)) return true;
  const d = digits(needle);
  return /^\d{2,}$/.test(d) && (p.phone ?? '').includes(d);
}

type AddErrors = Partial<Record<'name' | 'phone' | 'licenceNo' | 'password' | 'busId' | 'form', string>>;

export default function CrewPicker({
  role,
  label,
  people,
  value,
  onChange,
  onAdded,
  error,
  optional = false,
  hint,
  buses = [],
  defaultBusId = null,
  children,
}: {
  role: CrewRoleKey;
  label: string;
  people: PickPerson[];
  value: number | null;
  onChange: (id: number | null) => void;
  /** Someone added here: the parent adds them to its list (they are picked straight after). */
  onAdded: (person: PickPerson) => void;
  error?: string;
  optional?: boolean;
  hint?: React.ReactNode;
  /** Conductors only: the buses, for their usual bus. */
  buses?: BusOption[];
  defaultBusId?: number | null;
  /** Shown under the field (the driver's papers). */
  children?: React.ReactNode;
}) {
  const uid = useId();
  const id = `cp-${role}`;
  const listId = `${uid}-list`;
  const selected = people.find((p) => p.id === value) ?? null;
  const [query, setQuery] = useState(selected?.name ?? '');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [adding, setAdding] = useState(false);
  const [shown, setShown] = useState<{ name: string; phone: string; password: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // the picked person changed from outside (the bus's usual conductor, or Discard)
  useEffect(() => {
    setQuery(selected?.name ?? '');
  }, [selected?.id, selected?.name]);

  const typed = query.trim() !== '' && query !== selected?.name;
  const list = useMemo(() => (typed ? people.filter((p) => matches(p, query)) : people), [people, query, typed]);
  const options: (PickPerson | null)[] = optional ? [null, ...list] : list;

  function pick(p: PickPerson | null) {
    onChange(p?.id ?? null);
    setQuery(p?.name ?? '');
    setOpen(false);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) setOpen(true);
      else setActive((a) => Math.min(options.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      if (!open) return;
      // picking is all Enter does here: it never sends the schedule form
      e.preventDefault();
      if (options[active] !== undefined) pick(options[active]);
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        setOpen(false);
        setQuery(selected?.name ?? '');
      }
    }
  }

  const activeId = open && options[active] !== undefined ? `${uid}-opt-${active}` : undefined;
  const noun = WORD[role];

  return (
    <div className="cp" data-open={open || undefined}>
      <Field id={id} label={label} optional={optional} error={error} hint={hint}>
        {(c) => (
          <div className="cp__box">
            <span className="cp__lead" aria-hidden="true">
              {selected && !typed ? <span className="cp__avatar">{initials(selected.name)}</span> : <SearchIcon />}
            </span>
            <input
              {...c}
              ref={inputRef}
              className="st-input cp__input"
              role="combobox"
              aria-expanded={open}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={activeId}
              value={query}
              placeholder={optional ? `No ${noun}` : `Search by name or mobile`}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => {
                setQuery(e.target.value);
                setOpen(true);
                setActive(0);
              }}
              onFocus={(e) => e.currentTarget.select()}
              onClick={() => setOpen(true)}
              onKeyDown={onKeyDown}
              onBlur={() => {
                setOpen(false);
                // a half-typed search never stands in for the person picked
                if (query !== (selected?.name ?? '')) setQuery(selected?.name ?? '');
              }}
            />
            {selected && !typed && selected.phone ? <span className="cp__phone">{formatPhone(selected.phone)}</span> : null}
            <ul className="cp__list" id={listId} role="listbox" aria-label={label} hidden={!open}>
              {options.length === 0 ? (
                <li className="cp__none" role="presentation">
                  No {noun} matches “{query.trim()}”.
                </li>
              ) : (
                options.map((p, i) => (
                  <li
                    key={p?.id ?? 'none'}
                    id={`${uid}-opt-${i}`}
                    role="option"
                    aria-selected={(p?.id ?? null) === value}
                    className="cp__opt"
                    data-active={i === active || undefined}
                    // keeps the focus in the box, so blur does not close the list before the pick
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pick(p)}
                    onMouseMove={() => setActive(i)}
                  >
                    {p ? (
                      <>
                        <span className="cp__avatar" aria-hidden="true">
                          {initials(p.name)}
                        </span>
                        <span className="cp__who">
                          <span className="cp__name">{p.name}</span>
                          <span className="cp__meta">
                            {[p.phone ? formatPhone(p.phone) : null, p.note].filter(Boolean).join(', ')}
                          </span>
                        </span>
                      </>
                    ) : (
                      <span className="cp__who">
                        <span className="cp__name">No {noun}</span>
                      </span>
                    )}
                    {(p?.id ?? null) === value ? <CheckIcon className="cp__tick" aria-hidden="true" /> : null}
                  </li>
                ))
              )}
            </ul>
          </div>
        )}
      </Field>

      {children}

      {shown ? (
        <div className="st-callout st-callout--info cp__done" role="status">
          <p>
            <strong>Copy it now.</strong> {shown.name} signs in with {shown.phone} and the password{' '}
            <code className="cp__secret">{shown.password}</code>. It is not shown again.
          </p>
          <CopyButton text={shown.password} />
          <button type="button" className="cp__close" onClick={() => setShown(null)}>
            <CloseIcon />
            <span className="sr-only">Hide the password</span>
          </button>
        </div>
      ) : null}

      {adding ? (
        <AddPerson
          role={role}
          buses={buses}
          defaultBusId={defaultBusId}
          onCancel={() => {
            setAdding(false);
            requestAnimationFrame(() => document.getElementById(`${id}-add`)?.focus());
          }}
          onAdded={(person, password) => {
            onAdded(person);
            onChange(person.id);
            setQuery(person.name);
            setAdding(false);
            if (password) setShown({ name: person.name.split(/\s+/)[0], phone: formatPhone(person.phone ?? ''), password });
            toast(`${person.name} added as a ${noun}`);
            requestAnimationFrame(() => inputRef.current?.focus());
          }}
        />
      ) : (
        <button type="button" id={`${id}-add`} className="st-link cp__add" onClick={() => setAdding(true)}>
          <PlusIcon />
          Add a new {noun}
        </button>
      )}
    </div>
  );
}

/** The few details for someone new, inline under the picker. Enter adds them (never the schedule). */
function AddPerson({
  role,
  buses,
  defaultBusId,
  onCancel,
  onAdded,
}: {
  role: CrewRoleKey;
  buses: BusOption[];
  defaultBusId: number | null;
  onCancel: () => void;
  onAdded: (person: PickPerson, password: string | null) => void;
}) {
  const base = `cp-${role}-new`;
  const free = buses.filter((b) => !b.conductorName);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [licenceNo, setLicenceNo] = useState('');
  const [password, setPassword] = useState('');
  const [busId, setBusId] = useState(() => {
    const start = free.find((b) => b.id === defaultBusId) ?? free[0];
    return start ? String(start.id) : '';
  });
  const [errors, setErrors] = useState<AddErrors>({});
  const [pending, setPending] = useState(false);
  const firstRef = useRef<HTMLDivElement>(null);
  const noun = WORD[role];

  useEffect(() => {
    firstRef.current?.querySelector('input')?.focus();
  }, []);

  const clear = (k: keyof AddErrors) => setErrors((e) => (e[k] || e.form ? { ...e, [k]: undefined, form: undefined } : e));

  async function add() {
    if (pending) return;
    if (phone.trim() && !normalizePhone(phone)) {
      setErrors({ phone: BAD_PHONE });
      return;
    }
    setPending(true);
    setErrors({});
    let result: { ok: true; id: number } | { ok: false; errors: AddErrors } | null;
    try {
      result =
        role === 'conductor'
          ? ((await createStaffAction({ role: 'conductor', name, phone, password, busId })) ?? null)
          : ((await createCrewAction({ role, name, phone, licenceNo: role === 'driver' ? licenceNo : '' })) ?? null);
    } catch {
      result = { ok: false, errors: { form: OFFLINE } };
    }
    setPending(false);
    if (!result) return;
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    const stored = normalizePhone(phone) ?? phone.trim();
    const bus = buses.find((b) => String(b.id) === busId);
    const note = role === 'driver' ? licenceNo.trim().toUpperCase() || null : role === 'conductor' && bus ? `usually ${bus.code}` : null;
    onAdded({ id: result.id, name: name.trim().replace(/\s+/g, ' '), phone: stored, note }, role === 'conductor' ? password : null);
  }

  return (
    <div
      className="cp-add"
      role="group"
      aria-labelledby={`${base}-title`}
      ref={firstRef}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
          e.preventDefault();
          void add();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          onCancel();
        }
      }}
    >
      <p className="cp-add__title" id={`${base}-title`}>
        New {noun}
      </p>
      {errors.form ? (
        <p className="st-field__error cp-add__form" role="alert">
          <AlertIcon />
          {errors.form}
        </p>
      ) : null}
      <div className="cp-add__grid">
        <Field id={`${base}-name`} label="Name" error={errors.name}>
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
        <Field id={`${base}-phone`} label="Mobile number" error={errors.phone} hint="10 digits, like 98400 12345.">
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
                if (phone.trim() && !normalizePhone(phone)) setErrors((e) => ({ ...e, phone: BAD_PHONE }));
              }}
              autoComplete="off"
              maxLength={32}
            />
          )}
        </Field>
        {role === 'driver' ? (
          <Field id={`${base}-licence`} label="Driving licence number" optional error={errors.licenceNo} hint="Add the licence copy and expiry on their page later.">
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
        {role === 'conductor' ? (
          <>
            <Field
              id={`${base}-bus`}
              label="Usual bus"
              error={errors.busId}
              hint={free.length ? 'They are picked first whenever this bus is allocated.' : 'Every bus already has a usual conductor. Add this one from Staff instead.'}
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
                  disabled={free.length === 0}
                >
                  {buses.map((b) => (
                    <option key={b.id} value={b.id} disabled={Boolean(b.conductorName)}>
                      {b.conductorName ? `${b.code} (has ${b.conductorName})` : b.code}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <div className="cp-add__wide">
              <PasswordField
                id={`${base}-password`}
                value={password}
                onChange={(v) => {
                  setPassword(v);
                  clear('password');
                }}
                error={errors.password}
                forWhom={name}
              />
            </div>
          </>
        ) : null}
      </div>
      <div className="cp-add__actions">
        <Button variant="ghost" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
        <Button icon={PlusIcon} onClick={() => void add()} loading={pending} disabled={role === 'conductor' && free.length === 0}>
          {pending ? 'Adding' : `Add ${noun}`}
        </Button>
      </div>
    </div>
  );
}
