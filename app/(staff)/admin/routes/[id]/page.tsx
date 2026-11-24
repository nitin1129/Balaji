import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Badge from '@/components/staff/Badge';
import Button from '@/components/staff/Button';
import { EditCard, EditTrigger } from '@/components/staff/EditCard';
import { IconTile } from '@/components/staff/FormLayout';
import { InfoCard, ProfileBody, ProfileHero, Timeline, type Stat } from '@/components/staff/Profile';
import RouteEditor from '@/components/staff/routes/RouteEditor';
import { FaresNote, RouteMakeButtons } from '@/components/staff/routes/RouteTools';
import { CalendarIcon, ClockIcon, FareIcon, InfoIcon, PinIcon, RouteIcon } from '@/components/icons';
import { formatDuration } from '@/lib/domain/routes';
import { requireRole } from '@/lib/server/guard';
import { activityFor } from '@/lib/server/overview';
import { faresHelp, getRoute, listCities } from '@/lib/server/routes';

export const metadata: Metadata = { title: 'Route · Bus Radio admin' };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : '');

/**
 * One route, view first: where it runs and how busy it is (its livery header), then its stops as a
 * line (Edit turns the card into the route's form); beside them its fares and what has happened to
 * it. Duplicate and Add return route make a new route from this one.
 */
export default async function RoutePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ made?: string | string[]; from?: string | string[] }>;
}) {
  await requireRole('admin');
  const { id } = await params;
  const sp = await searchParams;
  const routeId = /^\d{1,15}$/.test(id) ? Number(id) : 0;
  const [route, cities, help, activity] = await Promise.all([getRoute(routeId), listCities(), faresHelp(routeId), activityFor('route', routeId, 20)]);
  if (!route) notFound();

  const now = new Date();
  const first = route.stops[0];
  const last = route.stops[route.stops.length - 1];
  const runs = route.stops.length >= 2;
  const made = one(sp.made);
  const fromId = /^\d{1,15}$/.test(one(sp.from)) ? Number(one(sp.from)) : 0;
  const madeFrom = made && fromId ? await getRoute(fromId) : null;

  const stats: Stat[] = [
    { label: 'Stops', icon: PinIcon, value: String(route.stops.length) },
    { label: 'End to end', icon: ClockIcon, value: runs ? formatDuration(last.minutesFromStart) : 'Not set' },
    { label: 'Trips coming up', icon: CalendarIcon, value: route.upcomingTrips > 0 ? String(route.upcomingTrips) : 'None' },
    { label: 'Fares', icon: FareIcon, value: help.fares > 0 ? `${help.fares} set` : 'None yet', tone: help.fares > 0 || !runs ? undefined : 'warn' },
  ];

  return (
    <div className="sf-page rt-page pf-page">
      <ProfileHero
        title={route.name}
        media={
          <IconTile>
            <RouteIcon />
          </IconTile>
        }
        badges={route.isActive ? <Badge tone="success">In use</Badge> : <Badge tone="neutral">Not in use</Badge>}
        meta={runs ? `${first.city} to ${last.city}, calling at ${plural(route.stops.length, 'stop')}` : 'Needs at least two stops'}
        actions={
          <>
            <EditTrigger card="rt-card-stops">Edit stops</EditTrigger>
            <RouteMakeButtons routeId={route.id} canReverse={runs} />
            <Button href={`/admin/fares?route=${route.id}`} icon={FareIcon}>
              Fares
            </Button>
          </>
        }
        stats={stats}
      />
      {madeFrom ? (
        <div className="st-callout st-callout--info rt-made" role="status">
          <InfoIcon />
          <p>
            {made === 'return'
              ? `The way back of ${madeFrom.name}: the same points, last stop first, with the times mirrored. Check the times and rename it if you like.`
              : `A copy of ${madeFrom.name}. Change the destination and drop points, then save. It has no fares or trips of its own yet.`}
          </p>
        </div>
      ) : null}
      {help.fares === 0 && runs ? <FaresNote routeId={route.id} routeName={route.name} reverse={help.reverse} /> : null}

      <ProfileBody
        main={
          <EditCard
            id="rt-card-stops"
            icon={<PinIcon />}
            title="Stops"
            meta="In the order the bus calls at them, with the time from the start to each."
            editLabel="Edit"
            view={
              <ol className="rs">
                {route.stops.map((s, i) => (
                  <li className="rs__stop" key={s.id} data-end={i === 0 ? 'start' : i === route.stops.length - 1 ? 'end' : undefined}>
                    <span className="rs__dot" aria-hidden="true" />
                    <span className="rs__time">{i === 0 ? 'Start' : `+${formatDuration(s.minutesFromStart)}`}</span>
                    <span className="rs__place">
                      <span className="rs__city">{s.city}</span>
                      <span className="rs__point">{s.point}</span>
                    </span>
                    {s.bookedTrips > 0 ? <span className="rs__booked">{`Booked on ${plural(s.bookedTrips, 'trip')}`}</span> : null}
                  </li>
                ))}
              </ol>
            }
            form={
              <RouteEditor
                key={route.id}
                cities={cities}
                existing={{ id: route.id, name: route.name, isActive: route.isActive, stops: route.stops, bookedUpTo: route.bookedUpTo, upcomingTrips: route.upcomingTrips }}
              />
            }
          />
        }
        side={
          <>
            <InfoCard
              id="rt-fares"
              icon={FareIcon}
              title="Fares"
              meta={help.fares > 0 ? `${help.fares} prices across its stops and seat classes` : 'No fares yet, so no seats can be sold on it'}
              actions={
                <Button href={`/admin/fares?route=${route.id}`} size="sm">
                  {help.fares > 0 ? 'Open' : 'Set fares'}
                </Button>
              }
            >
              <p className="ic__note">{route.isActive ? 'Offered when you schedule trips.' : 'Not offered for new schedules. Trips already scheduled still run.'}</p>
            </InfoCard>
            <Timeline entries={activity} now={now} />
          </>
        }
      />
    </div>
  );
}
