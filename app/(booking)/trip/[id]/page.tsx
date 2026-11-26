import type { Metadata } from 'next';
import Image from 'next/image';
import { cache } from 'react';
import BusShape from '@/components/auth/BusShape';
import BookingFooter from '@/components/booking/BookingFooter';
import BookingHeader from '@/components/booking/BookingHeader';
import EnquiryForm, { type EnquiryWho } from '@/components/booking/EnquiryForm';
import TripFlow from '@/components/booking/TripFlow';
import TripHeader, { type TripHeading } from '@/components/booking/TripHeader';
import { AmenityIcon, BusIcon, EnquiryIcon, InfoIcon, LiveIcon, TicketIcon } from '@/components/booking/icons';
import { isStep, tripHref, type PickerSeat, type PointOption, type TripPart } from '@/components/booking/trip-types';
import { SEAT_CLASSES, type SeatClass } from '@/lib/domain/fares';
import { boardingDateKey } from '@/lib/domain/pricing';
import { formatDuration, tidyCity } from '@/lib/domain/routes';
import { canPick, midSentence, partlyNote, readSeatsParam, seatsNotice, tripTitle } from '@/lib/domain/seat-pick';
import { parseStopSeq, parseTripId } from '@/lib/domain/trip-params';
import { formatIstDate, formatIstTime, formatPhone, formatRupees, istDateKey } from '@/lib/format';
import { currentUser } from '@/lib/server/guard';
import { getTripSeatMap, TripMapError, type TripSeat, type TripSeatMap } from '@/lib/server/seatmap';
import { onSale, ruleParts } from '@/lib/domain/settings';
import { getPublicSettings } from '@/lib/server/settings';
import { getCustomerProfile } from '@/lib/server/users';
import { routingPreview } from '@/lib/server/customer';
import type { RoutingPreview } from '@/lib/domain/customer-stage';

/** The icons beside the "Good to know" lines, in turn. */
const RULE_ICONS = [EnquiryIcon, InfoIcon, TicketIcon, LiveIcon];

type Params = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

/** One load per request, shared by the title and the page. */
const load = cache(async (id: number, from: number, to: number): Promise<TripSeatMap | { problem: string }> => {
  try {
    return await getTripSeatMap(id, from, to);
  } catch (error) {
    if (error instanceof TripMapError) return { problem: error.message };
    throw error;
  }
});

function readParams(id: string, sp: Params) {
  return { id: parseTripId(id), from: parseStopSeq(one(sp.from)), to: parseStopSeq(one(sp.to)) };
}

export async function generateMetadata({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Params> }): Promise<Metadata> {
  const q = readParams((await params).id, await searchParams);
  const [map, site] = await Promise.all([load(q.id, q.from, q.to), getPublicSettings()]);
  // one trip's seats change by the minute and the trip goes: never in search engines' index, though
  // its links (back to search, the booking page) may be followed
  if ('problem' in map) return { title: 'This bus · Bus Radio', robots: { index: false, follow: true } };
  const from = map.stops.find((s) => s.seq === map.trip.fromSeq)!;
  const to = map.stops.find((s) => s.seq === map.trip.toSeq)!;
  return {
    // a date not on sale yet gets a neutral title: there are no seats to pick
    title: `${tripTitle(from.city, to.city, formatIstDate(map.trip.boardAt), onSale(map.trip.boardAt, new Date(), site.bookAheadDays))} · Bus Radio`,
    description: `${map.bus.name}, ${map.bus.typeLine}. Leaves ${from.point} at ${formatIstTime(map.trip.boardAt)}.`,
    robots: { index: false, follow: true },
  };
}

const KIND_WORDS: Record<SeatClass, string> = { seater: 'seater', sleeper_lower: 'lower sleeper', sleeper_upper: 'upper sleeper' };
const CLASS_LABEL: Record<SeatClass, string> = { seater: 'Seat', sleeper_lower: 'Lower berth', sleeper_upper: 'Upper berth' };

/** One seat for the customer's map: drawn state, price and the words a screen reader hears, all made here. */
function toPickerSeat(s: TripSeat, part: { fromSeq: number; toSeq: number }, nameOf: (seq: number) => string): PickerSeat {
  const price = s.farePaise !== null ? formatRupees(s.farePaise) : undefined;
  const note = s.state === 'partly' ? partlyNote({ freeFrom: s.freeFromSeq!, freeTo: s.freeToSeq! }, part, nameOf) : undefined;
  const status =
    s.state === 'free'
      ? 'free'
      : s.state === 'partly'
        ? `${midSentence(note!)}, conductor decides`
        : s.state === 'held'
          ? 'on hold'
          : s.state === 'quota'
            ? 'reserved'
            : 'booked';
  const words = [`Seat ${s.label}`, KIND_WORDS[s.seatClass], s.isDouble ? 'double berth' : '', canPick({ label: s.label, state: s.state }) ? (price ?? 'fare on request') : '', status];
  return {
    label: s.label,
    kind: s.kind,
    deck: s.deck,
    row: s.row,
    col: s.col,
    isDouble: s.isDouble,
    // quota seats are drawn as Reserved: never for sale here, and the key says so
    state: s.state,
    pick: s.state,
    classLabel: CLASS_LABEL[s.seatClass],
    farePaise: s.farePaise,
    price,
    note,
    blocked: !canPick({ label: s.label, state: s.state }),
    ariaLabel: words.filter(Boolean).join(', '),
  };
}

const cityKey = (c: string) => tidyCity(c).toLowerCase();

/** Days between two India dates. */
function daysBetween(a: Date, b: Date): number {
  return Math.round((Date.parse(`${istDateKey(b)}T00:00:00Z`) - Date.parse(`${istDateKey(a)}T00:00:00Z`)) / 86_400_000);
}

/** /trip/12?from=0&to=3: one bus's seats for one part of its route, then boarding and drop, then the enquiry. */
export default async function TripPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Params> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const q = readParams(id, sp);
  const [me, map, site] = await Promise.all([currentUser(), load(q.id, q.from, q.to), getPublicSettings()]);
  // seats are on sale up to the admin's days ahead, by the India day the passenger boards
  const tooFar = !('problem' in map) && !onSale(map.trip.boardAt, new Date(), site.bookAheadDays);

  if ('problem' in map || tooFar) {
    const here = `/trip/${encodeURIComponent(id)}`;
    return (
      <div className="bk bk--trip">
        <div className="bk-night bk-night--short">
          <BookingHeader me={me} here={here} back={{ href: '/book', label: 'Booking' }} />
        </div>
        <main className="bk-trip">
          <section className="bk-none" aria-labelledby="bk-none-title">
            <span className="bk-none__icon" aria-hidden="true">
              <BusIcon />
            </span>
            <h1 className="bk-none__title" id="bk-none-title">
              {'problem' in map ? map.problem : 'This date is not on sale yet'}
            </h1>
            <p className="bk-none__text">
              {'problem' in map
                ? 'Search again to see the buses that are running and their free seats.'
                : `We sell seats up to ${site.bookAheadDays} days ahead. Search again for a date up to then.`}
            </p>
            <div className="bk-none__acts">
              <a className="bk-btn" href="/book">
                Search buses
              </a>
            </div>
          </section>
        </main>
        <BookingFooter me={me} />
      </div>
    );
  }

  const { trip, bus, stops } = map;
  const from = stops.find((s) => s.seq === trip.fromSeq)!;
  const to = stops.find((s) => s.seq === trip.toSeq)!;
  // a stop by its city, or by its point when the customer's own city has more than one stop
  const ends = new Set([cityKey(from.city), cityKey(to.city)]);
  const twice = (city: string) => stops.filter((s) => cityKey(s.city) === cityKey(city)).length > 1;
  const nameOf = (seq: number) => {
    const s = stops.find((x) => x.seq === seq)!;
    return ends.has(cityKey(s.city)) && twice(s.city) ? s.point : s.city;
  };
  const seats = map.seats.map((s) => toPickerSeat(s, { fromSeq: trip.fromSeq, toSeq: trip.toSeq }, nameOf));

  const option = (s: (typeof stops)[number]): PointOption => ({ seq: s.seq, point: s.point, city: s.city, time: formatIstTime(s.at), day: formatIstDate(s.at) });
  const now = Date.now();
  // the bus's stops in the customer's two cities: boarding ones still ahead of the bus, before the drop
  const board = stops.filter((s) => cityKey(s.city) === cityKey(from.city) && s.seq < trip.toSeq && s.at.getTime() > now).map(option);
  const drop = stops.filter((s) => cityKey(s.city) === cityKey(to.city) && s.seq > trip.fromSeq).map(option);

  // the key's fares: each class that can still be asked for, at its price for this part
  const fares = SEAT_CLASSES.flatMap((cls) => {
    const seat = map.seats.find((s) => s.seatClass === cls && s.farePaise !== null && (s.state === 'free' || s.state === 'partly'));
    return seat ? [{ label: CLASS_LABEL[cls], price: formatRupees(seat.farePaise!) }] : [];
  });

  // the seats in the address: kept, or named in a note (taken since, or past the sixth)
  const fromAddress = readSeatsParam(one(sp.seats), seats.map((s) => ({ label: s.label, state: s.pick })), site.enquiryMaxSeats);
  const initialPicked = fromAddress.picked;
  const step = isStep(one(sp.step)) ? (one(sp.step) as 'seats' | 'points' | 'details') : 'seats';

  const part: TripPart = {
    tripId: trip.id,
    fromSeq: trip.fromSeq,
    toSeq: trip.toSeq,
    fromCity: from.city,
    toCity: to.city,
    surchargeNote: trip.surchargePercent > 0 ? `Fares include +${trip.surchargePercent}% ${trip.surchargeName ?? 'for your travel date'}.` : null,
  };
  const nextDay = daysBetween(trip.boardAt, trip.dropAt);
  const heading: TripHeading = {
    fromCity: from.city,
    toCity: to.city,
    day: formatIstDate(trip.boardAt),
    depart: formatIstTime(trip.boardAt),
    arrive: formatIstTime(trip.dropAt),
    arriveDay: nextDay > 0 ? formatIstDate(trip.dropAt) : null,
    nextDay,
    duration: formatDuration(trip.durationMin),
    fromPoint: from.point,
    toPoint: to.point,
    busName: bus.name,
    typeLine: bus.typeLine,
    departIso: trip.boardAt.toISOString(),
    arriveIso: trip.dropAt.toISOString(),
  };
  // step 3 starts from the account's own name, phone and email
  let who: EnquiryWho = null;
  let routing: RoutingPreview | null = null;
  if (me?.role === 'customer') {
    const [profile, preview] = await Promise.all([getCustomerProfile(me.id), routingPreview(trip.id, trip.fromSeq, trip.toSeq)]);
    routing = preview;
    who = { kind: 'customer', id: me.id, name: profile?.name ?? me.name, phone: profile?.phone ? formatPhone(profile.phone) : '', email: profile?.email ?? '' };
  } else if (me) {
    who = { kind: 'staff' };
  }
  const back = `/search?${new URLSearchParams({ from: from.city, to: to.city, date: boardingDateKey(trip.departAt, from.minutesFromStart) })}`;

  return (
    <div className="bk bk--trip">
      <div className="bk-night bk-night--short">
        <BookingHeader me={me} here={tripHref(part, initialPicked, step)} back={{ href: back, label: `${from.city} to ${to.city} buses` }} flow />
        <div className="bk-trip__top">
          <TripHeader h={heading} />
        </div>
      </div>

      <main className="bk-trip">
        <TripFlow
          part={part}
          seats={seats}
          decks={bus.decks}
          fares={fares}
          board={board}
          drop={drop}
          initialPicked={initialPicked}
          initialStep={step}
          startNotice={seatsNotice(fromAddress, site.enquiryMaxSeats)}
          maxSeats={site.enquiryMaxSeats}
          details={<EnquiryForm who={who} routing={routing} />}
        />

        <section className="bk-ta" aria-labelledby="bk-ta-title">
          <h2 className="bk-ta__title" id="bk-ta-title">
            About this bus
          </h2>
          <div className="bk-ta__grid">
            <div className="bk-ta__photos">
              {bus.photos.length ? (
                <ul className="bk-ta__strip" aria-label={`Photos of ${bus.name}`}>
                  {bus.photos.map((path, i) => (
                    <li key={path} className="bk-ta__shot">
                      <Image src={`/uploads/${path}`} alt={`${bus.name}, photo ${i + 1} of ${bus.photos.length}`} fill sizes="(max-width: 640px) 78vw, 320px" />
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="bk-ta__nophoto">
                  <svg className="bk-ta__art" viewBox="0 0 160 100" aria-hidden="true" focusable="false">
                    <circle cx="22" cy="18" r="1.2" />
                    <circle cx="58" cy="10" r="0.9" />
                    <circle cx="104" cy="20" r="1.1" />
                    <circle cx="140" cy="12" r="1.3" />
                    <line className="bk-ta__road" x1="0" y1="86" x2="160" y2="86" />
                    <g transform="translate(16 22)">
                      <BusShape />
                    </g>
                  </svg>
                  <p>Photos of {bus.name} are on the way.</p>
                </div>
              )}
            </div>

            <div className="bk-ta__facts">
              <h3 className="bk-ta__h">On board</h3>
              {bus.amenities.length ? (
                <ul className="bk-ta__amen">
                  {bus.amenities.map((a) => (
                    <li key={a}>
                      <AmenityIcon name={a} />
                      {a}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="bk-ta__muted">Our team can tell you what this bus has on board.</p>
              )}
              <p className="bk-ta__muted">
                {bus.typeLine}. Bus {bus.code.replace(/^bus_/, '')}, {trip.routeName}.
              </p>
            </div>
          </div>

          {site.tripRules.length ? (
            <>
              <h3 className="bk-ta__h bk-ta__h--rules">Good to know</h3>
              <ul className="bk-rules">
                {site.tripRules.map((line, i) => {
                  // the admin's lines (Settings, Booking site): the first sentence reads as the line's title
                  const { lead, rest } = ruleParts(line);
                  const Icon = RULE_ICONS[i % RULE_ICONS.length];
                  return (
                    <li key={i}>
                      <Icon />
                      <div>
                        {lead ? <strong>{lead}</strong> : null}
                        {lead && rest ? ' ' : null}
                        {rest}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : null}
        </section>
      </main>

      <BookingFooter me={me} />
    </div>
  );
}
