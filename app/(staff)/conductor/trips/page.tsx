import type { Metadata } from 'next';
import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import DeskTripList from '@/components/staff/desk/DeskTripList';
import { conductorTrips } from '@/components/staff/desk/conductor-trips';
import { TripIcon } from '@/components/icons';
import { addDays, isDateKey } from '@/lib/domain/documents';
import { formatIstDate, istDateKey } from '@/lib/format';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'All my trips · Bus Radio conductor' };

const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : '');

/* Every trip still to come that this conductor works, not only today's: one chip per day that has
   a trip (Today, Tomorrow, then the date), and All. Each day is its own list with how full each bus
   is and the way to its desk. The chips are plain links, so the day is in the address. */
export default async function ConductorTrips({ searchParams }: { searchParams: Promise<{ day?: string | string[] }> }) {
  const me = await requireRole('conductor');
  const now = new Date();
  const [trips, sp] = await Promise.all([conductorTrips(me, now), searchParams]);
  const today = istDateKey(now);
  const tomorrow = addDays(today, 1);
  const days = [...new Set(trips.map((t) => t.day))];
  const asked = one(sp.day);
  const day = isDateKey(asked) && days.includes(asked) ? asked : '';
  const dayWords = (key: string) => {
    const first = trips.find((t) => t.day === key)!;
    const date = formatIstDate(first.departAt);
    return key === today ? `Today, ${date}` : key === tomorrow ? `Tomorrow, ${date}` : date;
  };
  const chipWords = (key: string) => (key === today ? 'Today' : key === tomorrow ? 'Tomorrow' : formatIstDate(trips.find((t) => t.day === key)!.departAt));
  const shown = day ? [day] : days;

  return (
    <div className="sf-page dt-page">
      <PageHeader title="All my trips" description="Every bus you conduct from now on, by day. Open a trip’s desk to sell its seats." />

      {days.length > 1 ? (
        <nav className="sf-chips dt-days" aria-label="Day">
          <a className="sf-chip" href="/conductor/trips" aria-current={day === '' ? 'page' : undefined}>
            All <span className="sf-chip__count">{trips.length}</span>
          </a>
          {days.map((d) => (
            <a key={d} className="sf-chip" href={`/conductor/trips?day=${d}`} aria-current={day === d ? 'page' : undefined}>
              {chipWords(d)} <span className="sf-chip__count">{trips.filter((t) => t.day === d).length}</span>
            </a>
          ))}
        </nav>
      ) : null}

      {trips.length === 0 ? (
        <section className="st-panel">
          <EmptyState icon={TripIcon} title="No trips for you yet">
            Your trips show here once the admin puts you on a bus as its conductor.
          </EmptyState>
        </section>
      ) : (
        shown.map((d) => {
          const list = trips.filter((t) => t.day === d);
          return (
            <section key={d} className="st-panel dt-panel" aria-labelledby={`dt-day-${d}`}>
              <div className="st-panel__head">
                <h2 className="st-panel__title" id={`dt-day-${d}`}>
                  {dayWords(d)}
                </h2>
                <p className="st-panel__meta">{`${list.length} ${list.length === 1 ? 'trip' : 'trips'}`}</p>
              </div>
              <DeskTripList trips={list} hrefOf={(id) => `/conductor/trips/${id}`} />
            </section>
          );
        })
      )}
    </div>
  );
}
