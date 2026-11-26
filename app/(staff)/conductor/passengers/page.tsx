import type { Metadata } from 'next';
import Badge from '@/components/staff/Badge';
import Button from '@/components/staff/Button';
import DataTable, { type Column } from '@/components/staff/DataTable';
import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import { conductorTrips, type ConductorTrip } from '@/components/staff/desk/conductor-trips';
import { StaffIcon } from '@/components/icons';
import { formatIstDate, formatIstTime } from '@/lib/format';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Passenger lists · Bus Radio conductor' };

/* One passenger list per trip this conductor works, soonest first: when it leaves, the route and
   bus, how many seats are sold, and the way to the list (who boards where, to call or tick off).
   The whole row opens the list. */
export default async function ConductorPassengerLists() {
  const me = await requireRole('conductor');
  const trips = await conductorTrips(me);
  const href = (t: ConductorTrip) => `/conductor/trips/${t.id}/passengers`;

  const columns: Column<ConductorTrip>[] = [
    {
      key: 'when',
      header: 'Leaves',
      col: 'date',
      cell: (t) => (
        <>
          {formatIstDate(t.departAt)}, {formatIstTime(t.departAt)}
        </>
      ),
    },
    {
      key: 'trip',
      header: 'Trip',
      primary: true,
      cell: (t) => (
        <>
          {t.routeEnds}, {t.busCode} {t.onTheWay ? <Badge tone="info">On the road</Badge> : null}
        </>
      ),
    },
    { key: 'sold', header: 'Seats sold', col: 'num', align: 'end', cell: (t) => `${t.booked} of ${t.total}` },
    {
      key: 'go',
      header: 'List',
      col: 'action',
      align: 'end',
      cell: (t) => (
        <Button size="sm" href={href(t)} icon={StaffIcon}>
          Open<span className="sr-only"> the passenger list for {t.busCode} at {formatIstTime(t.departAt)}</span>
        </Button>
      ),
    },
  ];

  return (
    <div className="sf-page">
      <PageHeader title="Passenger lists" description="Who boards where on each of your trips, from now on." />
      <section className="st-panel" aria-labelledby="pl-title">
        <div className="st-panel__head">
          <h2 className="st-panel__title" id="pl-title">
            Your trips
          </h2>
          <p className="st-panel__meta">{trips.length === 0 ? 'None' : `${trips.length} ${trips.length === 1 ? 'trip' : 'trips'}`}</p>
        </div>
        <DataTable
          caption="Passenger lists, one per trip"
          columns={columns}
          rows={trips}
          rowKey={(t) => t.id}
          rowHref={href}
          empty={
            <EmptyState compact icon={StaffIcon} title="No trips for you yet">
              Each trip you conduct gets its passenger list here.
            </EmptyState>
          }
        />
      </section>
    </div>
  );
}
