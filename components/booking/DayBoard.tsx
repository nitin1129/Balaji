import { formatDuration } from '@/lib/domain/routes';
import { formatIstTime, formatRupees } from '@/lib/format';
import { dayBusHref, type DayBus } from '@/lib/server/customer';
import { ArrowIcon, ClockIcon, SeatIcon } from './icons';

/** "9:30 PM" -> ["9:30", "PM"]: the figures large, the half of the day small. */
function splitTime(d: Date): [string, string] {
  const t = formatIstTime(d);
  const m = /^(.*?)\s?([AP]M)$/.exec(t);
  return m ? [m[1], m[2]] : [t, ''];
}

function seatsWords(b: DayBus): { text: string; tone: 'ok' | 'low' | 'full' } {
  if (b.seatsLeft === 0)
    return {
      text: b.partly > 0 ? `Full, ${b.partly} part of the way` : 'Full',
      tone: 'full',
    };
  return {
    text: `${b.seatsLeft} ${b.seatsLeft === 1 ? 'seat' : 'seats'} left`,
    tone: b.seatsLeft <= 5 ? 'low' : 'ok',
  };
}

/**
 * One day's buses as a departures board: time, route, bus, seats left, fare from and View seats,
 * soonest first. `limit` shows the first few, the rest behind Show more; empty days say so plainly.
 */
export default function DayBoard({
  id,
  title,
  day,
  buses,
  empty,
  limit,
}: {
  id: string;
  title: string;
  /** "Wed, 26 Nov". */
  day: string;
  buses: DayBus[];
  empty: React.ReactNode;
  limit?: number;
}) {
  const shown = limit ? buses.slice(0, limit) : buses;
  const hidden = buses.length - shown.length;
  return (
    <section className="bk-board" id={id} aria-labelledby={`${id}-title`}>
      <header className="bk-board__head">
        <h2 className="bk-board__title" id={`${id}-title`}>
          {title}
        </h2>
        <p className="bk-board__day">
          {day}
          <span className="bk-board__count">{buses.length === 0 ? 'No buses' : `${buses.length} ${buses.length === 1 ? 'bus' : 'buses'}`}</span>
        </p>
      </header>

      {buses.length === 0 ? (
        <div className="bk-board__empty">{empty}</div>
      ) : (
        <ol className="bk-board__list">
          {shown.map((b) => (
            <Row key={b.tripId} b={b} />
          ))}
        </ol>
      )}

      {hidden > 0 ? (
        <details className="bk-board__rest">
          <summary className="bk-board__more">
            Show {hidden} more {hidden === 1 ? 'bus' : 'buses'}
            <ArrowIcon />
          </summary>
          <ol className="bk-board__list">
            {buses.slice(shown.length).map((b) => (
              <Row key={b.tripId} b={b} />
            ))}
          </ol>
        </details>
      ) : null}
    </section>
  );
}

function Row({ b }: { b: DayBus }) {
  const [hm, ampm] = splitTime(b.departAt);
  const seats = seatsWords(b);
  const href = dayBusHref(b);
  return (
    <li className="bk-dep">
      <p className="bk-dep__time">
        <time dateTime={b.departAt.toISOString()}>
          {hm}
          <span className="bk-dep__ampm">{ampm}</span>
        </time>
      </p>
      <div className="bk-dep__route">
        <p className="bk-dep__cities">
          {b.fromCity}
          <span className="bk-dep__line" aria-hidden="true" />
          <span className="bk-visually-hidden"> to </span>
          {b.toCity}
        </p>
        <p className="bk-dep__bus">
          {b.busName}, {b.typeLine}
        </p>
        <p className="bk-dep__from">
          <ClockIcon />
          From {b.fromPoint}, arrives {formatIstTime(b.arriveAt)} ({formatDuration(b.durationMin)})
        </p>
      </div>
      <p className="bk-dep__seats" data-tone={seats.tone}>
        <SeatIcon />
        {seats.text}
      </p>
      <p className="bk-dep__fare">
        {b.fareFromPaise !== null ? (
          <>
            <span className="bk-dep__fare-k">from</span> {formatRupees(b.fareFromPaise)}
          </>
        ) : (
          <span className="bk-dep__fare-k">Fare on request</span>
        )}
      </p>
      <a className="bk-dep__go" href={href} aria-label={`View seats, ${b.fromCity} to ${b.toCity} at ${formatIstTime(b.departAt)}`}>
        View seats
        <ArrowIcon />
      </a>
    </li>
  );
}
