import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import BookingFooter from '@/components/booking/BookingFooter';
import BookingHeader from '@/components/booking/BookingHeader';
import DateStrip from '@/components/booking/DateStrip';
import KeepLink from '@/components/booking/KeepLink';
import ModifySearch from '@/components/booking/ModifySearch';
import NoticeBanner from '@/components/booking/NoticeBanner';
import { toListed } from '@/components/booking/ResultCard';
import ResultsView from '@/components/booking/ResultsView';
import { dayLabel } from '@/components/booking/days';
import { BusIcon, SwapIcon } from '@/components/booking/icons';
import { addDays } from '@/lib/domain/documents';
import { tidyCity } from '@/lib/domain/routes';
import { filtersFromParams, filtersToParams } from '@/lib/domain/search-filters';
import { istDateKey } from '@/lib/format';
import { currentUser } from '@/lib/server/guard';
import { isDateKey } from '@/lib/server/schedules';
import { listCities, searchTrips } from '@/lib/server/search';
import { getPublicSettings } from '@/lib/server/settings';

type Params = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

/** The search as asked: cities tidied, and a missing, bad or past date taken as today. */
function readSearch(sp: Params, today: string) {
  const from = tidyCity(one(sp.from).slice(0, 80));
  const to = tidyCity(one(sp.to).slice(0, 80));
  const asked = one(sp.date);
  const date = isDateKey(asked) && asked >= today ? asked : today;
  return { from, to, date };
}

function toParams(sp: Params): URLSearchParams {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) for (const value of Array.isArray(v) ? v : v === undefined ? [] : [v]) p.append(k, value);
  return p;
}

/** A search's address, with filters and sort to carry along (if any). */
function searchHref(from: string, to: string, date: string, carry?: URLSearchParams): string {
  const p = new URLSearchParams({ from, to, date });
  carry?.forEach((value, key) => p.append(key, value));
  return `/search?${p}`;
}

// results change by the hour and the date: not for search engines' index, but their links may be followed
const ROBOTS = { index: false, follow: true } as const;

export async function generateMetadata({ searchParams }: { searchParams: Promise<Params> }): Promise<Metadata> {
  const { from, to, date } = readSearch(await searchParams, istDateKey(new Date()));
  if (!from || !to) return { title: 'Search buses · Bus Radio', robots: ROBOTS };
  return {
    title: `${from} to ${to} buses, ${dayLabel(date)} · Bus Radio`,
    robots: ROBOTS,
    description: `Our buses from ${from} to ${to} on ${dayLabel(date)}: times, free seats and fares.`,
  };
}

/** The bus list for one search: /search?from=Chennai&to=Madurai&date=2026-11-25 (filters may follow). */
export default async function SearchPage({ searchParams }: { searchParams: Promise<Params> }) {
  const sp = await searchParams;
  const now = new Date();
  const today = istDateKey(now);
  const { from, to, date } = readSearch(sp, today);
  if (!from && !to) redirect('/book');

  const [me, cities, trips, site] = await Promise.all([currentUser(), listCities(), searchTrips({ from, to, istDate: date }, now), getPublicSettings()]);
  // seats are sold up to the admin's days ahead: a later date finds nothing and says why
  const lastDate = addDays(today, site.bookAheadDays);
  const tooFar = date > lastDate;
  const known = (city: string) => cities.some((c) => c.toLowerCase() === city.toLowerCase());
  const sameCity = from.toLowerCase() === to.toLowerCase();
  const unknown = [from, to].filter((c) => c && !known(c));
  // only when nothing runs this way: does a bus run the other way that day?
  const reverse = trips.length === 0 && !tooFar && !sameCity && unknown.length === 0 && from && to ? await searchTrips({ from: to, to: from, istDate: date }, now) : [];

  const tomorrow = addDays(date, 1);
  const { filters, sort } = filtersFromParams(toParams(sp));
  // the filters and sort the page was asked with; links to other dates keep them (KeepLink adds any
  // changed in the browser since)
  const carry = filtersToParams(filters, sort);
  const carryNoPoints = filtersToParams({ ...filters, boarding: [], drop: [] }, sort);
  const here = searchHref(from, to, date, carry);
  const searchKey = `${from}|${to}|${date}`;
  const problem = !from || !to || sameCity || unknown.length > 0;

  return (
    <div className="bk bk--search">
      <div className="bk-night bk-night--short">
        <BookingHeader me={me} here={here} back={{ href: '/book', label: 'Booking' }} />
        <div className="bk-sr__top">
          {/* keyed by the search, so a new search made in place (Change) starts each part afresh */}
          <ModifySearch
            key={searchKey}
            from={from}
            to={to}
            dayText={dayLabel(date)}
            countText={problem ? null : trips.length ? `${trips.length} ${trips.length === 1 ? 'bus' : 'buses'}` : 'No buses'}
            today={today}
            cities={cities}
            date={date}
            lastDate={lastDate}
            startOpen={problem || tooFar}
          />
        </div>
      </div>

      <main className="bk-sr">
        <NoticeBanner settings={site} className="bk-notice--search" />
        {!problem ? <DateStrip from={from} to={to} date={date} today={today} carry={carry.toString()} lastDate={lastDate} /> : null}

        {problem ? (
          <section className="bk-none" aria-labelledby="bk-none-title">
            <span className="bk-none__icon" aria-hidden="true">
              <BusIcon />
            </span>
            {!from || !to ? (
              <>
                <h2 className="bk-none__title" id="bk-none-title">
                  Tell us both ends of your trip
                </h2>
                <p className="bk-none__text">Fill in From and To above, then search.</p>
              </>
            ) : sameCity ? (
              <>
                <h2 className="bk-none__title" id="bk-none-title">
                  From and To are both {from}
                </h2>
                <p className="bk-none__text">Change one of them above to see our buses.</p>
              </>
            ) : (
              <>
                <h2 className="bk-none__title" id="bk-none-title">
                  Our buses do not stop at {unknown.join(' or ')} yet
                </h2>
                <p className="bk-none__text">
                  {cities.length ? `We stop at ${cities.slice(0, -1).join(', ')}${cities.length > 1 ? ' and ' : ''}${cities[cities.length - 1]}.` : 'No routes are open for booking yet.'}
                </p>
              </>
            )}
          </section>
        ) : tooFar ? (
          <section className="bk-none" aria-labelledby="bk-none-title">
            <span className="bk-none__icon" aria-hidden="true">
              <BusIcon />
            </span>
            <h2 className="bk-none__title" id="bk-none-title">
              {dayLabel(date)} is not on sale yet
            </h2>
            <p className="bk-none__text">
              We sell seats up to {site.bookAheadDays} days ahead, so up to {dayLabel(lastDate)}. Pick a date up to then.
            </p>
            <div className="bk-none__acts">
              <KeepLink className="bk-btn" href={searchHref(from, to, lastDate, carry)}>
                See {dayLabel(lastDate)}
              </KeepLink>
            </div>
          </section>
        ) : trips.length === 0 ? (
          <section className="bk-none" aria-labelledby="bk-none-title">
            <span className="bk-none__icon" aria-hidden="true">
              <BusIcon />
            </span>
            <h2 className="bk-none__title" id="bk-none-title">
              No buses from {from} to {to} on {dayLabel(date)}
            </h2>
            <p className="bk-none__text">
              {reverse.length
                ? `Our buses run from ${to} to ${from} that day. Did you mean that way?`
                : date === today
                  ? 'Today’s buses may have left already, or none run this way today.'
                  : 'None of our buses run this way on that day.'}
            </p>
            <div className="bk-none__acts">
              {reverse.length ? (
                <KeepLink className="bk-btn" href={searchHref(to, from, date, carryNoPoints)} points={false}>
                  <SwapIcon />
                  {to} to {from}
                </KeepLink>
              ) : null}
              <KeepLink className={reverse.length ? 'bk-btn bk-btn--line' : 'bk-btn'} href={searchHref(from, to, tomorrow, carry)}>
                Try tomorrow, {dayLabel(tomorrow)}
              </KeepLink>
            </div>
          </section>
        ) : (
          <ResultsView key={searchKey} trips={trips.map(toListed)} base={{ from, to, date }} initial={{ filters, sort }} />
        )}
      </main>

      <BookingFooter me={me} />
    </div>
  );
}
