import Image from 'next/image';
import BusShape from '@/components/auth/BusShape';
import { seatsLeft } from '@/lib/domain/search-filters';
import { formatDuration } from '@/lib/domain/routes';
import { formatIstDate, formatIstTime, formatRupees, istDateKey } from '@/lib/format';
import type { TripResult } from '@/lib/server/search';
import { AmenityIcon, BerthIcon, ChevronIcon } from './icons';

const AMENITIES_SHOWN = 5;
const FEW = 5;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Days between two India dates ("2026-11-25" to "2026-11-26" is 1). */
function daysBetween(a: Date, b: Date): number {
  return Math.round((Date.parse(`${istDateKey(b)}T00:00:00Z`) - Date.parse(`${istDateKey(a)}T00:00:00Z`)) / 86_400_000);
}

/** A trip as the list draws it: the times already in words, worked out once on the server. */
export type ListedTrip = TripResult & {
  shown: { depart: string; arrive: string; arriveDay: string; nextDay: number; duration: string };
};

/** India-time labels for a trip, made on the server so the browser's own clock and locale never change them. */
export function toListed(trip: TripResult): ListedTrip {
  return {
    ...trip,
    shown: {
      depart: formatIstTime(trip.departAt),
      arrive: formatIstTime(trip.arriveAt),
      arriveDay: formatIstDate(trip.arriveAt),
      nextDay: daysBetween(trip.departAt, trip.arriveAt),
      duration: formatDuration(trip.durationMin),
    },
  };
}

/** The bus when it has no photo yet: our own bus, side on, under a night sky. */
function BusPlaceholder() {
  return (
    <svg className="bk-rc__art" viewBox="0 0 160 100" aria-hidden="true" focusable="false">
      <circle cx="22" cy="18" r="1.2" />
      <circle cx="58" cy="10" r="0.9" />
      <circle cx="104" cy="20" r="1.1" />
      <circle cx="140" cy="12" r="1.3" />
      <line className="bk-rc__road" x1="0" y1="86" x2="160" y2="86" />
      <g transform="translate(16 22)">
        <BusShape />
      </g>
    </svg>
  );
}

/**
 * One bus in the list, as a ticket: the bus, its times at the customer's two stops and what it
 * offers on the main part; the fare, seats left and View seats on the stub. Times are India time.
 */
export default function ResultCard({ trip, headingLevel = 3 }: { trip: ListedTrip; headingLevel?: 2 | 3 }) {
  const { bus, free, shown } = trip;
  const left = seatsLeft(trip);
  const berths = free.sleeper_lower + free.sleeper_upper;
  const nextDay = shown.nextDay;
  const href = `/trip/${trip.tripId}?from=${trip.fromSeq}&to=${trip.toSeq}`;
  const titleId = `trip-${trip.tripId}-title`;
  const H = headingLevel === 2 ? 'h2' : 'h3';
  const extra = bus.amenities.length - AMENITIES_SHOWN;

  return (
    <article className="bk-rc" aria-labelledby={titleId}>
      <div className="bk-rc__main">
        <div className="bk-rc__bus">
          <div className="bk-rc__photo">
            {bus.coverPath ? (
              <Image src={`/uploads/${bus.coverPath}`} alt="" fill sizes="(max-width: 640px) 96px, 132px" />
            ) : (
              <BusPlaceholder />
            )}
          </div>
          <div className="bk-rc__id">
            <H className="bk-rc__name" id={titleId}>
              {bus.name}
            </H>
            <p className="bk-rc__type">{bus.typeLine}</p>
          </div>
        </div>

        <div className="bk-rc__times">
          <p className="bk-rc__end">
            <span className="sr-only">Leaves </span>
            <time className="bk-rc__clock" dateTime={trip.departAt.toISOString()}>
              {shown.depart}
            </time>
            <span className="bk-rc__point">{trip.fromPoint}</span>
          </p>
          <p className="bk-rc__span">
            <span className="bk-rc__dur">{shown.duration}</span>
          </p>
          <p className="bk-rc__end bk-rc__end--to">
            <span className="sr-only">Reaches </span>
            <time className="bk-rc__clock" dateTime={trip.arriveAt.toISOString()}>
              {shown.arrive}
              {nextDay > 0 ? (
                <span className="bk-rc__plus" title={shown.arriveDay}>
                  <span aria-hidden="true">+{nextDay}</span>
                  <span className="sr-only">, {shown.arriveDay}</span>
                </span>
              ) : null}
            </time>
            <span className="bk-rc__point">{trip.toPoint}</span>
          </p>
        </div>

        {bus.amenities.length ? (
          <ul className="bk-rc__amen" aria-label="On board">
            {bus.amenities.slice(0, AMENITIES_SHOWN).map((a) => (
              <li key={a} title={a}>
                <AmenityIcon name={a} />
                <span className="sr-only">{a}</span>
              </li>
            ))}
            {extra > 0 ? (
              <li className="bk-rc__more" title={bus.amenities.slice(AMENITIES_SHOWN).join(', ')}>
                <span aria-hidden="true">+{extra}</span>
                <span className="sr-only">{bus.amenities.slice(AMENITIES_SHOWN).join(', ')}</span>
              </li>
            ) : null}
          </ul>
        ) : null}
      </div>

      <div className="bk-rc__stub">
        <p className="bk-rc__fare">
          {trip.fareFrom !== null ? (
            <>
              <span className="bk-rc__from">from</span>
              <span className="bk-rc__price">{formatRupees(trip.fareFrom)}</span>
              {trip.surchargePercent > 0 ? (
                <span className="bk-rc__sur">
                  Includes +{trip.surchargePercent}% {trip.surchargeName ?? 'for your travel date'}
                </span>
              ) : null}
            </>
          ) : (
            <span className="bk-rc__nofare">Fare on the seat map</span>
          )}
        </p>
        <div className="bk-rc__seats">
          <p className={`bk-rc__left${left === 0 ? ' bk-rc__left--full' : left <= FEW ? ' bk-rc__left--few' : ''}`}>
            {left === 0 ? 'No free seats' : left <= FEW ? `Only ${plural(left, 'seat')} left` : `${left} seats left`}
          </p>
          {left > 0 ? (
            <p className="bk-rc__mix">
              {[berths ? plural(berths, 'berth') : '', free.seater ? plural(free.seater, 'seat') : ''].filter(Boolean).join(', ')}
            </p>
          ) : (
            <p className="bk-rc__mix">{free.partly > 0 ? 'Some may be free for part of the way' : 'Full for this part'}</p>
          )}
          {free.singles > 0 ? (
            <p className="bk-rc__single">
              <BerthIcon />
              {plural(free.singles, 'single berth')}
            </p>
          ) : null}
        </div>
        <a className="bk-rc__go" href={href} aria-describedby={titleId}>
          View seats
          <ChevronIcon />
        </a>
      </div>
    </article>
  );
}
