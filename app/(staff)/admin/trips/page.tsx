import type { Metadata } from 'next';
import Button from '@/components/staff/Button';
import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import TripFilters, { tripsHref } from '@/components/staff/schedules/TripFilters';
import TripList from '@/components/staff/schedules/TripList';
import { PlusIcon, ScheduleIcon, TripIcon } from '@/components/icons';
import { addDays, isDateKey } from '@/lib/domain/documents';
import { formatIstDate, istDateKey } from '@/lib/format';
import { requireRole } from '@/lib/server/guard';
import { listRoutes } from '@/lib/server/routes';
import { crewChoices } from '@/lib/server/schedules';
import { busChoices } from '@/lib/server/staff';
import { listTrips } from '@/lib/server/trips';

export const metadata: Metadata = { title: 'Trips · Bus Radio admin' };

const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : '');
const idOf = (v: string) => (/^\d{1,15}$/.test(v) ? Number(v) : undefined);
const plural = (n: number, one_: string, many = `${one_}s`) => `${n} ${n === 1 ? one_ : many}`;

/** "Mon, 30 Nov": an India date key read out. */
const dayWords = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return formatIstDate(new Date(Date.UTC(y, m - 1, d, 6)));
};

export default async function TripsPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string | string[]; route?: string | string[]; bus?: string | string[]; new?: string | string[] }>;
}) {
  await requireRole('admin');
  const sp = await searchParams;
  const today = istDateKey(new Date());
  const asked = one(sp.date);
  const date = isDateKey(asked) ? asked : today;
  const filter = { date, route: idOf(one(sp.route)), bus: idOf(one(sp.bus)) };

  // the routes once (for the filter), the people who can be put on a trip, and every bus by code
  const [trips, choices, routes, buses] = await Promise.all([
    listTrips({ istDate: date, routeId: filter.route, busId: filter.bus }),
    crewChoices(),
    listRoutes(),
    busChoices(),
  ]);

  const live = trips.filter((t) => t.status === 'scheduled');
  const seatsBooked = live.reduce((n, t) => n + t.seatsBooked, 0);
  // a trip with nobody set, a disabled person on it, or a bus out of service still needs sorting out
  const missing = live.filter((t) => !t.isPast && (!t.driver || !t.conductor || t.problems.length > 0)).length;
  const label = date === today ? 'Today' : date === addDays(today, 1) ? 'Tomorrow' : date === addDays(today, -1) ? 'Yesterday' : null;
  const filtered = Boolean(filter.route || filter.bus);

  return (
    <div className="sf-page tr-page">
      <PageHeader
        title="Trips"
        description="Every departure on one day, in India time, with its crew and seats. Change one trip’s crew or cancel it here."
        actions={
          <>
            <Button href={`/admin/trips/new?date=${date >= today ? date : today}`} icon={PlusIcon}>
              Add one trip
            </Button>
            <Button href="/admin/schedules/new" icon={ScheduleIcon}>
              Allocate a bus
            </Button>
          </>
        }
      />

      <TripFilters
        filter={filter}
        today={today}
        routes={routes.map((r) => ({ id: r.id, name: r.name }))}
        buses={buses.map((b) => ({ id: b.id, code: b.code }))}
      />

      <section className="st-panel tr-panel-list" aria-labelledby="tr-day-title">
        <div className="st-panel__head">
          <h2 className="st-panel__title" id="tr-day-title">
            {label ? `${label}, ${dayWords(date)}` : dayWords(date)}
          </h2>
          <p className="st-panel__meta" role="status">
            {trips.length === 0
              ? 'No trips'
              : `${plural(live.length, 'trip')}, ${plural(seatsBooked, 'seat')} booked${missing ? `, ${missing} without full crew` : ''}`}
          </p>
        </div>
        {trips.length === 0 ? (
          <EmptyState
            icon={TripIcon}
            title={filtered ? 'No trips match' : 'No trips on this day'}
            action={
              filtered ? (
                <Button href={tripsHref({ date }, today)}>Show every route and bus</Button>
              ) : (
                <Button href="/admin/schedules/new" variant="primary" icon={PlusIcon}>
                  Allocate a bus
                </Button>
              )
            }
          >
            {filtered ? 'Nothing leaves on this day for the route or bus picked.' : 'Trips come from schedules. Allocate a bus to a route and its trips show here by day.'}
          </EmptyState>
        ) : (
          <TripList
            key={date}
            highlight={idOf(one(sp.new))}
            trips={trips.map((t) => ({
              id: t.id,
              departAt: t.departAt.toISOString(),
              arriveAt: t.arriveAt.toISOString(),
              status: t.status,
              isPast: t.isPast,
              busId: t.busId,
              busCode: t.busCode,
              routeName: t.routeName,
              scheduleId: t.scheduleId,
              driver: t.driver,
              conductor: t.conductor,
              cleaner: t.cleaner,
              seatsTotal: t.seatsTotal,
              seatsBooked: t.seatsBooked,
              seatsFree: t.seatsFree,
              problems: t.problems,
            }))}
            people={{ drivers: choices.drivers, conductors: choices.conductors, cleaners: choices.cleaners, buses: choices.buses }}
          />
        )}
      </section>
    </div>
  );
}
