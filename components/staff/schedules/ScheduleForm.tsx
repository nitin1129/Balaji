'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertIcon, CheckIcon, ScheduleIcon } from '@/components/icons';
import { addDays, daysBetween } from '@/lib/domain/documents';
import { formatDuration } from '@/lib/domain/routes';
import { EVERY_DAY, MAX_SCHEDULE_DAYS, MON_TO_SAT, WEEK_DAYS, describeDays, expandSchedule, formatClock } from '@/lib/domain/schedule';
import { formatIstDate, formatIstTime, istDateKey, nameList } from '@/lib/format';
import {
  checkDriverAction,
  createScheduleAction,
  planCheckAction,
  type PlanCheck,
  updateScheduleAction,
  type DriverCheck,
  type ScheduleActionResult,
} from '@/lib/server/schedule-actions';
import type { ScheduleErrors } from '@/lib/server/schedules';
import Button from '../Button';
import { ErrorSummary, Field } from '../Field';
import FormBar, { barState } from '../FormBar';
import { AsideCard, FormLayout, FormSection, Tips } from '../FormLayout';
import { toast } from '../Toast';
import { useFormGuard, useSavedFlash } from '../formGuard';
import CrewPicker, { type BusOption, type PickPerson } from './CrewPicker';

/* Allocate a bus to a route (/admin/schedules/new), or change one (/admin/schedules/[id]).
   Bus and route, then the departure time in India time, the days and the dates, then who works it:
   a driver and a conductor (picked or added here) and, if there is one, a cleaner. The bus's usual
   conductor is picked as soon as the bus is. Beside it, the schedule as it will run: the times, the
   days and how many trips it makes. Once it exists, only the time, a later last day and the crew
   change, and only on trips still to come. */

const OFFLINE = 'Not saved. Check the connection and try again.';

export type ScheduleBus = BusOption & { name: string; conductorId: number | null };
export type ScheduleRoute = { id: number; name: string; fromCity: string; toCity: string; durationMin: number };
export type ExistingSchedule = {
  id: number;
  busId: number;
  routeId: number;
  departTime: string;
  weekdays: number;
  dateFrom: string;
  dateTo: string;
  driverId: number | null;
  conductorId: number | null;
  cleanerId: number | null;
};

type Values = {
  busId: string;
  routeId: string;
  departTime: string;
  weekdays: number;
  dateFrom: string;
  dateTo: string;
  driverId: number | null;
  conductorId: number | null;
  cleanerId: number | null;
};

async function call(run: () => Promise<ScheduleActionResult>): Promise<ScheduleActionResult | null> {
  try {
    return (await run()) ?? null;
  } catch {
    return { ok: false, errors: { form: OFFLINE } };
  }
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "6:00 AM next day": when a trip leaving at `time` reaches the end of a route this long. */
function arrival(time: string, minutes: number): string | null {
  const m = /^(\d\d):(\d\d)$/.exec(time);
  if (!m || minutes <= 0) return null;
  const total = Number(m[1]) * 60 + Number(m[2]) + minutes;
  const day = Math.floor(total / 1440);
  const t = total % 1440;
  const hhmm = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  return `${formatClock(hhmm)}${day === 0 ? '' : day === 1 ? ' next day' : ` on day ${day + 1}`}`;
}

/** "1 to 30 Dec", "28 Nov to 27 Dec": a short date range. */
function shortRange(from: string, to: string): string {
  const d = (key: string) => {
    const [y, m, day] = key.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, day, 6));
  };
  if (!/^\d{4}-\d\d-\d\d$/.test(from) || !/^\d{4}-\d\d-\d\d$/.test(to)) return 'Dates not set';
  const a = formatIstDate(d(from));
  const b = formatIstDate(d(to));
  return from === to ? a : `${a} to ${b}`;
}

export default function ScheduleForm({
  buses,
  routes,
  drivers: initialDrivers,
  conductors: initialConductors,
  cleaners: initialCleaners,
  today,
  existing,
  after,
  prefill = {},
}: {
  buses: ScheduleBus[];
  routes: ScheduleRoute[];
  drivers: PickPerson[];
  conductors: PickPerson[];
  cleaners: PickPerson[];
  today: string;
  existing?: ExistingSchedule;
  after?: React.ReactNode;
  /** A new schedule opened from a bus's plan: the bus, route and time to start from. */
  prefill?: { busId?: number; routeId?: number; departTime?: string; dateFrom?: string };
}) {
  const router = useRouter();
  const editing = existing !== undefined;
  const [initial] = useState<Values>(() => {
    const bus = existing ? undefined : buses.find((b) => b.id === prefill.busId);
    const from = !existing && prefill.dateFrom && prefill.dateFrom >= today ? prefill.dateFrom : today;
    return {
      busId: existing ? String(existing.busId) : bus ? String(bus.id) : '',
      routeId: existing ? String(existing.routeId) : routes.some((r) => r.id === prefill.routeId) ? String(prefill.routeId) : '',
      departTime: existing?.departTime ?? prefill.departTime ?? '',
      weekdays: existing?.weekdays ?? EVERY_DAY,
      dateFrom: existing?.dateFrom ?? from,
      dateTo: existing?.dateTo ?? addDays(from, 29),
      driverId: existing?.driverId ?? null,
      conductorId: existing?.conductorId ?? (bus?.conductorId && initialConductors.some((c) => c.id === bus.conductorId) ? bus.conductorId : null),
      cleanerId: existing?.cleanerId ?? null,
    };
  });
  const [v, setV] = useState<Values>(initial);
  const [drivers, setDrivers] = useState(initialDrivers);
  const [conductors, setConductors] = useState(initialConductors);
  const [cleaners, setCleaners] = useState(initialCleaners);
  const [conductorChosen, setConductorChosen] = useState(editing);
  const [errors, setErrors] = useState<ScheduleErrors>({});
  const [pending, setPending] = useState(false);
  const [papers, setPapers] = useState<DriverCheck>({ ok: true, problems: [] });
  const [plan, setPlan] = useState<PlanCheck>({ problems: [], total: 0, before: null });
  const summaryRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [saved, markSaved] = useSavedFlash(`schedule-${existing?.id ?? 'new'}`);

  const dirty = JSON.stringify(v) !== JSON.stringify(initial);
  useFormGuard({ dirty, root: formRef });

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setV((s) => ({ ...s, [key]: value }));
    const field = key as keyof ScheduleErrors;
    setErrors((e) => (e[field] || e.form ? { ...e, [field]: undefined, form: undefined } : e));
  };

  const bus = buses.find((b) => String(b.id) === v.busId);
  const route = routes.find((r) => String(r.id) === v.routeId);

  function pickBus(id: string) {
    set('busId', id);
    // the first of the bus's usual conductors (by name), unless one was already chosen by hand
    const usual = buses.find((b) => String(b.id) === id)?.conductorId ?? null;
    if (!conductorChosen) set('conductorId', usual && conductors.some((c) => c.id === usual) ? usual : null);
  }

  // how the driver's papers stand for these dates: amber to note, red to refuse
  useEffect(() => {
    let live = true;
    const first = v.dateFrom > today ? v.dateFrom : today;
    if (!v.driverId) {
      setPapers({ ok: true, problems: [] });
      return;
    }
    checkDriverAction(v.driverId, first, v.dateTo)
      .then((r) => {
        if (live && r) setPapers(r);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [v.driverId, v.dateFrom, v.dateTo, today]);

  // does each trip leave from where the bus will be? (a warning, never a refusal). When changing a
  // schedule, its trips still to come are checked at the new time, its own trips left out.
  useEffect(() => {
    let live = true;
    if (!v.busId || !v.routeId || !/^\d\d:\d\d$/.test(v.departTime)) {
      setPlan({ problems: [], total: 0, before: null });
      return;
    }
    const timer = window.setTimeout(() => {
      planCheckAction(
        existing
          ? { scheduleId: existing.id, departTime: v.departTime, dateTo: v.dateTo }
          : { busId: Number(v.busId), routeId: Number(v.routeId), departTime: v.departTime, weekdays: v.weekdays, dateFrom: v.dateFrom, dateTo: v.dateTo },
      )
        .then((r) => {
          if (live && r) setPlan(r);
        })
        .catch(() => {});
    }, 300);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [existing, v.busId, v.routeId, v.departTime, v.weekdays, v.dateFrom, v.dateTo]);

  const trips = useMemo(() => {
    if (!/^\d\d:\d\d$/.test(v.departTime) || !/^\d{4}-\d\d-\d\d$/.test(v.dateFrom) || !/^\d{4}-\d\d-\d\d$/.test(v.dateTo)) return null;
    if (v.dateTo < v.dateFrom || daysBetween(v.dateFrom, v.dateTo) + 1 > MAX_SCHEDULE_DAYS) return null;
    try {
      const now = Date.now();
      return expandSchedule(v).filter((t) => t.getTime() > now);
    } catch {
      return null;
    }
  }, [v]);
  const span = /^\d{4}-\d\d-\d\d$/.test(v.dateFrom) && /^\d{4}-\d\d-\d\d$/.test(v.dateTo) && v.dateTo >= v.dateFrom ? daysBetween(v.dateFrom, v.dateTo) + 1 : null;

  function discard() {
    setV(initial);
    setErrors({});
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setErrors({});
    const payload = { ...v, busId: Number(v.busId) || 0, routeId: Number(v.routeId) || 0 };
    const result = await call(() => (existing ? updateScheduleAction(existing.id, payload) : createScheduleAction(payload)));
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
      setPending(false);
      markSaved();
      toast(result.created > 0 ? `Changes saved. ${plural(result.created, 'new trip')} made.` : 'Changes saved');
      router.refresh();
      return;
    }
    const already = result.skipped > 0 ? ` ${plural(result.skipped, 'trip')} ${result.skipped === 1 ? 'was' : 'were'} already there.` : '';
    toast(result.created > 0 ? `Schedule saved. ${plural(result.created, 'trip')} made.${already}` : `Nothing new to make.${already}`);
    router.push(`/admin/schedules/${result.scheduleId}`);
  }

  const summaryFields = [
    { key: 'busId', id: 'sc-bus', label: 'Bus' },
    { key: 'routeId', id: 'sc-route', label: 'Route' },
    { key: 'departTime', id: 'sc-time', label: 'Departs' },
    { key: 'weekdays', id: 'sc-days', label: 'Days' },
    { key: 'dateFrom', id: 'sc-from', label: 'First day' },
    { key: 'dateTo', id: 'sc-to', label: 'Last day' },
    { key: 'driverId', id: 'cp-driver', label: 'Driver' },
    { key: 'conductorId', id: 'cp-conductor', label: 'Conductor' },
    { key: 'cleanerId', id: 'cp-cleaner', label: 'Cleaner' },
  ];

  const name = (list: PickPerson[], id: number | null) => list.find((p) => p.id === id)?.name ?? null;
  const reach = route && /^\d\d:\d\d$/.test(v.departTime) ? arrival(v.departTime, route.durationMin) : null;
  const first = trips?.[0];

  const aside = (
    <>
      <AsideCard title="The schedule" meta={editing ? undefined : 'Follows what you pick'}>
        <div className="sch-card">
          <p className={`sch-card__bus${bus ? '' : ' is-blank'}`}>{bus ? `${bus.code}, ${bus.name}` : 'No bus yet'}</p>
          <p className={`sch-card__route${route ? '' : ' is-blank'}`}>{route ? `${route.fromCity} to ${route.toCity}` : 'No route yet'}</p>
          <div className="sch-card__times" aria-label="Times">
            <span>
              <span className="sch-card__clock">{/^\d\d:\d\d$/.test(v.departTime) ? formatClock(v.departTime) : '--:--'}</span>
              <span className="sch-card__where">{route?.fromCity ?? 'Leaves'}</span>
            </span>
            <span className="sch-card__line" aria-hidden="true">
              <span>{route ? formatDuration(route.durationMin) : ''}</span>
            </span>
            <span className="sch-card__end">
              <span className="sch-card__clock">{reach ?? '--:--'}</span>
              <span className="sch-card__where">{route?.toCity ?? 'Arrives'}</span>
            </span>
          </div>
        </div>
        <dl className="pv-rows">
          <div>
            <dt>Days</dt>
            <dd>{describeDays(v.weekdays)}</dd>
          </div>
          <div>
            <dt>Dates</dt>
            <dd>{shortRange(v.dateFrom, v.dateTo)}</dd>
          </div>
          <div>
            <dt>Trips</dt>
            <dd className={trips && trips.length > 0 ? undefined : 'is-blank'}>
              {trips === null ? 'Pick the time and dates' : trips.length === 0 ? 'None: no day picked falls in these dates' : editing ? `${plural(trips.length, 'trip')} still to come` : `Makes ${plural(trips.length, 'trip')}`}
              {first && !editing ? <span className="pv-id__sub">{`, first ${formatIstTime(first)} on ${formatIstDate(first)}`}</span> : null}
            </dd>
          </div>
          <div>
            <dt>Driver</dt>
            <dd className={v.driverId ? undefined : 'is-blank'}>{name(drivers, v.driverId) ?? 'Not picked'}</dd>
          </div>
          <div>
            <dt>Conductor</dt>
            <dd className={v.conductorId ? undefined : 'is-blank'}>{name(conductors, v.conductorId) ?? 'Not picked'}</dd>
          </div>
          <div>
            <dt>Cleaner</dt>
            <dd className={v.cleanerId ? undefined : 'is-blank'}>{name(cleaners, v.cleanerId) ?? 'None'}</dd>
          </div>
        </dl>
      </AsideCard>
      <Tips
        items={
          editing
            ? ['Changes reach trips still to come only. A trip whose crew was changed on its own keeps that crew.', 'Cancel one day’s trip from the Trips page.']
            : ['A bus can’t be on two trips at once: the route’s journey time is counted.', 'Trips already there are skipped, so saving twice is safe.']
        }
      />
    </>
  );

  return (
    <FormLayout aside={aside} asideLabel="The schedule">
      <form ref={formRef} className="fp-form" onSubmit={save} noValidate aria-busy={pending || undefined} data-saved={saved || undefined}>
        <ErrorSummary ref={summaryRef} errors={errors} fields={summaryFields} />

        {editing ? null : (
          <FormSection id="sc-h-bus" title="Bus and route" description="Which bus runs, and where it goes.">
            <Field
              id="sc-bus"
              label="Bus"
              span={6}
              error={errors.busId}
              hint={
                buses.length === 0 ? (
                  <>
                    No bus is in service yet.{' '}
                    <a className="st-link" href="/admin/buses">
                      Go to Buses
                    </a>
                  </>
                ) : undefined
              }
            >
              {(c) => (
                <select {...c} className="st-select" value={v.busId} onChange={(e) => pickBus(e.target.value)}>
                  <option value="">Choose a bus</option>
                  {buses.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code}, {b.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field
              id="sc-route"
              label="Route"
              span={6}
              error={errors.routeId}
              hint={routes.length === 0 ? 'No route is ready yet. Add one with at least two stops first.' : route ? `${formatDuration(route.durationMin)} from start to end` : undefined}
            >
              {(c) => (
                <select {...c} className="st-select" value={v.routeId} onChange={(e) => set('routeId', e.target.value)}>
                  <option value="">Choose a route</option>
                  {routes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </FormSection>
        )}

        <FormSection
          id="sc-h-when"
          title="When it runs"
          description={editing ? 'Moving the time moves every trip still to come. The last day can only move later.' : 'The time it leaves the first stop, in India time, and the days it runs.'}
        >
          <Field id="sc-time" label="Departs" span={4} error={errors.departTime} hint={reach ? `Arrives ${reach}` : 'India time'}>
            {(c) => <input {...c} type="time" className="st-input sch-time" value={v.departTime} onChange={(e) => set('departTime', e.target.value)} required />}
          </Field>

          {editing ? (
            <div className="st-field sch-fixed" data-span="8">
              <span className="st-field__label">Days</span>
              <p className="sch-fixed__value">{describeDays(v.weekdays)}</p>
            </div>
          ) : (
            <fieldset className="st-field sch-days" data-span="12" aria-describedby="sc-days-hint" data-invalid={errors.weekdays ? true : undefined}>
              <legend className="st-field__label">Days</legend>
              <div className="sch-days__row" id="sc-days" tabIndex={-1}>
                {WEEK_DAYS.map((day) => (
                  <button
                    key={day.bit}
                    type="button"
                    className="sc-day"
                    aria-pressed={(v.weekdays & day.bit) !== 0}
                    onClick={() => set('weekdays', v.weekdays & day.bit ? v.weekdays & ~day.bit : v.weekdays | day.bit)}
                  >
                    <span aria-hidden="true">{day.short}</span>
                    <span className="sr-only">{day.name}</span>
                  </button>
                ))}
                <span className="sc-days__quick">
                  <button type="button" className="st-link sc-quick" aria-pressed={v.weekdays === EVERY_DAY} onClick={() => set('weekdays', EVERY_DAY)}>
                    Every day
                  </button>
                  <button type="button" className="st-link sc-quick" aria-pressed={v.weekdays === MON_TO_SAT} onClick={() => set('weekdays', MON_TO_SAT)}>
                    Mon to Sat
                  </button>
                </span>
              </div>
              {errors.weekdays ? (
                <p className="st-field__error">
                  <AlertIcon />
                  {errors.weekdays}
                </p>
              ) : null}
              <p className="st-field__hint" id="sc-days-hint">
                {v.weekdays === 0 ? 'Pick at least one day.' : `Runs ${describeDays(v.weekdays).replace(/^Every day$/, 'every day')}.`}
              </p>
            </fieldset>
          )}

          {editing ? (
            <div className="st-field sch-fixed" data-span="6">
              <span className="st-field__label">First day</span>
              <p className="sch-fixed__value">{shortRange(v.dateFrom, v.dateFrom)}</p>
            </div>
          ) : (
            <Field id="sc-from" label="First day" span={6} error={errors.dateFrom}>
              {(c) => (
                <input
                  {...c}
                  type="date"
                  className="st-input"
                  value={v.dateFrom}
                  min={today}
                  onChange={(e) => set('dateFrom', e.target.value)}
                />
              )}
            </Field>
          )}
          <Field
            id="sc-to"
            label="Last day"
            span={6}
            error={errors.dateTo}
            hint={span !== null ? `${plural(span, 'day')}, both included. Up to ${MAX_SCHEDULE_DAYS} at a time.` : `Up to ${MAX_SCHEDULE_DAYS} days at a time.`}
          >
            {(c) => (
              <input
                {...c}
                type="date"
                className="st-input"
                value={v.dateTo}
                min={editing ? initial.dateTo : v.dateFrom || today}
                max={addDays((v.dateFrom > today ? v.dateFrom : today) || today, MAX_SCHEDULE_DAYS - 1)}
                onChange={(e) => set('dateTo', e.target.value)}
              />
            )}
          </Field>
        </FormSection>

        {plan.problems.length > 0 ? (
          <div className="st-callout st-callout--warning sch-papers tf-warn" role="status">
            <AlertIcon />
            <div>
              <p>
                <strong>Check the plan. </strong>
                {plan.total === 1 ? 'One trip doesn’t follow on from the bus’s other trips.' : `${plan.total} trips don’t follow on from the bus’s other trips.`} You can still save.
              </p>
              <ul className="tf-warn__list">
                {plan.problems.map((p) => (
                  <li key={p}>{p}.</li>
                ))}
                {plan.total > plan.problems.length ? <li>And {plan.total - plan.problems.length} more.</li> : null}
              </ul>
            </div>
          </div>
        ) : null}

        <FormSection
          id="sc-h-crew"
          title="Crew"
          description={editing ? 'Who works the trips still to come. One day’s crew can also be changed on the Trips page.' : 'Who works every trip of this schedule. One day’s crew can be changed later on the Trips page.'}
        >
          <div className="sch-crew" data-span="12">
            <CrewPicker
              role="driver"
              label="Driver"
              people={drivers}
              value={v.driverId}
              onChange={(id) => set('driverId', id)}
              onAdded={(p) => setDrivers((list) => [...list, p].sort((a, b) => a.name.localeCompare(b.name)))}
              error={errors.driverId}
            >
              {v.driverId && papers.problems.length > 0 ? (
                <div className={`st-callout ${papers.ok ? 'st-callout--warning' : 'st-callout--danger'} sch-papers`} role="status">
                  <AlertIcon />
                  <p>
                    <strong>{papers.ok ? 'Check their papers. ' : 'Can’t drive these trips. '}</strong>
                    {papers.problems.join('. ')}.
                    {v.driverId ? (
                      <>
                        {' '}
                        <a className="st-link" href={`/admin/crew/${v.driverId}#documents`} target="_blank" rel="noopener">
                          Open their file
                        </a>
                      </>
                    ) : null}
                  </p>
                </div>
              ) : null}
            </CrewPicker>
            <CrewPicker
              role="conductor"
              label="Conductor"
              people={conductors}
              value={v.conductorId}
              onChange={(id) => {
                set('conductorId', id);
                setConductorChosen(true);
              }}
              onAdded={(p) => setConductors((list) => [...list, p].sort((a, b) => a.name.localeCompare(b.name)))}
              error={errors.conductorId}
              hint={bus && !editing ? (bus.conductorNames.length > 0 ? `${nameList(bus.conductorNames)} usually ${bus.conductorNames.length > 1 ? 'work' : 'works'} ${bus.code}.` : `${bus.code} has no usual conductor yet.`) : undefined}
              buses={buses}
            />
            <CrewPicker
              role="cleaner"
              label="Cleaner"
              optional
              people={cleaners}
              value={v.cleanerId}
              onChange={(id) => set('cleanerId', id)}
              onAdded={(p) => setCleaners((list) => [...list, p].sort((a, b) => a.name.localeCompare(b.name)))}
              error={errors.cleanerId}
            />
          </div>
        </FormSection>

        <FormBar
          float={editing ? 'dirty' : 'always'}
          state={barState({ pending, saved, dirty })}
          idle={editing ? 'All changes saved' : trips && trips.length > 0 ? `Saving makes ${plural(trips.length, 'trip')}` : 'Pick the bus, route, time and crew'}
        >
          {editing ? (
            dirty && !pending ? (
              <Button variant="ghost" onClick={discard}>
                Discard
              </Button>
            ) : null
          ) : (
            <Button href="/admin/schedules" variant="ghost">
              Cancel
            </Button>
          )}
          <Button type="submit" variant="primary" icon={editing ? CheckIcon : ScheduleIcon} loading={pending} disabled={editing && !dirty}>
            {pending ? 'Saving' : editing ? 'Save changes' : 'Save and make trips'}
          </Button>
        </FormBar>
      </form>
      {after}
    </FormLayout>
  );
}
