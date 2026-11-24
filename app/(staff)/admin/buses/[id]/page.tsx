import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import Badge from '@/components/staff/Badge';
import Button from '@/components/staff/Button';
import { EditCard, EditTrigger } from '@/components/staff/EditCard';
import { IconTile } from '@/components/staff/FormLayout';
import { InfoCard, InfoRows, ProfileBody, ProfileHero, Timeline, UpcomingTrips, type Stat } from '@/components/staff/Profile';
import BusDetailsForm from '@/components/staff/buses/BusDetailsForm';
import DeleteBus from '@/components/staff/buses/DeleteBus';
import LayoutEditor from '@/components/staff/buses/LayoutEditor';
import PhotoManager from '@/components/staff/buses/PhotoManager';
import { WeekStrip } from '@/components/staff/plan/BusPlanView';
import { BusIcon, CalendarIcon, PinIcon, PlusIcon, SeatIcon } from '@/components/icons';
import { continuityProblems } from '@/lib/domain/plan';
import { addDays } from '@/lib/domain/documents';
import { andMore, formatIstDate, formatIstTime, istDateKey, nameList } from '@/lib/format';
import { busPlan, tripsAhead, upcomingTrips, whereabouts } from '@/lib/server/trips';
import { seatSummary } from '@/lib/domain/layout';
import { currentUser, requireRole } from '@/lib/server/guard';
import { getBus } from '@/lib/server/buses';
import { activityFor } from '@/lib/server/overview';
import { conductorsOf } from '@/lib/server/staff';

/* A bus's page, view first, in two tabs. Details (the default): its livery header (cover, number,
   type, status, where it is and its week in figures), then its plan for the next seven days, its
   details (Edit turns the card into its form), photos and deleting it; beside them its coming
   trips and what has happened to it. Seat layout: the layout editor with its seat inspector, on its
   own so the map has the room. Leaving a tab with unsaved changes asks first, like any link. */

type Params = { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string | string[] }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  // a bus's code is staff-only: look it up only for an admin, so a 403 page never carries it
  const me = await currentUser();
  if (me?.role !== 'admin') return { title: 'Bus · Bus Radio admin' };
  const { id } = await params;
  const bus = /^\d{1,12}$/.test(id) ? await getBus(Number(id)) : null;
  return { title: `${bus ? bus.code : 'Bus'} · Bus Radio admin` };
}

export default async function BusPage({ params, searchParams }: Params) {
  await requireRole('admin');
  const { id } = await params;
  const { tab } = await searchParams;
  const bus = /^\d{1,12}$/.test(id) ? await getBus(Number(id)) : null;
  if (!bus) notFound();
  const onLayout = tab === 'layout';

  const now = new Date();
  const today = istDateKey(now);
  // the header's figures need the week and where it is; the Details tab's lists only on that tab
  const [plan, where, usual, trips, activity, ahead] = await Promise.all([
    busPlan(bus.id, { fromDate: today, days: 7 }),
    whereabouts(bus.id, now),
    conductorsOf(bus.id),
    onLayout ? Promise.resolve([]) : upcomingTrips({ busId: bus.id }, { now, limit: 5 }),
    onLayout ? Promise.resolve([]) : activityFor('bus', bus.id, 20),
    onLayout ? Promise.resolve(0) : tripsAhead({ busId: bus.id }),
  ]);
  const problems = new Set(continuityProblems(plan.before ? [plan.before, ...plan.trips] : plan.trips).map((p) => p.tripId));
  const week = Array.from({ length: 7 }, (_, i) => {
    const key = addDays(today, i);
    const leaving = plan.trips.filter((t) => istDateKey(t.departAt) === key && t.status !== 'cancelled');
    return { key, isToday: i === 0, count: leaving.length, warnings: leaving.filter((t) => problems.has(t.id) && !t.isPast).length };
  });
  const weekTrips = week.reduce((n, d) => n + d.count, 0);
  const weekWarnings = week.reduce((n, d) => n + d.warnings, 0);
  const cover = bus.photos[0];
  const conductors = usual.map((c) => c.name);
  const whereNow = where
    ? `${where.at > now ? `On the way to ${where.city}, in at` : `In ${where.city} since`} ${formatIstTime(where.at)}${istDateKey(where.at) === today ? '' : `, ${formatIstDate(where.at)}`}`
    : 'No trips yet, so it can start anywhere';
  const addTrip = `/admin/trips/new?bus=${bus.id}${where ? `&from=${encodeURIComponent(where.city)}` : ''}`;

  const stats: Stat[] = [
    { label: 'Seats', icon: SeatIcon, value: `${bus.seats.length} ${bus.busType === 'seater' ? 'seats' : 'places'}` },
    { label: 'Where now', icon: PinIcon, value: where ? (where.at > now ? `To ${where.city}` : where.city) : 'Not on a trip yet' },
    { label: 'Trips this week', icon: CalendarIcon, value: weekWarnings > 0 ? `${weekTrips} trips, ${weekWarnings} to check` : String(weekTrips), tone: weekWarnings > 0 ? 'warn' : undefined },
    { label: 'Usual conductors', icon: BusIcon, value: conductors.length ? andMore(conductors) : 'None' },
  ];

  return (
    <div className="bx-page bp-page pf-page">
      <ProfileHero
        title={bus.code}
        media={
          cover ? (
            <span className="pf-tile pf-tile--photo">
              <Image src={`/uploads/${cover.path}`} alt="" width={184} height={184} />
            </span>
          ) : (
            <IconTile>
              <BusIcon />
            </IconTile>
          )
        }
        badges={
          <>
            <Badge tone="plain">{bus.typeLine}</Badge>
            {bus.isActive ? <Badge tone="success">In service</Badge> : <Badge tone="neutral">Out of service</Badge>}
            {bus.problems.length > 0 ? <Badge tone="warning">Layout needs fixing</Badge> : null}
          </>
        }
        meta={`${bus.name}${bus.registration ? `, ${bus.registration}` : ''}`}
        actions={
          <>
            {onLayout ? null : <EditTrigger card="bp-card-details">Edit details</EditTrigger>}
            <Button href={`/admin/buses/${bus.id}/plan`} icon={CalendarIcon}>
              Open the plan
            </Button>
            <Button href={addTrip} icon={PlusIcon}>
              Add one trip
            </Button>
          </>
        }
        stats={stats}
      />

      <nav className="pf-tabs" aria-label="Bus page">
        <Link className="pf-tabs__tab" href={`/admin/buses/${bus.id}`} aria-current={onLayout ? undefined : 'page'} scroll={false}>
          Details
        </Link>
        <Link className="pf-tabs__tab" href={`/admin/buses/${bus.id}?tab=layout`} aria-current={onLayout ? 'page' : undefined} scroll={false}>
          Seat layout
          {bus.problems.length > 0 ? <span className="pf-tabs__flag">Needs fixing</span> : null}
        </Link>
      </nav>

      {onLayout ? (
        <LayoutEditor busId={bus.id} busType={bus.busType} initialSeats={bus.seats} initialDecks={bus.decks} />
      ) : (
        <ProfileBody
          main={
            <>
              <InfoCard
                id="bp-plan"
                icon={CalendarIcon}
                title="Plan"
                meta={whereNow}
                actions={
                  <Button href={`/admin/buses/${bus.id}/plan`} size="sm">
                    Open the plan
                  </Button>
                }
                className="bp-plan"
              >
                <WeekStrip label="The next seven days" days={week} hrefFor={(key) => `/admin/buses/${bus.id}/plan?day=${key}`} />
              </InfoCard>
              <EditCard
                id="bp-card-details"
                icon={<BusIcon />}
                title="Bus details"
                meta="The number, type and pattern are fixed once a bus is made."
                view={
                  <InfoRows
                    rows={[
                      { label: 'Name', value: bus.name },
                      { label: 'Bus number', value: bus.code },
                      { label: 'Registration', value: bus.registration ?? 'Not given', blank: !bus.registration },
                      { label: 'Make and model', value: bus.makeModel ?? 'Not given', blank: !bus.makeModel },
                      { label: 'Type', value: bus.typeLine },
                      { label: 'Seats', value: seatSummary(bus.seats) },
                      { label: 'Service', value: bus.isActive ? 'In service' : 'Out of service' },
                      { label: 'Usual conductors', value: conductors.length ? nameList(conductors) : 'None yet', blank: !conductors.length },
                      { label: 'Amenities', value: bus.amenities.length ? bus.amenities.join(', ') : 'None', blank: !bus.amenities.length, wide: true },
                    ]}
                  />
                }
                form={
                  <BusDetailsForm
                    bus={{
                      id: bus.id,
                      name: bus.name,
                      registration: bus.registration,
                      makeModel: bus.makeModel,
                      isAc: bus.isAc,
                      amenities: bus.amenities,
                      isActive: bus.isActive,
                    }}
                    tripsAhead={ahead}
                  />
                }
              />
              <PhotoManager busId={bus.id} code={bus.code} initialPhotos={bus.photos} />
              <DeleteBus busId={bus.id} code={bus.code} />
            </>
          }
          side={
            <>
              <UpcomingTrips
                trips={trips}
                now={now}
                show="crew"
                empty="Trips show here once it has some. Allocate it to a route, or add one trip."
                emptyAction={
                  bus.isActive ? (
                    <Button href={addTrip} size="sm" icon={PlusIcon}>
                      Add one trip
                    </Button>
                  ) : undefined
                }
              />
              <Timeline entries={activity} now={now} />
            </>
          }
        />
      )}
    </div>
  );
}
