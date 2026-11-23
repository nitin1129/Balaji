'use client';

import { useRouter } from 'next/navigation';
import { ArrowLeftIcon, ArrowRightIcon } from '@/components/icons';
import { addDays } from '@/lib/domain/documents';
import { confirmLeave } from '../formGuard';

/* The Trips page's day and filters: Today and Tomorrow, the day before and after, any date, and a
   route or a bus. Each change opens that view (a link that can be shared or bookmarked). */

export type TripFilter = { date: string; route?: number; bus?: number };

export function tripsHref(f: TripFilter, today: string): string {
  const p = new URLSearchParams();
  if (f.date !== today) p.set('date', f.date);
  if (f.route) p.set('route', String(f.route));
  if (f.bus) p.set('bus', String(f.bus));
  const s = p.toString();
  return s ? `/admin/trips?${s}` : '/admin/trips';
}

export default function TripFilters({
  filter,
  today,
  routes,
  buses,
}: {
  filter: TripFilter;
  today: string;
  routes: { id: number; name: string }[];
  buses: { id: number; code: string }[];
}) {
  const router = useRouter();
  const go = (next: Partial<TripFilter>) => {
    if (!confirmLeave()) return;
    router.push(tripsHref({ ...filter, ...next }, today));
  };
  const tomorrow = addDays(today, 1);

  return (
    <div className="tr-filters">
      <nav className="sf-chips" aria-label="Day">
        <a className="sf-chip" href={tripsHref({ ...filter, date: today }, today)} aria-current={filter.date === today ? 'page' : undefined}>
          Today
        </a>
        <a className="sf-chip" href={tripsHref({ ...filter, date: tomorrow }, today)} aria-current={filter.date === tomorrow ? 'page' : undefined}>
          Tomorrow
        </a>
      </nav>
      <div className="tr-day">
        <a className="st-iconbtn tr-day__step" href={tripsHref({ ...filter, date: addDays(filter.date, -1) }, today)}>
          <ArrowLeftIcon />
          <span className="sr-only">The day before</span>
        </a>
        <label className="sr-only" htmlFor="tr-date">
          Date
        </label>
        <input
          id="tr-date"
          type="date"
          className="st-input tr-day__input"
          value={filter.date}
          onChange={(e) => {
            if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) go({ date: e.target.value });
          }}
        />
        <a className="st-iconbtn tr-day__step" href={tripsHref({ ...filter, date: addDays(filter.date, 1) }, today)}>
          <ArrowRightIcon />
          <span className="sr-only">The day after</span>
        </a>
      </div>
      <div className="tr-pick">
        <label className="sr-only" htmlFor="tr-route">
          Route
        </label>
        <select id="tr-route" className="st-select" value={filter.route ?? ''} onChange={(e) => go({ route: Number(e.target.value) || undefined })}>
          <option value="">Every route</option>
          {routes.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
        <label className="sr-only" htmlFor="tr-bus">
          Bus
        </label>
        <select id="tr-bus" className="st-select" value={filter.bus ?? ''} onChange={(e) => go({ bus: Number(e.target.value) || undefined })}>
          <option value="">Every bus</option>
          {buses.map((b) => (
            <option key={b.id} value={b.id}>
              {b.code}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
