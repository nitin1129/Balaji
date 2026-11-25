'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { AlertIcon, BusIcon, PlusIcon } from '@/components/icons';
import { formatDuration } from '@/lib/domain/routes';
import { expandSchedule, formatClock } from '@/lib/domain/schedule';
import { formatIstDate, formatIstTime, nameList } from '@/lib/format';
import {
  checkDriverAction,
  createSingleTripAction,
  planCheckAction,
  type DriverCheck,
  type PlanCheck,
  type SingleTripResult,
} from '@/lib/server/schedule-actions';
import type { ScheduleErrors } from '@/lib/server/schedules';
import Button from '../Button';
import { ErrorSummary, Field } from '../Field';
import FormBar, { barState } from '../FormBar';
import { AsideCard, FormLayout, FormSection, Tips } from '../FormLayout';
import { toast } from '../Toast';
import { useFormGuard } from '../formGuard';
import CrewPicker, { type PickPerson } from './CrewPicker';
import RoutePicker, { type PickRoute } from './RoutePicker';
import type { ScheduleBus } from './ScheduleForm';

/* One trip on its own (/admin/trips/new): a bus that goes Chennai to Vellore, then Vellore to
   Trichy. The bus and when it leaves come first, so the form can say where the bus will be by then
   and put the routes from that city at the top of the route list. A trip from another city, or too
   soon after the last one, is a warning (the bus may be driven there empty); a bus or a person
   already busy then is refused when saving. Saving opens the Trips page on that day. */

const OFFLINE = 'Not saved. Check the connection and try again.';

export type TripPrefill = {
  busId?: number;
  routeId?: number;
  istDate?: string;
  departTime?: string;
  driverId?: number;
  conductorId?: number;
  cleanerId?: number;
};

type Values = {
  busId: string;
  routeId: number | null;
  istDate: string;
  departTime: string;
  driverId: number | null;
  conductorId: number | null;
  cleanerId: number | null;
};

const NO_PLAN: PlanCheck = { problems: [], total: 0, before: null };

/** "Calls at Chennai, Vellore and Trichy, 6 h 30 min": a route's stops under the picker. */
function callsAt(r: PickRoute): string {
  const c = r.cities?.length ? r.cities : [r.fromCity, r.toCity];
  const list = c.length > 1 ? `${c.slice(0, -1).join(', ')} and ${c[c.length - 1]}` : c[0];
  return `Calls at ${list}, ${formatDuration(r.durationMin)}`;
}

export default function TripForm({
  buses,
  routes,
  drivers: initialDrivers,
  conductors: initialConductors,
  cleaners: initialCleaners,
  today,
  prefill = {},
}: {
  buses: ScheduleBus[];
  routes: PickRoute[];
  drivers: PickPerson[];
  conductors: PickPerson[];
  cleaners: PickPerson[];
  today: string;
  prefill?: TripPrefill;
}) {
  const router = useRouter();
  const [initial] = useState<Values>(() => {
    const bus = buses.find((b) => b.id === prefill.busId);
    return {
      busId: bus ? String(bus.id) : '',
      routeId: routes.some((r) => r.id === prefill.routeId) ? prefill.routeId! : null,
      istDate: prefill.istDate && prefill.istDate >= today ? prefill.istDate : today,
      departTime: prefill.departTime ?? '',
      driverId: initialDrivers.some((d) => d.id === prefill.driverId) ? prefill.driverId! : null,
      conductorId: initialConductors.some((c) => c.id === prefill.conductorId)
        ? prefill.conductorId!
        : bus?.conductorId && initialConductors.some((c) => c.id === bus.conductorId)
          ? bus.conductorId
          : null,
      cleanerId: initialCleaners.some((c) => c.id === prefill.cleanerId) ? prefill.cleanerId! : null,
    };
  });
  const [v, setV] = useState<Values>(initial);
  const [drivers, setDrivers] = useState(initialDrivers);
  const [conductors, setConductors] = useState(initialConductors);
  const [cleaners, setCleaners] = useState(initialCleaners);
  const [conductorChosen, setConductorChosen] = useState(Boolean(prefill.conductorId));
  const [errors, setErrors] = useState<ScheduleErrors>({});
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [papers, setPapers] = useState<DriverCheck>({ ok: true, problems: [] });
  const [plan, setPlan] = useState<PlanCheck>(NO_PLAN);
  const summaryRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // a pre-filled form (from the bus's plan) is not "changed" until someone changes it
  const dirty = !done && JSON.stringify(v) !== JSON.stringify(initial);
  useFormGuard({ dirty, root: formRef });

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setV((s) => ({ ...s, [key]: value }));
    const field = key as keyof ScheduleErrors;
    setErrors((e) => (e[field] || e.form ? { ...e, [field]: undefined, form: undefined } : e));
  };

  const bus = buses.find((b) => String(b.id) === v.busId);
  const route = routes.find((r) => r.id === v.routeId) ?? null;
  const timeOk = /^\d\d:\d\d$/.test(v.departTime);
  const dateOk = /^\d{4}-\d\d-\d\d$/.test(v.istDate);
  const departAt = timeOk && dateOk ? expandSchedule({ departTime: v.departTime, weekdays: 127, dateFrom: v.istDate, dateTo: v.istDate })[0] : null;
  const arriveAt = departAt && route ? new Date(departAt.getTime() + route.durationMin * 60_000) : null;

  function pickBus(id: string) {
    set('busId', id);
    const usual = buses.find((b) => String(b.id) === id)?.conductorId ?? null;
    if (!conductorChosen) set('conductorId', usual && conductors.some((c) => c.id === usual) ? usual : null);
  }

  // where the bus will be, and what doesn't follow on: asked a moment after the last change
  useEffect(() => {
    let live = true;
    if (!v.busId || !timeOk || !dateOk) {
      setPlan(NO_PLAN);
      return;
    }
    const timer = window.setTimeout(() => {
      planCheckAction({ busId: Number(v.busId), routeId: v.routeId ?? 0, istDate: v.istDate, departTime: v.departTime })
        .then((r) => {
          if (live && r) setPlan(r);
        })
        .catch(() => {});
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [v.busId, v.routeId, v.istDate, v.departTime, timeOk, dateOk]);

  useEffect(() => {
    let live = true;
    if (!v.driverId || !dateOk) {
      setPapers({ ok: true, problems: [] });
      return;
    }
    checkDriverAction(v.driverId, v.istDate)
      .then((r) => {
        if (live && r) setPapers(r);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [v.driverId, v.istDate, dateOk]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setErrors({});
    let result: SingleTripResult | null;
    try {
      result = (await createSingleTripAction({ ...v, busId: Number(v.busId) || 0, routeId: v.routeId ?? 0 })) ?? null;
    } catch {
      result = { ok: false, errors: { form: OFFLINE } };
    }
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
    setDone(true);
    toast(plan.problems.length > 0 ? 'Trip added. Check where the bus starts from.' : 'Trip added');
    router.push(`/admin/trips?date=${result.istDate}&new=${result.tripId}`);
  }

  const summaryFields = [
    { key: 'busId', id: 'tf-bus', label: 'Bus' },
    { key: 'istDate', id: 'tf-date', label: 'Day' },
    { key: 'departTime', id: 'tf-time', label: 'Leaves' },
    { key: 'routeId', id: 'tf-route', label: 'Route' },
    { key: 'driverId', id: 'cp-driver', label: 'Driver' },
    { key: 'conductorId', id: 'cp-conductor', label: 'Conductor' },
    { key: 'cleanerId', id: 'cp-cleaner', label: 'Cleaner' },
  ];

  const name = (list: PickPerson[], id: number | null) => list.find((p) => p.id === id)?.name ?? null;
  const where = plan.before ? { city: plan.before.city, at: new Date(plan.before.at) } : null;
  const whereLine = bus && departAt ? (
    where ? (
      <>
        <strong>{bus.code}</strong> is in <strong>{where.city}</strong> from {formatIstTime(where.at)}
        {formatIstDate(where.at) !== formatIstDate(departAt) ? `, ${formatIstDate(where.at)}` : ''}.
      </>
    ) : (
      <>
        <strong>{bus.code}</strong> has no trips before this one, so it can start anywhere.
      </>
    )
  ) : null;

  const aside = (
    <>
      <AsideCard title="The trip" meta="Follows what you pick">
        <div className="sch-card">
          <p className={`sch-card__bus${bus ? '' : ' is-blank'}`}>{bus ? `${bus.code}, ${bus.name}` : 'No bus yet'}</p>
          <p className={`sch-card__route${route ? '' : ' is-blank'}`}>{route ? route.name : 'No route yet'}</p>
          <div className="sch-card__times" aria-label="Times">
            <span>
              <span className="sch-card__clock">{timeOk ? formatClock(v.departTime) : '--:--'}</span>
              <span className="sch-card__where">{route?.fromCity ?? 'Leaves'}</span>
            </span>
            <span className="sch-card__line" aria-hidden="true">
              <span>{route ? formatDuration(route.durationMin) : ''}</span>
            </span>
            <span className="sch-card__end">
              <span className="sch-card__clock">{arriveAt ? formatIstTime(arriveAt) : '--:--'}</span>
              <span className="sch-card__where">{route?.toCity ?? 'Arrives'}</span>
            </span>
          </div>
        </div>
        <dl className="pv-rows">
          <div>
            <dt>Day</dt>
            <dd className={departAt ? undefined : 'is-blank'}>{departAt ? formatIstDate(departAt) : 'Not picked'}</dd>
          </div>
          <div>
            <dt>Starts from</dt>
            <dd className={where ? undefined : 'is-blank'}>{where ? `${where.city}, from ${formatIstTime(where.at)}` : bus ? 'Anywhere' : 'Pick the bus'}</dd>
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
        items={[
          'Routes that start where the bus will be are listed first.',
          'A trip from another city is allowed, with a warning: the bus may go there empty.',
          'A bus or a person already on another trip then is refused.',
        ]}
      />
    </>
  );

  return (
    <FormLayout aside={aside} asideLabel="The trip">
      <form ref={formRef} className="fp-form" onSubmit={save} noValidate aria-busy={pending || undefined}>
        <ErrorSummary ref={summaryRef} errors={errors} fields={summaryFields} />

        <FormSection id="tf-h-when" title="Bus and time" description="Which bus, and when it leaves the first stop, in India time.">
          <Field
            id="tf-bus"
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
          <Field id="tf-date" label="Day" span={3} error={errors.istDate}>
            {(c) => <input {...c} type="date" className="st-input" value={v.istDate} min={today} onChange={(e) => set('istDate', e.target.value)} />}
          </Field>
          <Field id="tf-time" label="Leaves" span={3} error={errors.departTime} hint={arriveAt ? `Arrives ${formatIstTime(arriveAt)}${departAt && formatIstDate(arriveAt) !== formatIstDate(departAt) ? ' next day' : ''}` : 'India time'}>
            {(c) => <input {...c} type="time" className="st-input sch-time" value={v.departTime} onChange={(e) => set('departTime', e.target.value)} />}
          </Field>
          {whereLine ? (
            <p className="tf-where" data-span="12" role="status">
              <BusIcon />
              <span>{whereLine}</span>
            </p>
          ) : null}
        </FormSection>

        <FormSection id="tf-h-route" title="Route" description="Where it goes. Change the stops of a route on its page, or duplicate one to make another.">
          <div className="tf-route" data-span="12">
            <RoutePicker
              id="tf-route"
              routes={routes}
              value={v.routeId}
              onChange={(id) => set('routeId', id)}
              error={errors.routeId}
              startCity={where?.city ?? null}
              startLabel={where && bus ? `From ${where.city}, where ${bus.code} will be` : undefined}
              hint={routes.length === 0 ? 'No route is ready yet. Add one with at least two stops first.' : route ? callsAt(route) : undefined}
            />
            {plan.problems.length > 0 ? (
              <div className="st-callout st-callout--warning sch-papers tf-warn" role="status">
                <AlertIcon />
                <div>
                  <p>
                    <strong>Check the plan. </strong>You can still save this trip.
                  </p>
                  <ul className="tf-warn__list">
                    {plan.problems.map((p) => (
                      <li key={p}>{p}.</li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : null}
            {bus && route && timeOk ? (
              <p className="tf-schedule">
                Runs on more days?{' '}
                <a className="st-link" href={`/admin/schedules/new?bus=${bus.id}&route=${route.id}&time=${v.departTime}&date=${v.istDate}`}>
                  Allocate it as a schedule instead
                </a>
              </p>
            ) : null}
          </div>
        </FormSection>

        <FormSection id="tf-h-crew" title="Crew" description="Who works this trip. Nobody can be on two buses at once.">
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
                    <strong>{papers.ok ? 'Check their papers. ' : 'Can’t drive this trip. '}</strong>
                    {papers.problems.join('. ')}.{' '}
                    <a className="st-link" href={`/admin/crew/${v.driverId}#documents`} target="_blank" rel="noopener">
                      Open their file
                    </a>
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
              hint={bus ? (bus.conductorNames.length > 0 ? `${nameList(bus.conductorNames)} usually ${bus.conductorNames.length > 1 ? 'work' : 'works'} ${bus.code}.` : `${bus.code} has no usual conductor yet.`) : undefined}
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

        <FormBar state={barState({ pending, saved: false, dirty })} idle={route && bus && departAt ? `${bus.code} on ${route.name}, ${formatIstDate(departAt)}` : 'Pick the bus, time, route and crew'}>
          <Button href={v.istDate ? `/admin/trips?date=${v.istDate}` : '/admin/trips'} variant="ghost">
            Cancel
          </Button>
          <Button type="submit" variant="primary" icon={PlusIcon} loading={pending}>
            {pending ? 'Saving' : 'Add trip'}
          </Button>
        </FormBar>
      </form>
    </FormLayout>
  );
}
