'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { AlertIcon, CheckIcon, CrewIcon, SeatIcon, TrashIcon } from '@/components/icons';
import { formatIstDate, formatIstTime, formatPhone } from '@/lib/format';
import { cancelTripAction, setTripCrewAction, type TripActionResult } from '@/lib/server/schedule-actions';
import type { ScheduleErrors } from '@/lib/server/schedules';
import Badge from '../Badge';
import Button from '../Button';
import { toast } from '../Toast';
import { useFormGuard } from '../formGuard';
import CrewPicker, { type BusOption, type PickPerson } from './CrewPicker';

/* One India day's trips (/admin/trips): when each leaves and arrives, the bus and route, how full it
   is and who works it. A trip still to come can have its crew changed for that day alone (a sick
   driver), in place under its row, or be cancelled after a second press; one with booked seats is
   refused with the reason. Trips that have left, or are cancelled, are shown as they were. */

const OFFLINE = 'Not saved. Check the connection and try again.';

export type TripItem = {
  id: number;
  departAt: string;
  arriveAt: string;
  status: 'scheduled' | 'cancelled' | 'departed';
  isPast: boolean;
  busId: number;
  busCode: string;
  routeName: string;
  scheduleId: number | null;
  driver: PickPerson | null;
  conductor: PickPerson | null;
  cleaner: PickPerson | null;
  seatsTotal: number;
  seatsBooked: number;
  seatsFree: number;
  /** "Bus out of service", "Driver disabled" and so on: shown as amber tags on a trip still to come. */
  problems: string[];
};

type People = { drivers: PickPerson[]; conductors: PickPerson[]; cleaners: PickPerson[]; buses: BusOption[] };

async function call(run: () => Promise<TripActionResult>): Promise<TripActionResult | null> {
  try {
    return (await run()) ?? null;
  } catch {
    return { ok: false, errors: { form: OFFLINE } };
  }
}

export default function TripList({ trips, people, highlight }: { trips: TripItem[]; people: People; highlight?: number }) {
  const [open, setOpen] = useState<{ id: number; what: 'crew' | 'cancel' } | null>(null);
  const [lists, setLists] = useState(people);

  // a trip just added: bring it into view
  useEffect(() => {
    if (!highlight) return;
    const row = document.getElementById(`trip-${highlight}`);
    if (!row) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    row.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' });
  }, [highlight]);

  return (
    <div className="tr-wrap">
      {/* the column names, on the same grid as the rows (wide screens only; each row says them for screen readers) */}
      <div className="tr-head" aria-hidden="true">
        <span>Time</span>
        <span>Bus and route</span>
        <span>Seats</span>
        <span>Crew</span>
        <span />
      </div>
      <ul className="tr-list" aria-label="Trips">
      {trips.map((t) => (
        <TripRow
          key={t.id}
          trip={t}
          people={lists}
          isNew={highlight === t.id}
          open={open?.id === t.id ? open.what : null}
          onOpen={(what) => setOpen(what ? { id: t.id, what } : null)}
          onAdded={(key, p) => setLists((l) => ({ ...l, [key]: [...l[key], p].sort((a, b) => a.name.localeCompare(b.name)) }))}
        />
      ))}
      </ul>
    </div>
  );
}

function statusOf(t: TripItem) {
  if (t.status === 'cancelled') return <Badge tone="neutral">Cancelled</Badge>;
  if (t.isPast) return <Badge tone="neutral">Left</Badge>;
  // what needs sorting out before it leaves: nobody set, someone switched off, or the bus out of service
  const tags = [...(!t.driver || !t.conductor ? ['Crew missing'] : []), ...t.problems];
  if (tags.length > 0) {
    return tags.map((tag) => (
      <Badge key={tag} tone="warning">
        {tag}
      </Badge>
    ));
  }
  return <Badge tone="success">Scheduled</Badge>;
}

function Person({ role, p }: { role: string; p: PickPerson | null }) {
  return (
    <div className="tr-person">
      <dt>{role}</dt>
      <dd className={p ? undefined : role === 'Cleaner' ? 'is-blank is-optional' : 'is-blank'}>
        {/* name and phone each in their own column of the crew grid, so they line up from row to row */}
        <span className="tr-person__name">{p ? p.name : role === 'Cleaner' ? 'None' : 'Not set'}</span>
        {p?.phone ? (
          <a className="tr-person__phone" href={`tel:${p.phone}`}>
            {formatPhone(p.phone)}
          </a>
        ) : null}
      </dd>
    </div>
  );
}

function TripRow({
  trip: t,
  isNew = false,
  people,
  open,
  onOpen,
  onAdded,
}: {
  trip: TripItem;
  isNew?: boolean;
  people: People;
  open: 'crew' | 'cancel' | null;
  onOpen: (what: 'crew' | 'cancel' | null) => void;
  onAdded: (key: 'drivers' | 'conductors' | 'cleaners', p: PickPerson) => void;
}) {
  const router = useRouter();
  const depart = new Date(t.departAt);
  const arrive = new Date(t.arriveAt);
  const live = t.status === 'scheduled' && !t.isPast;
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const pct = t.seatsTotal > 0 ? Math.round((t.seatsBooked / t.seatsTotal) * 100) : 0;
  const label = `${t.busCode} at ${formatIstTime(depart)}`;

  async function cancel() {
    setPending(true);
    setError(null);
    const result = await call(() => cancelTripAction(t.id));
    setPending(false);
    if (!result) return;
    if (!result.ok) {
      setError(result.errors.form ?? 'Not cancelled');
      return;
    }
    onOpen(null);
    toast(`The ${label} trip is cancelled`);
    router.refresh();
  }

  return (
    <li id={`trip-${t.id}`} className="tr-row" data-new={isNew || undefined} data-status={t.status === 'cancelled' ? 'cancelled' : t.isPast ? 'past' : 'live'} aria-label={`${label}, ${t.routeName}`}>
      <div className="tr-row__main">
        <div className="tr-when">
          <span className="tr-when__time">{formatIstTime(depart)}</span>
          <span className="tr-when__arrive">Arrives {formatIstTime(arrive)}</span>
          <span className="tr-when__date">{formatIstDate(arrive)}</span>
        </div>
        <div className="tr-what">
          <a className="tr-what__bus" href={`/admin/trips/${t.id}`}>
            {t.busCode}
            <span className="sr-only">, open the trip desk</span>
          </a>
          <span className="tr-what__route">{t.routeName}</span>
          <span className="tr-what__status">
            {statusOf(t)}
            {t.scheduleId === null ? <Badge tone="plain">One trip</Badge> : null}
            {isNew ? <span className="tr-new">Just added</span> : null}
          </span>
        </div>
        <div className="tr-seats">
          <span className="tr-seats__text">
            <strong>{t.seatsBooked}</strong> booked, {t.seatsFree} free
          </span>
          <span className="tr-seats__bar" aria-hidden="true">
            <span style={{ width: `${pct}%` }} />
          </span>
          <span className="tr-seats__of">of {t.seatsTotal} seats</span>
        </div>
        <dl className="tr-crew">
          <Person role="Driver" p={t.driver} />
          <Person role="Conductor" p={t.conductor} />
          <Person role="Cleaner" p={t.cleaner} />
        </dl>
        <div className="tr-actions">
          {t.status !== 'cancelled' ? (
            <Button size="sm" variant={live ? 'secondary' : 'ghost'} icon={SeatIcon} href={`/admin/trips/${t.id}`}>
              {live ? 'Sell seats' : 'Seats'}
            </Button>
          ) : null}
          {live ? (
            <>
              <Button size="sm" icon={CrewIcon} aria-expanded={open === 'crew'} onClick={() => onOpen(open === 'crew' ? null : 'crew')}>
                Change crew
              </Button>
              <Button size="sm" variant="ghost" icon={TrashIcon} aria-expanded={open === 'cancel'} onClick={() => onOpen(open === 'cancel' ? null : 'cancel')}>
                Cancel trip
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {open === 'cancel' ? (
        <div className="tr-panel tr-confirm" role="group" aria-label={`Cancel the ${label} trip`}>
          <p>
            Cancel the <strong>{label}</strong> trip on {formatIstDate(depart)}? It is taken off sale, and any open enquiries for it are cancelled; customers see it as cancelled by Bus Radio.{t.scheduleId === null ? '' : ' The schedule’s other trips stay.'}
          </p>
          {error ? (
            <p className="st-field__error" role="alert">
              <AlertIcon />
              {error}
            </p>
          ) : null}
          <div className="tr-panel__actions">
            <Button variant="ghost" onClick={() => onOpen(null)} disabled={pending}>
              Keep it
            </Button>
            <Button variant="danger" className="st-btn--danger-solid" icon={TrashIcon} onClick={() => void cancel()} loading={pending}>
              {pending ? 'Cancelling' : 'Yes, cancel trip'}
            </Button>
          </div>
        </div>
      ) : null}

      {open === 'crew' ? <CrewEditor trip={t} people={people} onClose={() => onOpen(null)} onAdded={onAdded} /> : null}
    </li>
  );
}

function CrewEditor({
  trip: t,
  people,
  onClose,
  onAdded,
}: {
  trip: TripItem;
  people: People;
  onClose: () => void;
  onAdded: (key: 'drivers' | 'conductors' | 'cleaners', p: PickPerson) => void;
}) {
  const router = useRouter();
  const start = { driverId: t.driver?.id ?? null, conductorId: t.conductor?.id ?? null, cleanerId: t.cleaner?.id ?? null };
  const [crew, setCrew] = useState(start);
  const [errors, setErrors] = useState<ScheduleErrors>({});
  const [pending, setPending] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const dirty = JSON.stringify(crew) !== JSON.stringify(start);
  useFormGuard({ dirty, root: rootRef, submit: () => void save() });

  useEffect(() => {
    rootRef.current?.querySelector('input')?.focus();
  }, []);

  // someone no longer active stays shown on the trip they already have
  const withCurrent = (list: PickPerson[], p: PickPerson | null) => (p && !list.some((x) => x.id === p.id) ? [...list, p] : list);

  async function save() {
    if (pending) return;
    setPending(true);
    setErrors({});
    const result = await call(() => setTripCrewAction(t.id, crew));
    setPending(false);
    if (!result) return;
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    onClose();
    toast(dirty ? 'Crew changed for this trip' : 'Nothing changed');
    router.refresh();
  }

  return (
    <div className="tr-panel" role="group" aria-label={`Crew for ${t.busCode} at ${formatIstTime(new Date(t.departAt))}`} ref={rootRef}>
      <p className="tr-panel__lede">For this trip only. The schedule and its other trips keep their crew.</p>
      {errors.form ? (
        <p className="st-field__error" role="alert">
          <AlertIcon />
          {errors.form}
        </p>
      ) : null}
      <div className="tr-panel__grid">
        <CrewPicker
          role="driver"
          label="Driver"
          people={withCurrent(people.drivers, t.driver)}
          value={crew.driverId}
          onChange={(id) => setCrew((c) => ({ ...c, driverId: id }))}
          onAdded={(p) => onAdded('drivers', p)}
          error={errors.driverId}
        />
        <CrewPicker
          role="conductor"
          label="Conductor"
          people={withCurrent(people.conductors, t.conductor)}
          value={crew.conductorId}
          onChange={(id) => setCrew((c) => ({ ...c, conductorId: id }))}
          onAdded={(p) => onAdded('conductors', p)}
          error={errors.conductorId}
          buses={people.buses}
        />
        <CrewPicker
          role="cleaner"
          label="Cleaner"
          optional
          people={withCurrent(people.cleaners, t.cleaner)}
          value={crew.cleanerId}
          onChange={(id) => setCrew((c) => ({ ...c, cleanerId: id }))}
          onAdded={(p) => onAdded('cleaners', p)}
          error={errors.cleanerId}
        />
      </div>
      <div className="tr-panel__actions">
        <Button variant="ghost" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button variant="primary" icon={CheckIcon} onClick={() => void save()} loading={pending} disabled={!dirty}>
          {pending ? 'Saving' : 'Save crew'}
        </Button>
      </div>
    </div>
  );
}
