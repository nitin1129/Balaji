import type { Metadata } from 'next';
import PageHeader from '@/components/staff/PageHeader';
import TripForm from '@/components/staff/schedules/TripForm';
import { isDateKey } from '@/lib/domain/documents';
import { istDateKey } from '@/lib/format';
import { requireRole } from '@/lib/server/guard';
import { listRoutes, routesStartingAt } from '@/lib/server/routes';
import { crewChoices } from '@/lib/server/schedules';

export const metadata: Metadata = { title: 'Add one trip · Bus Radio admin' };

type Search = Record<'bus' | 'route' | 'from' | 'date' | 'time' | 'driver' | 'conductor' | 'cleaner', string | string[] | undefined>;

const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : '');
const idOf = (v: string) => (/^\d{1,15}$/.test(v) ? Number(v) : undefined);

/**
 * One trip on its own, outside any schedule. The bus's plan opens it filled in ("Next trip from
 * Vellore": the bus, a route from Vellore, the day, a time after it arrives and the same crew).
 */
export default async function NewTripPage({ searchParams }: { searchParams: Promise<Partial<Search>> }) {
  await requireRole('admin');
  const sp = await searchParams;
  const from = one(sp.from).slice(0, 128);
  const [choices, all, starting] = await Promise.all([crewChoices(), listRoutes(), from ? routesStartingAt(from) : Promise.resolve([])]);
  const routes = all
    .filter((r) => r.isActive && r.stops >= 2)
    .map((r) => ({ id: r.id, name: r.name, fromCity: r.fromCity, toCity: r.toCity, durationMin: r.durationMin, cities: r.cities }));
  const date = one(sp.date);
  const time = one(sp.time);

  return (
    <div className="sf-page sch-page">
      <PageHeader
        title={from ? `Next trip from ${starting[0]?.fromCity ?? from}` : 'Add one trip'}
        description="One trip outside any schedule, for a bus that goes somewhere new today. Saving adds it to the Trips page."
      />
      <TripForm
        buses={choices.buses}
        routes={routes}
        drivers={choices.drivers}
        conductors={choices.conductors}
        cleaners={choices.cleaners}
        today={istDateKey(new Date())}
        prefill={{
          busId: idOf(one(sp.bus)),
          routeId: idOf(one(sp.route)) ?? starting[0]?.id,
          istDate: isDateKey(date) ? date : undefined,
          departTime: /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : undefined,
          driverId: idOf(one(sp.driver)),
          conductorId: idOf(one(sp.conductor)),
          cleanerId: idOf(one(sp.cleaner)),
        }}
      />
    </div>
  );
}
