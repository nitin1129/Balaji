import type { Metadata } from 'next';
import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import { TripRows } from '@/components/staff/agents/AgentInbox';
import { TripIcon } from '@/components/icons';
import { addDays } from '@/lib/domain/documents';
import { formatIstDate, istDateKey } from '@/lib/format';
import { agentCity, tripsForAgents } from '@/lib/server/agents';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Trips · Bus Radio agent' };

const dayDate = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 6));
};

/** The buses of one day (today to six days ahead): seats free and booked, and the conductor to call. */
export default async function AgentTrips({ searchParams }: { searchParams: Promise<{ day?: string | string[] }> }) {
  const me = await requireRole('agent');
  const now = new Date();
  const today = istDateKey(now);
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const sp = await searchParams;
  const day = typeof sp.day === 'string' && days.includes(sp.day) ? sp.day : today;
  const [trips, city] = await Promise.all([tripsForAgents(day, now), agentCity(me.id)]);
  const label = (key: string, i: number) => (i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : formatIstDate(dayDate(key)));

  return (
    <div className="sf-page">
      <PageHeader title="Trips" description="Seats free on each bus and the conductor to call. Conductors hold the seats for your customers." />

      <nav className="sf-chips ag-days" aria-label="Day">
        {days.map((key, i) => (
          <a key={key} className="sf-chip" href={i === 0 ? '/agent/trips' : `/agent/trips?day=${key}`} aria-current={key === day ? 'page' : undefined}>
            {label(key, i)}
          </a>
        ))}
      </nav>

      <section className="st-panel" aria-labelledby="ag-trips-title">
        <div className="st-panel__head">
          <h2 className="st-panel__title" id="ag-trips-title">
            {label(day, days.indexOf(day))}
            {days.indexOf(day) < 2 ? `, ${formatIstDate(dayDate(day))}` : ''}
          </h2>
          <p className="st-panel__meta">{trips.length === 0 ? 'No buses' : `${trips.length} ${trips.length === 1 ? 'bus' : 'buses'}`}</p>
        </div>
        {trips.length === 0 ? (
          <EmptyState compact icon={TripIcon} title="No buses on this day">
            Trips show here once Bus Radio schedules them. Try another day.
          </EmptyState>
        ) : (
          <TripRows trips={trips} city={city} />
        )}
      </section>
    </div>
  );
}
