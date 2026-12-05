import type { Metadata } from 'next';
import { shareMetadata, siteUrls } from '@/lib/site-meta';
import BookingFooter from '@/components/booking/BookingFooter';
import BookingHeader from '@/components/booking/BookingHeader';
import DayBoard from '@/components/booking/DayBoard';
import { FIND_ID } from '@/components/booking/EnquiryCall';
import HeroArt from '@/components/booking/HeroArt';
import HowItWorks from '@/components/booking/HowItWorks';
import NextTripStrip from '@/components/booking/NextTripStrip';
import SearchShell from '@/components/booking/SearchShell';
import { dayLabel } from '@/components/booking/days';
import { ArrowIcon, BusIcon, ChatIcon, LiveIcon, PhoneIcon, PhoneQrIcon } from '@/components/booking/icons';
import NoticeBanner from '@/components/booking/NoticeBanner';
import { addDays } from '@/lib/domain/documents';
import { needHelp } from '@/lib/domain/settings';
import { formatRupees, istDateKey } from '@/lib/format';
import { busesOnDate, customerOverview, routeEnds, type DayBus } from '@/lib/server/customer';
import { currentUser } from '@/lib/server/guard';
import { listCities } from '@/lib/server/search';
import { getPublicSettings } from '@/lib/server/settings';

const BOOK_DESCRIPTION = 'See today’s and tomorrow’s buses, pick the seats you would like and send an enquiry. Pay by UPI and get your ticket on your phone.';

// the share preview's address is read on the server (APP_URL), so it is built per request
export function generateMetadata(): Metadata {
  const { app, radio } = siteUrls();
  return {
    title: 'Book a bus ticket · Bus Radio',
    description: BOOK_DESCRIPTION,
    // with the radio on its own address, the booking home is the main address itself
    ...shareMetadata({ title: 'Book a bus ticket on our buses', description: BOOK_DESCRIPTION, url: radio !== app ? `${app}/` : `${app}/book` }),
  };
}

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const STRIP_DAYS = 14;
const BOARD_LIMIT = 6;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

/** The date strip's label parts: "Sat", "29", "Nov". */
function dayParts(key: string) {
  const [weekday, rest] = dayLabel(key).split(', ');
  const [d, month] = rest.split(' ');
  return { weekday, d, month };
}

/** The routes to show as cards: each route's ends, with how many buses run today and tomorrow and the lowest fare. */
function popular(ends: Awaited<ReturnType<typeof routeEnds>>, days: DayBus[][]) {
  const seen = new Set<string>();
  const out: {
    from: string;
    to: string;
    today: number;
    tomorrow: number;
    farePaise: number | null;
  }[] = [];
  for (const r of ends) {
    const key = `${r.fromCity}|${r.toCity}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const on = (list: DayBus[]) => list.filter((b) => b.fromCity === r.fromCity && b.toCity === r.toCity);
    const today = on(days[0]);
    const tomorrow = on(days[1]);
    const fares = [...today, ...tomorrow].map((b) => b.fareFromPaise).filter((f): f is number => f !== null);
    out.push({
      from: r.fromCity,
      to: r.toCity,
      today: today.length,
      tomorrow: tomorrow.length,
      farePaise: fares.length ? Math.min(...fares) : null,
    });
  }
  return out.sort((a, b) => b.today + b.tomorrow - (a.today + a.tomorrow)).slice(0, 6);
}

/**
 * The booking section's front page: the search, then every bus today and tomorrow as departure
 * boards, a strip to browse any other date, the routes we run, how booking works, and who we are.
 * Signed in, the customer's next trip sits under the search.
 */
export default async function BookPage({ searchParams }: Props) {
  const sp = await searchParams;
  const now = new Date();
  const today = istDateKey(now);
  const tomorrow = addDays(today, 1);
  const [me, cities, site, ends] = await Promise.all([currentUser(), listCities(), getPublicSettings(), routeEnds()]);
  const lastDate = addDays(today, site.bookAheadDays);
  const asked = one(sp.date);
  const picked = /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked > tomorrow && asked <= lastDate ? asked : null;
  const teamAsk = one(sp.chat) === 'team';

  const [todayBuses, tomorrowBuses, pickedBuses, overview] = await Promise.all([
    busesOnDate(today, now),
    busesOnDate(tomorrow, now),
    picked ? busesOnDate(picked, now) : Promise.resolve([] as DayBus[]),
    me?.role === 'customer' ? customerOverview(me, now) : Promise.resolve(null),
  ]);
  const firstName = me?.name.trim().split(/\s+/)[0];
  const routesShown = popular(ends, [todayBuses, tomorrowBuses]);
  const help = needHelp(site);
  const strip = Array.from({ length: Math.min(STRIP_DAYS, site.bookAheadDays + 1) }, (_, i) => addDays(today, i));
  const searchFor = (from: string, to: string, date: string) => `/search?${new URLSearchParams({ from, to, date })}`;

  return (
    <div className="bk bk--book">
      <div className="bk-night">
        <BookingHeader me={me} here="/book" back={null} />
        <section className="bk-hero" aria-labelledby="bk-hero-title">
          <div className="bk-hero__text">
            {firstName && me?.role === 'customer' ? <p className="bk-hero__hello">Hello, {firstName}</p> : null}
            <h1 className="bk-hero__title" id="bk-hero-title">
              Book your seat on our buses
            </h1>
            <p className="bk-hero__sub">Search a route or pick a bus below. Send an enquiry and we call you, hold your seats and send the ticket to your phone.</p>
          </div>
          <HeroArt className="bk-hero__art" />
        </section>
      </div>

      <main className="bk-main bk-home">
        <div className="bk-search-slot" id={FIND_ID}>
          <NoticeBanner settings={site} className="bk-notice--book" />
          {teamAsk ? (
            <p className="bk-teamask" role="status">
              <ChatIcon />
              <span>
                <strong>To chat with our ticket team, start with your bus.</strong> Pick a bus and your seats, then on the last step press <em>Chat with our ticket team</em>. They
                reply in Chats.
              </span>
            </p>
          ) : null}
          <SearchShell today={today} lastDate={lastDate} cities={cities} />
        </div>

        {overview?.next ? <NextTripStrip next={overview.next} now={now} /> : null}

        <div className="bk-boards">
          <DayBoard
            id="today"
            title="Buses today"
            day={dayLabel(today)}
            buses={todayBuses}
            limit={BOARD_LIMIT}
            empty={
              <>
                <p>No more buses leave today.</p>
                <a className="bk-textlink" href="#tomorrow">
                  See tomorrow’s buses
                </a>
              </>
            }
          />
          <DayBoard
            id="tomorrow"
            title="Buses tomorrow"
            day={dayLabel(tomorrow)}
            buses={tomorrowBuses}
            limit={BOARD_LIMIT}
            empty={<p>No buses are scheduled for tomorrow yet. Try a later date below.</p>}
          />
        </div>

        <section className="bk-dates" id="by-date" aria-labelledby="bk-dates-title">
          <div className="bk-sechead">
            <h2 className="bk-h2" id="bk-dates-title">
              Buses by date
            </h2>
            <p className="bk-sechead__sub">Pick a day to see every bus on it. Seats are on sale up to {site.bookAheadDays} days ahead.</p>
          </div>
          <ul className="bk-dstrip">
            {strip.map((key) => {
              const p = dayParts(key);
              const href = key === today ? '#today' : key === tomorrow ? '#tomorrow' : `/book?date=${key}#by-date`;
              return (
                <li key={key}>
                  <a className="bk-dstrip__a" href={href} aria-current={key === picked ? 'date' : undefined}>
                    <span className="bk-dstrip__wd">{key === today ? 'Today' : key === tomorrow ? 'Tmrw' : p.weekday}</span>
                    <span className="bk-dstrip__d">{p.d}</span>
                    <span className="bk-dstrip__m">{p.month}</span>
                  </a>
                </li>
              );
            })}
          </ul>
          {picked ? (
            <DayBoard
              id="picked"
              title={`Buses on ${dayParts(picked).weekday} ${dayParts(picked).d} ${dayParts(picked).month}`}
              day={dayLabel(picked)}
              buses={pickedBuses}
              empty={<p>No buses are scheduled on this day yet. Try another date, or call us.</p>}
            />
          ) : (
            <p className="bk-dates__hint">Today’s and tomorrow’s buses are above.</p>
          )}
        </section>

        {routesShown.length ? (
          <section className="bk-routes" aria-labelledby="bk-routes-title">
            <div className="bk-sechead">
              <h2 className="bk-h2" id="bk-routes-title">
                Our routes
              </h2>
              <p className="bk-sechead__sub">Every route is run by our own buses and crew.</p>
            </div>
            <ul className="bk-routes__list">
              {routesShown.map((r) => (
                <li key={`${r.from}-${r.to}`}>
                  <a className="bk-route" href={searchFor(r.from, r.to, r.today ? today : tomorrow)}>
                    <span className="bk-route__ends">
                      <span className="bk-route__city">{r.from}</span>
                      <span className="bk-route__track" aria-hidden="true">
                        <span className="bk-route__bus">
                          <BusIcon />
                        </span>
                      </span>
                      <span className="bk-visually-hidden"> to </span>
                      <span className="bk-route__city bk-route__city--to">{r.to}</span>
                    </span>
                    <span className="bk-route__facts">
                      <span>{r.today ? `${r.today} today` : r.tomorrow ? `${r.tomorrow} tomorrow` : 'See dates'}</span>
                      {r.farePaise !== null ? <span className="bk-route__fare">from {formatRupees(r.farePaise)}</span> : null}
                    </span>
                    <span className="bk-route__go">
                      Search
                      <ArrowIcon />
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <HowItWorks />

        <section className="bk-about" aria-labelledby="bk-about-title">
          <div className="bk-about__who">
            <h2 className="bk-h2" id="bk-about-title">
              Who we are
            </h2>
            <p className="bk-about__text">
              {site.businessName || 'Bus Radio'} runs its own buses with its own conductors and staff. Every enquiry is handled by our ticket team or a travel agent who works with
              us, and every seat is checked with the bus before it is held for you.
            </p>
            {help?.phone ? (
              <a className="bk-about__call" href={help.phone.href}>
                <PhoneIcon />
                <span>
                  <span className="bk-about__call-k">Call our ticket team</span>
                  <span className="bk-about__call-v">{help.phone.text}</span>
                </span>
              </a>
            ) : null}
          </div>
          <ul className="bk-about__list">
            <li>
              <BusIcon />
              <div>
                <h3>Our own buses, our own crew</h3>
                <p>No resellers. The people who answer you work for us or with us.</p>
              </div>
            </li>
            <li>
              <LiveIcon />
              <div>
                <h3>Seats checked with the conductor</h3>
                <p>Seats are confirmed with the bus before they are held for you.</p>
              </div>
            </li>
            <li>
              <PhoneQrIcon />
              <div>
                <h3>Pay by UPI, ticket on your phone</h3>
                <p>No card details. Pay from the link we send and show the ticket when you board.</p>
              </div>
            </li>
          </ul>
        </section>
      </main>

      <BookingFooter me={me} />
    </div>
  );
}
