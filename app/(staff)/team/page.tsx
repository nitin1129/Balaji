import type { Metadata } from 'next';
import Button from '@/components/staff/Button';
import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import DeskTripList, { deskItems } from '@/components/staff/desk/DeskTripList';
import { TicketIcon, TripIcon } from '@/components/icons';
import { addDays } from '@/lib/domain/documents';
import { formatIstDate, istDateKey } from '@/lib/format';
import { requireRole } from '@/lib/server/guard';
import { listTrips } from '@/lib/server/trips';

export const metadata: Metadata = { title: 'Home · Bus Radio ticket team' };

/** "Wed, 25 Nov" for an India date key. */
const dayWords = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return formatIstDate(new Date(Date.UTC(y, m - 1, d, 6)));
};

/* The ticket team's home: today's and tomorrow's departures, how full each is, and its desk.
   It becomes a dashboard (the enquiry queue, payments to check) in a later step. */
export default async function TeamHome() {
  const me = await requireRole('team');
  const today = istDateKey(new Date());
  const tomorrow = addDays(today, 1);
  const [todays, tomorrows] = await Promise.all([listTrips({ istDate: today }), listTrips({ istDate: tomorrow })]);

  const days = [
    { key: today, title: `Today, ${dayWords(today)}`, trips: todays },
    { key: tomorrow, title: `Tomorrow, ${dayWords(tomorrow)}`, trips: tomorrows },
  ];

  return (
    <div className="sf-page dt-page">
      <PageHeader
        title={`Hello, ${me.name.split(' ')[0]}`}
        description="Today’s and tomorrow’s buses. Open a trip’s desk to hold seats or issue a ticket."
        actions={
          <>
            <Button href="/team/bookings" icon={TicketIcon}>
              Bookings
            </Button>
            <Button href="/team/trips" icon={TripIcon}>
              All trips
            </Button>
          </>
        }
      />
      {days.map((d) => (
        <section key={d.key} className="st-panel dt-panel" aria-labelledby={`dt-${d.key}`}>
          <div className="st-panel__head">
            <h2 className="st-panel__title" id={`dt-${d.key}`}>
              {d.title}
            </h2>
            <p className="st-panel__meta">{d.trips.length === 0 ? 'No trips' : `${d.trips.length} ${d.trips.length === 1 ? 'trip' : 'trips'}`}</p>
          </div>
          {d.trips.length === 0 ? (
            <EmptyState compact icon={TripIcon} title="No buses on this day">
              Trips show here once the admin schedules them.
            </EmptyState>
          ) : (
            <DeskTripList trips={deskItems(d.trips)} hrefOf={(id) => `/team/trips/${id}`} />
          )}
        </section>
      ))}
    </div>
  );
}
