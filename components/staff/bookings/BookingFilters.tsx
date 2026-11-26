'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { SearchIcon } from '@/components/icons';
import { BOOKING_STATUSES, type BookingStatus } from '@/lib/domain/booking';
import { addDays } from '@/lib/domain/documents';
import { bookingsHref, type BookingFilterValues } from './href';

/* The Bookings list's filters, all in the address so a view can be shared: the travel day (Any,
   Today, Tomorrow or a date), status, who sold it, route, bus, and a search for a code, phone or
   name. A plain GET form: picking from a list shows the result at once, typing waits for Enter or
   Search. Works without script too. */

const STATUS_WORDS: Record<BookingStatus, string> = {
  held: 'On hold',
  confirmed: 'Ticketed',
  released: 'Let go',
  expired: 'Hold ran out',
  cancelled: 'Cancelled',
};

export default function BookingFilters({
  base,
  filter,
  today,
  routes,
  buses,
  showChannel = true,
}: {
  base: string;
  filter: BookingFilterValues;
  today: string;
  routes: { id: number; name: string }[];
  buses: { id: number; code: string }[];
  showChannel?: boolean;
}) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const tomorrow = addDays(today, 1);
  const go = () => form.current?.requestSubmit();
  // phones: the date and the four lists fold under a Filters button, with a count of the ones set
  const [more, setMore] = useState(false);
  const customDate = filter.date !== '' && filter.date !== today && filter.date !== tomorrow;
  const active = [filter.status, showChannel ? filter.channel : '', filter.route, filter.bus, customDate ? filter.date : ''].filter((v) => v !== '' && v !== undefined).length;
  const chip = (date: string, label: string) => (
    <a className="sf-chip" href={bookingsHref(base, { ...filter, date })} aria-current={filter.date === date ? 'page' : undefined}>
      {label}
    </a>
  );

  return (
    <form
      // a new view (a chip, Previous, the back button) starts the fields from the address again
      key={bookingsHref(base, filter)}
      ref={form}
      className="bf"
      data-more={more || undefined}
      method="get"
      action={base}
      role="search"
      aria-label="Find bookings"
      onSubmit={(event) => {
        // the same view, without the empty fields in the address
        event.preventDefault();
        const d = new FormData(event.currentTarget);
        const text = (k: string) => String(d.get(k) ?? '').trim();
        router.push(
          bookingsHref(base, {
            q: text('q'),
            date: text('date'),
            status: text('status') as BookingFilterValues['status'],
            channel: text('channel') as BookingFilterValues['channel'],
            route: Number(text('route')) || '',
            bus: Number(text('bus')) || '',
          }),
        );
      }}
    >
      <div className="bf-row">
        <nav className="sf-chips" aria-label="Travel day">
          {chip('', 'Any day')}
          {chip(today, 'Today')}
          {chip(tomorrow, 'Tomorrow')}
        </nav>
        <label className="sr-only" htmlFor="bf-date">
          Travel date
        </label>
        <input id="bf-date" name="date" type="date" className="st-input bf-date" defaultValue={filter.date}
          onChange={(e) => {
            // only a whole date: typing a year digit by digit must not send half a date
            if (e.target.value === '' || /^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) go();
          }}
        />
        <div className="sf-search bf-search">
          <span className="sf-search__icon">
            <SearchIcon />
          </span>
          <label className="sr-only" htmlFor="bf-q">
            Code, phone or name
          </label>
          <input id="bf-q" name="q" type="search" className="st-input sf-search__input" placeholder="Code, phone or name" defaultValue={filter.q} maxLength={60} autoComplete="off" />
        </div>
        <button type="button" className="st-btn st-btn--secondary st-btn--md bf-toggle" aria-expanded={more} aria-controls="bf-picks" onClick={() => setMore(!more)}>
          <span className="st-btn__label">Filters</span>
          {active > 0 ? (
            <span className="sf-chip__count">
              {active}
              <span className="sr-only"> set</span>
            </span>
          ) : null}
        </button>
      </div>
      <div className="bf-row bf-row--picks" id="bf-picks">
        <label className="sr-only" htmlFor="bf-status">
          Status
        </label>
        <select id="bf-status" name="status" className="st-select" defaultValue={filter.status} onChange={go}>
          <option value="">Any status</option>
          {BOOKING_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_WORDS[s]}
            </option>
          ))}
        </select>
        {showChannel ? (
          <>
            <label className="sr-only" htmlFor="bf-channel">
              Sold by
            </label>
            <select id="bf-channel" name="channel" className="st-select" defaultValue={filter.channel} onChange={go}>
              <option value="">Sold by anyone</option>
              <option value="admin">Admin</option>
              <option value="team">Ticket team</option>
              <option value="conductor">Conductor</option>
            </select>
          </>
        ) : null}
        <label className="sr-only" htmlFor="bf-route">
          Route
        </label>
        <select id="bf-route" name="route" className="st-select" defaultValue={filter.route} onChange={go}>
          <option value="">Every route</option>
          {routes.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
        <label className="sr-only" htmlFor="bf-bus">
          Bus
        </label>
        <select id="bf-bus" name="bus" className="st-select" defaultValue={filter.bus} onChange={go}>
          <option value="">Every bus</option>
          {buses.map((b) => (
            <option key={b.id} value={b.id}>
              {b.code}
            </option>
          ))}
        </select>
        <button type="submit" className="st-btn st-btn--secondary st-btn--md">
          <span className="st-btn__label">Search</span>
        </button>
      </div>
    </form>
  );
}
