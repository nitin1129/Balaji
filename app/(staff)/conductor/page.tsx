import type { Metadata } from 'next';
import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import DeskTripList from '@/components/staff/desk/DeskTripList';
import { BusIcon } from '@/components/icons';
import { tripCounts } from '@/lib/server/desk';
import { requireRole } from '@/lib/server/guard';
import { upcomingTrips } from '@/lib/server/trips';

export const metadata: Metadata = { title: 'My trips · Bus Radio conductor' };

/* The conductor's home: the trips he works (trips.conductor_id), soonest first, one on the road
   included, with how full each is and its desk. It becomes a dashboard in a later step. */
export default async function ConductorHome() {
  const me = await requireRole('conductor');
  const now = new Date();
  const trips = await upcomingTrips({ conductorId: me.id }, { now, limit: 12 });
  const counts = await tripCounts(
    trips.map((t) => t.id),
    now,
  );

  return (
    <div className="sf-page dt-page">
      <PageHeader title="My trips" description="The buses you are the conductor of. Open a trip to sell seats, on the road too." />
      <section className="st-panel dt-panel" aria-labelledby="dt-mine">
        <div className="st-panel__head">
          <h2 className="st-panel__title" id="dt-mine">
            Coming up
          </h2>
          <p className="st-panel__meta">{trips.length === 0 ? 'None' : `${trips.length} ${trips.length === 1 ? 'trip' : 'trips'}`}</p>
        </div>
        {trips.length === 0 ? (
          <EmptyState compact icon={BusIcon} title="No trips for you yet">
            Your trips show here once the admin puts you on a bus as its conductor.
          </EmptyState>
        ) : (
          <DeskTripList
            showDate
            trips={trips.map((t) => {
              const c = counts.get(t.id) ?? { total: 0, booked: 0, held: 0, quota: 0 };
              return {
                id: t.id,
                departAt: t.departAt,
                arriveAt: t.arriveAt,
                busCode: t.busCode,
                routeName: t.routeName,
                status: t.status,
                onTheWay: t.onTheWay,
                isPast: t.isPast,
                total: c.total,
                booked: c.booked,
                held: c.held,
              };
            })}
            hrefOf={(id) => `/conductor/trips/${id}`}
          />
        )}
      </section>
    </div>
  );
}
