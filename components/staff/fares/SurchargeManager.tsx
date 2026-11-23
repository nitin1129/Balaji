'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { AlertIcon, CheckIcon, FareIcon, PlusIcon, TrashIcon } from '@/components/icons';
import { EVERY_DAY, describeSurcharge } from '@/lib/domain/fares';
import { deleteSurchargeAction, saveSurchargeAction, type SurchargeActionResult } from '@/lib/server/fare-actions';
import type { SurchargeErrors, SurchargeRow } from '@/lib/server/fares';
import Badge from '../Badge';
import Button from '../Button';
import EmptyState from '../EmptyState';
import { ErrorSummary, Field, Switch } from '../Field';
import { toast } from '../Toast';
import { useFormGuard } from '../formGuard';

/* Surcharges (/admin/surcharges): the list, each rule said as one sentence, and an inline form to
   add one or change one in place (name, percent, dates, weekdays, route and bus, in use). The
   sentence under the form follows what is typed. Deleting asks in place first. A failed save keeps
   the form as typed. */

const OFFLINE = 'Not saved. Check the connection and try again.';

/** Monday first, as people read a week; bits are Sun=1 ... Sat=64. */
const DAYS = [
  { bit: 2, short: 'Mon', name: 'Monday' },
  { bit: 4, short: 'Tue', name: 'Tuesday' },
  { bit: 8, short: 'Wed', name: 'Wednesday' },
  { bit: 16, short: 'Thu', name: 'Thursday' },
  { bit: 32, short: 'Fri', name: 'Friday' },
  { bit: 64, short: 'Sat', name: 'Saturday' },
  { bit: 1, short: 'Sun', name: 'Sunday' },
];
const WEEKEND = 1 | 64;

type Draft = {
  name: string;
  percent: string;
  dateFrom: string;
  dateTo: string;
  weekdays: number;
  routeId: string;
  busId: string;
  isActive: boolean;
};

const blank: Draft = { name: '', percent: '', dateFrom: '', dateTo: '', weekdays: 0, routeId: '', busId: '', isActive: true };

const draftOf = (s: SurchargeRow): Draft => ({
  name: s.name,
  percent: String(s.percent),
  dateFrom: s.dateFrom ?? '',
  dateTo: s.dateTo ?? '',
  weekdays: s.weekdays ?? 0,
  routeId: s.routeId ? String(s.routeId) : '',
  busId: s.busId ? String(s.busId) : '',
  isActive: s.isActive,
});

async function call(run: () => Promise<SurchargeActionResult>): Promise<SurchargeActionResult | null> {
  try {
    return (await run()) ?? null;
  } catch {
    return { ok: false, errors: { form: OFFLINE } };
  }
}

type Choices = { routes: { id: number; name: string }[]; buses: { id: number; code: string }[] };

export default function SurchargeManager({ initial, routes, buses }: { initial: SurchargeRow[] } & Choices) {
  const router = useRouter();
  const [list, setList] = useState(initial);
  const [open, setOpen] = useState<number | 'new' | null>(null);
  const [said, setSaid] = useState('');
  const focusAfter = useRef<string | null>(null);

  useEffect(() => {
    const id = focusAfter.current;
    if (!id) return;
    focusAfter.current = null;
    document.getElementById(id)?.focus();
  });

  function close(focusId: string) {
    setOpen(null);
    focusAfter.current = focusId;
  }

  function done(result: Extract<SurchargeActionResult, { ok: true }>, message: string, focusId: string) {
    setList(result.list);
    toast(message);
    setSaid(message);
    close(focusId);
    // the tab's count and the overview's activity
    router.refresh();
  }

  const form = (existing?: SurchargeRow) => (
    <SurchargeForm
      key={existing?.id ?? 'new'}
      existing={existing}
      routes={routes}
      buses={buses}
      onCancel={() => close(existing ? `sc-edit-${existing.id}` : 'sc-add')}
      onSaved={(result) =>
        done(result, existing ? 'Changes saved' : 'Surcharge added', existing ? `sc-edit-${existing.id}` : `sc-edit-${result.id}`)
      }
      onDeleted={(result) => done(result, 'Surcharge deleted', 'sc-add')}
    />
  );

  return (
    <section className="st-panel sc-panel" aria-labelledby="sc-h">
      <div className="st-panel__head">
        <h2 className="st-panel__title" id="sc-h">
          Surcharges
        </h2>
        <Button
          id="sc-add"
          variant="primary"
          icon={PlusIcon}
          onClick={() => setOpen('new')}
          disabled={open === 'new'}
        >
          Add a surcharge
        </Button>
      </div>
      <p className="sc-rule">When more than one applies to a trip, only the highest is added. Past bookings keep the price they were sold at.</p>

      {open === 'new' ? <div className="sc-new">{form()}</div> : null}

      {list.length === 0 && open !== 'new' ? (
        <EmptyState icon={FareIcon} title="No surcharges yet" compact>
          Add one for festival dates like Pongal, or for weekends. It adds a percent on top of the route’s fares.
        </EmptyState>
      ) : (
        <ul className="sc-list">
          {list.map((s) =>
            open === s.id ? (
              <li key={s.id} className="sc-item is-open">
                {form(s)}
              </li>
            ) : (
              <li key={s.id} className={`sc-item${s.isActive ? '' : ' is-off'}`}>
                <div className="sc-item__text">
                  <p className="sc-item__name">{s.name}</p>
                  <p className="sc-item__rule">{describeSurcharge(s)}</p>
                </div>
                <span className="sc-item__status">{s.isActive ? <Badge tone="success">On</Badge> : <Badge tone="neutral">Off</Badge>}</span>
                <Button id={`sc-edit-${s.id}`} size="sm" variant="ghost" className="sc-item__edit" onClick={() => setOpen(s.id)}>
                  Edit<span className="sr-only"> {s.name}</span>
                </Button>
              </li>
            ),
          )}
        </ul>
      )}
      <p className="sr-only" role="status">
        {said}
      </p>
    </section>
  );
}

function SurchargeForm({
  existing,
  routes,
  buses,
  onCancel,
  onSaved,
  onDeleted,
}: {
  existing?: SurchargeRow;
  onCancel: () => void;
  onSaved: (result: Extract<SurchargeActionResult, { ok: true }>) => void;
  onDeleted: (result: Extract<SurchargeActionResult, { ok: true }>) => void;
} & Choices) {
  const [d, setD] = useState<Draft>(existing ? draftOf(existing) : blank);
  const [errors, setErrors] = useState<SurchargeErrors>({});
  const [pending, setPending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const ids = existing ? `sc${existing.id}` : 'scn';
  // an open form with changes asks before the page is left; Ctrl+S saves it
  useFormGuard({ dirty: JSON.stringify(d) !== JSON.stringify(existing ? draftOf(existing) : blank), root: formRef });

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  const set = <K extends keyof Draft>(key: K, value: Draft[K], field?: keyof SurchargeErrors) => {
    setD((x) => ({ ...x, [key]: value }));
    const f = field ?? (key as keyof SurchargeErrors);
    if (errors[f] || errors.form) setErrors((e) => ({ ...e, [f]: undefined, form: undefined }));
  };

  const percent = /^\d{1,3}$/.test(d.percent.trim()) ? Number(d.percent) : null;
  const routeName = routes.find((r) => String(r.id) === d.routeId)?.name ?? null;
  const busCode = buses.find((b) => String(b.id) === d.busId)?.code ?? null;
  const sentence =
    percent !== null && percent >= 1 && percent <= 100
      ? describeSurcharge({
          percent,
          dateFrom: d.dateFrom || null,
          dateTo: d.dateTo || null,
          weekdays: d.weekdays || null,
          routeName,
          busCode,
        })
      : null;

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setErrors({});
    const result = await call(() =>
      saveSurchargeAction({
        id: existing?.id,
        name: d.name,
        percent: d.percent.trim() ? Number(d.percent) : Number.NaN,
        dateFrom: d.dateFrom || null,
        dateTo: d.dateTo || null,
        weekdays: d.weekdays || null,
        routeId: d.routeId ? Number(d.routeId) : null,
        busId: d.busId ? Number(d.busId) : null,
        isActive: d.isActive,
      }),
    );
    setPending(false);
    if (!result) return;
    if (!result.ok) {
      setErrors(result.errors);
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    onSaved(result);
  }

  async function remove() {
    if (!existing || pending) return;
    setPending(true);
    const result = await call(() => deleteSurchargeAction(existing.id));
    setPending(false);
    if (!result) return;
    if (!result.ok) {
      setConfirming(false);
      setErrors(result.errors);
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    onDeleted(result);
  }

  const toggleDay = (bit: number) => set('weekdays', d.weekdays & bit ? d.weekdays & ~bit : d.weekdays | bit);
  const allDays = d.weekdays === 0 || d.weekdays === EVERY_DAY;

  return (
    <form ref={formRef} className="sc-form" onSubmit={save} noValidate aria-busy={pending || undefined} aria-label={existing ? `Change ${existing.name}` : 'Add a surcharge'}>
      <ErrorSummary
        ref={summaryRef}
        errors={errors}
        fields={[
          { key: 'name', id: `${ids}-name`, label: 'Name' },
          { key: 'percent', id: `${ids}-percent`, label: 'Extra' },
          { key: 'dateFrom', id: `${ids}-from`, label: 'From' },
          { key: 'dateTo', id: `${ids}-to`, label: 'To' },
          { key: 'weekdays', id: `${ids}-days`, label: 'Days' },
          { key: 'routeId', id: `${ids}-route`, label: 'Route' },
          { key: 'busId', id: `${ids}-bus`, label: 'Bus' },
        ]}
      />

      <div className="sc-form__grid">
        <Field id={`${ids}-name`} label="Name" error={errors.name}>
          {(c) => (
            <input
              {...c}
              ref={nameRef}
              className="st-input"
              value={d.name}
              placeholder="Pongal"
              onChange={(e) => set('name', e.target.value)}
              autoComplete="off"
              maxLength={100}
            />
          )}
        </Field>
        <Field id={`${ids}-percent`} label="Extra" error={errors.percent} hint="Added to the fare, 1 to 100%.">
          {(c) => (
            <span className="sc-affix">
              <span className="sc-affix__sign" aria-hidden="true">
                +
              </span>
              <input
                {...c}
                className="st-input sc-affix__input"
                inputMode="numeric"
                value={d.percent}
                placeholder="20"
                onChange={(e) => set('percent', e.target.value.replace(/\D/g, '').slice(0, 3))}
                autoComplete="off"
              />
              <span className="sc-affix__unit" aria-hidden="true">
                %
              </span>
            </span>
          )}
        </Field>

        <Field id={`${ids}-from`} label="From" optional error={errors.dateFrom}>
          {(c) => <input {...c} type="date" className="st-input" value={d.dateFrom} onChange={(e) => set('dateFrom', e.target.value)} />}
        </Field>
        <Field id={`${ids}-to`} label="To" optional error={errors.dateTo} hint="Both days count. Leave the dates blank for any date.">
          {(c) => (
            <input {...c} type="date" className="st-input" value={d.dateTo} min={d.dateFrom || undefined} onChange={(e) => set('dateTo', e.target.value)} />
          )}
        </Field>

        <fieldset className="st-field sc-days" aria-describedby={`${ids}-days-hint`} data-invalid={errors.weekdays ? true : undefined}>
          <legend className="st-field__label">
            Days
            <span className="st-field__opt">Optional</span>
          </legend>
          <div className="sc-days__row" id={`${ids}-days`} tabIndex={-1}>
            {DAYS.map((day) => (
              <button
                key={day.bit}
                type="button"
                className="sc-day"
                aria-pressed={(d.weekdays & day.bit) !== 0}
                onClick={() => toggleDay(day.bit)}
              >
                <span aria-hidden="true">{day.short}</span>
                <span className="sr-only">{day.name}</span>
              </button>
            ))}
            <span className="sc-days__quick">
              <button type="button" className="st-link sc-quick" onClick={() => set('weekdays', WEEKEND)}>
                Weekend
              </button>
              {d.weekdays !== 0 ? (
                <button type="button" className="st-link sc-quick" onClick={() => set('weekdays', 0)}>
                  Clear
                </button>
              ) : null}
            </span>
          </div>
          {errors.weekdays ? (
            <p className="st-field__error">
              <AlertIcon />
              {errors.weekdays}
            </p>
          ) : null}
          <p className="st-field__hint" id={`${ids}-days-hint`}>
            {allDays ? 'None picked: every day of the week.' : 'Only on the days picked.'}
          </p>
        </fieldset>

        <Field id={`${ids}-route`} label="Route" error={errors.routeId}>
          {(c) => (
            <select {...c} className="st-select" value={d.routeId} onChange={(e) => set('routeId', e.target.value)}>
              <option value="">Every route</option>
              {routes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field id={`${ids}-bus`} label="Bus" error={errors.busId}>
          {(c) => (
            <select {...c} className="st-select" value={d.busId} onChange={(e) => set('busId', e.target.value)}>
              <option value="">Every bus</option>
              {buses.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code}
                </option>
              ))}
            </select>
          )}
        </Field>

        <div className="sc-form__wide">
          <Switch
            id={`${ids}-active`}
            label="In use"
            checked={d.isActive}
            onChange={(on) => set('isActive', on, 'form')}
            hint={d.isActive ? 'Added to fares on the days it covers.' : 'Kept for later, never added.'}
          />
        </div>
      </div>

      <p className="sc-sentence" aria-live="polite">
        {sentence ? (
          <>
            <span className="sc-sentence__label">Adds</span> {sentence}
            {d.isActive ? '' : ' (off)'}
          </>
        ) : (
          <span className="sc-sentence__label">
            {d.percent.trim() ? 'Enter a percent from 1 to 100 to see when it applies.' : 'Type the extra percent to see when it applies.'}
          </span>
        )}
      </p>

      {confirming ? (
        <div className="sc-confirm" role="group" aria-labelledby={`${ids}-confirm`}>
          <p id={`${ids}-confirm`}>
            <strong>{`Delete ${existing?.name}?`}</strong> Bookings already made keep their price.
          </p>
          <div className="sc-form__actions">
            <Button variant="ghost" onClick={() => setConfirming(false)} disabled={pending}>
              Keep it
            </Button>
            <Button variant="danger" icon={TrashIcon} onClick={remove} loading={pending}>
              {pending ? 'Deleting' : 'Delete'}
            </Button>
          </div>
        </div>
      ) : (
        <div className="sc-form__actions">
          {existing ? (
            <Button variant="ghost" icon={TrashIcon} className="sc-delete" onClick={() => setConfirming(true)} disabled={pending}>
              Delete
            </Button>
          ) : null}
          <Button variant="ghost" onClick={onCancel} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" icon={existing ? CheckIcon : PlusIcon} loading={pending}>
            {pending ? 'Saving' : existing ? 'Save changes' : 'Add surcharge'}
          </Button>
        </div>
      )}
    </form>
  );
}
