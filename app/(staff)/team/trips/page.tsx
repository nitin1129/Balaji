import type { Metadata } from 'next';
import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import DeskTripList, { deskItems } from '@/components/staff/desk/DeskTripList';
import { ArrowLeftIcon, ArrowRightIcon, TripIcon } from '@/components/icons';
import { addDays, isDateKey } from '@/lib/domain/documents';
import { formatIstDate, istDateKey } from '@/lib/format';
import { requireRole } from '@/lib/server/guard';
import { listRoutes } from '@/lib/server/routes';
import { listTrips } from '@/lib/server/trips';

export const metadata: Metadata = { title: 'Trips · Bus Radio ticket team' };

const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : '');
const idOf = (v: string) => (/^\d{1,15}$/.test(v) ? Number(v) : undefined);
const dayWords = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return formatIstDate(new Date(Date.UTC(y, m - 1, d, 6)));
};

/* Every bus leaving on one India day, with how full it is and its desk. The day and route are in
   the address; the form works without script (Show), the chips and arrows are plain links. */
export default async function TeamTrips({ searchParams }: { searchParams: Promise<{ date?: string | string[]; route?: string | string[] }> }) {
  await requireRole('team');
  const sp = await searchParams;
  const today = istDateKey(new Date());
  const asked = one(sp.date);
  const date = isDateKey(asked) ? asked : today;
  const route = idOf(one(sp.route));
  const [trips, routes] = await Promise.all([listTrips({ istDate: date, routeId: route }), listRoutes()]);
  const href = (d: string) => {
    const p = new URLSearchParams();
    if (d !== today) p.set('date', d);
    if (route) p.set('route', String(route));
    const s = p.toString();
    return s ? `/team/trips?${s}` : '/team/trips';
  };
  const tomorrow = addDays(today, 1);
  const label = date === today ? 'Today' : date === tomorrow ? 'Tomorrow' : null;

  return (
    <div className="sf-page dt-page">
      <PageHeader title="Trips" description="Every bus leaving on one day, in India time. Open a trip’s desk to sell its seats." />

      <form className="tr-filters" method="get" action="/team/trips">
        <nav className="sf-chips" aria-label="Day">
          <a className="sf-chip" href={href(today)} aria-current={date === today ? 'page' : undefined}>
            Today
          </a>
          <a className="sf-chip" href={href(tomorrow)} aria-current={date === tomorrow ? 'page' : undefined}>
            Tomorrow
          </a>
        </nav>
        <div className="tr-day">
          <a className="st-iconbtn tr-day__step" href={href(addDays(date, -1))}>
            <ArrowLeftIcon />
            <span className="sr-only">The day before</span>
          </a>
          <label className="sr-only" htmlFor="dt-date">
            Date
          </label>
          <input id="dt-date" name="date" type="date" className="st-input tr-day__input" defaultValue={date} />
          <a className="st-iconbtn tr-day__step" href={href(addDays(date, 1))}>
            <ArrowRightIcon />
            <span className="sr-only">The day after</span>
          </a>
        </div>
        <div className="tr-pick">
          <label className="sr-only" htmlFor="dt-route">
            Route
          </label>
          <select id="dt-route" name="route" className="st-select" defaultValue={route ?? ''}>
            <option value="">Every route</option>
            {routes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <button type="submit" className="st-btn st-btn--secondary st-btn--md">
            <span className="st-btn__label">Show</span>
          </button>
        </div>
      </form>

      <section className="st-panel dt-panel" aria-labelledby="dt-day">
        <div className="st-panel__head">
          <h2 className="st-panel__title" id="dt-day">
            {label ? `${label}, ${dayWords(date)}` : dayWords(date)}
          </h2>
          <p className="st-panel__meta" role="status">
            {trips.length === 0 ? 'No trips' : `${trips.length} ${trips.length === 1 ? 'trip' : 'trips'}`}
          </p>
        </div>
        {trips.length === 0 ? (
          <EmptyState compact icon={TripIcon} title={route ? 'No trips on this route that day' : 'No buses on this day'}>
            Try another day{route ? ' or every route' : ''}.
          </EmptyState>
        ) : (
          <DeskTripList trips={deskItems(trips)} hrefOf={(id) => `/team/trips/${id}`} />
        )}
      </section>
    </div>
  );
}
