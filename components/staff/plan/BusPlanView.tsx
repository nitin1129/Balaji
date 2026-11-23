import Link from 'next/link';
import { AlertIcon, ChevronRightIcon, PlusIcon, TripIcon } from '@/components/icons';
import { addDays } from '@/lib/domain/documents';
import { MIN_TURNAROUND_MIN, daySegments, nextDeparture, type ContinuityProblem, type DaySegment } from '@/lib/domain/plan';
import { formatDuration } from '@/lib/domain/routes';
import { formatClock } from '@/lib/domain/schedule';
import { formatIstDate, formatIstTime, initials, istDateKey } from '@/lib/format';
import type { PlanTrip } from '@/lib/server/trips';
import Badge from '../Badge';
import Button from '../Button';
import TimelineScroller from './TimelineScroller';

/* A bus's week as the owner plans it: a strip of the seven days (Monday first, today marked), a
   timeline of every day on one hour axis with each trip as a bar from where it leaves to where it
   arrives, and the picked day read out trip by trip with what doesn't follow on (a trip leaving
   from another city than where the bus ended up, or too short a turnaround). After the day's last
   trip, "Next trip from <city>" opens the one-trip form filled in. Phones see one day at a time:
   the strip picks it, and only the timeline scrolls sideways, inside its card. */

export type PlanDay = {
  key: string;
  isToday: boolean;
  /** The trips leaving that day. */
  trips: PlanTrip[];
  /** What the timeline draws: those trips, and the end of a night trip from the day before. */
  segments: DaySegment<PlanTrip>[];
  warnings: number;
};

const HOURS = [0, 3, 6, 9, 12, 15, 18, 21];

/** A YYYY-MM-DD India day as a Date at noon there, for the date formatters. */
const noonOf = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 6, 30));
};
const dayParts = (key: string) => {
  const [weekday, rest] = formatIstDate(noonOf(key)).split(', ');
  const [day, month] = (rest ?? '').split(' ');
  return { weekday, day, month };
};
export const dayWords = (key: string) => formatIstDate(noonOf(key));
const hourLabel = (h: number) => (h === 0 ? '12 AM' : h < 12 ? `${h} AM` : h === 12 ? '12 PM' : `${h - 12} PM`);

/** "RK": who works a trip, by initials, for the bars. */
const crewInitials = (t: PlanTrip) => [t.driver, t.conductor].filter(Boolean).map((p) => initials(p!.name));

function tripState(t: PlanTrip, problem?: ContinuityProblem): 'cancelled' | 'past' | 'warn' | 'live' {
  if (t.status === 'cancelled') return 'cancelled';
  if (t.isPast) return 'past';
  if (problem) return 'warn';
  return 'live';
}

/* ---------- the week strip ---------- */

export function WeekStrip({
  days,
  selected,
  hrefFor,
  prevHref,
  nextHref,
  todayHref,
  label,
}: {
  days: { key: string; isToday: boolean; count: number; warnings: number }[];
  selected?: string;
  hrefFor: (key: string) => string;
  prevHref?: string;
  nextHref?: string;
  todayHref?: string;
  label: string;
}) {
  return (
    <nav className="pl-week" aria-label={label}>
      {prevHref ? (
        <Link className="pl-week__step" href={prevHref} scroll={false}>
          <ChevronRightIcon className="pl-flip" />
          <span className="sr-only">Previous week</span>
        </Link>
      ) : null}
      <ol className="pl-week__days">
        {days.map((d) => {
          const p = dayParts(d.key);
          const here = d.key === selected;
          return (
            <li key={d.key}>
              <Link
                className="pl-day"
                href={hrefFor(d.key)}
                scroll={false}
                aria-current={here ? 'date' : undefined}
                data-today={d.isToday || undefined}
                data-empty={d.count === 0 || undefined}
              >
                <span className="pl-day__weekday">{p.weekday}</span>
                <span className="pl-day__num">{p.day}</span>
                <span className="pl-day__meta" aria-hidden="true">
                  {d.warnings > 0 ? <AlertIcon className="pl-day__warn" /> : null}
                  {d.count > 0 ? <span className="pl-day__n">{d.count}</span> : null}
                  <span className="pl-day__word">{d.count === 0 ? 'No trips' : d.count === 1 ? 'trip' : 'trips'}</span>
                </span>
                <span className="sr-only">
                  {`${d.isToday ? ', today' : ''}, ${dayWords(d.key)}, ${d.count === 0 ? 'no trips' : `${d.count} ${d.count === 1 ? 'trip' : 'trips'}`}`}
                  {d.warnings > 0 ? `, ${d.warnings} to check` : ''}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
      {nextHref ? (
        <Link className="pl-week__step" href={nextHref} scroll={false}>
          <ChevronRightIcon />
          <span className="sr-only">Next week</span>
        </Link>
      ) : null}
      {todayHref ? (
        <Link className="st-link pl-week__today" href={todayHref} scroll={false}>
          This week
        </Link>
      ) : null}
    </nav>
  );
}

/* ---------- the timeline ---------- */

export function WeekTimeline({
  days,
  selected,
  problems,
  hrefFor,
  nowMin,
}: {
  days: PlanDay[];
  selected: string;
  problems: Map<number, ContinuityProblem>;
  hrefFor: (key: string, tripId?: number) => string;
  /** Minutes past midnight now, for the line on today. */
  nowMin: number;
}) {
  const first = days.find((d) => d.key === selected)?.segments[0]?.startMin ?? days.flatMap((d) => d.segments.map((s) => s.startMin)).sort((a, b) => a - b)[0] ?? 360;
  return (
    <section className="st-panel pl-tl" aria-labelledby="pl-tl-title">
      <div className="st-panel__head">
        <h2 className="st-panel__title" id="pl-tl-title">
          The week
        </h2>
        <p className="st-panel__meta pl-tl__legend" aria-hidden="true">
          <span className="pl-key" data-state="live">To come</span>
          <span className="pl-key" data-state="warn">Check</span>
          <span className="pl-key" data-state="past">Left</span>
          <span className="pl-key" data-state="cancelled">Cancelled</span>
        </p>
      </div>
      <TimelineScroller startMin={first} label="The week’s trips on a 24 hour line. Scrolls sideways.">
        <div className="pl-grid">
          <div className="pl-axis" aria-hidden="true">
            <span className="pl-axis__corner" />
            <div className="pl-axis__hours">
              {HOURS.map((h) => (
                <span key={h} style={{ left: `${(h / 24) * 100}%` }}>
                  {hourLabel(h)}
                </span>
              ))}
            </div>
          </div>
          {days.map((d) => {
            const p = dayParts(d.key);
            return (
              <div className="pl-row" key={d.key} data-selected={d.key === selected || undefined} data-today={d.isToday || undefined}>
                <Link className="pl-row__day" href={hrefFor(d.key)} scroll={false} aria-current={d.key === selected ? 'date' : undefined}>
                  <span className="pl-row__weekday">{p.weekday}</span>
                  <span className="pl-row__num">{p.day}</span>
                </Link>
                <div className="pl-lane">
                  {d.isToday ? <span className="pl-now" style={{ left: `${(nowMin / 1440) * 100}%` }} aria-hidden="true" /> : null}
                  {d.segments.length === 0 ? <span className="pl-lane__empty">No trips</span> : null}
                  {d.segments.map((s) => {
                    const t = s.trip;
                    const state = tripState(t, problems.get(t.id));
                    const who = crewInitials(t);
                    return (
                      <Link
                        key={`${t.id}-${d.key}`}
                        className="pl-bar"
                        data-state={state}
                        data-cut-start={s.fromYesterday || undefined}
                        data-cut-end={s.intoTomorrow || undefined}
                        // a night trip's morning part opens the day it left, where it is listed
                        href={hrefFor(s.fromYesterday ? istDateKey(t.departAt) : d.key, t.id)}
                        scroll={false}
                        style={{ left: `${(s.startMin / 1440) * 100}%`, width: `${((s.endMin - s.startMin) / 1440) * 100}%` }}
                        title={`${t.routeName}, ${formatIstTime(t.departAt)} to ${formatIstTime(t.arriveAt)}`}
                      >
                        <span className="pl-bar__route">
                          {state === 'warn' ? <AlertIcon /> : null}
                          {t.fromCity} to {t.toCity}
                        </span>
                        <span className="pl-bar__meta">
                          <span className="pl-bar__time">
                            {formatIstTime(t.departAt)} to {formatIstTime(t.arriveAt)}
                          </span>
                          {who.length ? (
                            <span className="pl-bar__crew" aria-hidden="true">
                              {who.join(' ')}
                            </span>
                          ) : null}
                        </span>
                        <span className="sr-only">
                          {`, ${s.fromYesterday ? `left ${dayWordsOf(t.departAt)}, ` : ''}${dayWords(d.key)}`}
                          {t.driver ? `, driver ${t.driver.name}` : ''}
                          {t.conductor ? `, conductor ${t.conductor.name}` : ''}
                          {state === 'cancelled' ? ', cancelled' : state === 'past' ? ', has left' : state === 'warn' ? ', check the plan' : ''}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </TimelineScroller>
    </section>
  );
}

/* ---------- the picked day, trip by trip ---------- */

export function DayPlan({
  day,
  busId,
  busCode,
  startsIn,
  problems,
  now,
}: {
  day: PlanDay;
  busId: number;
  busCode: string;
  /** The last trip before this day (where the bus starts from), if any. */
  startsIn: PlanTrip | null;
  problems: Map<number, ContinuityProblem>;
  now: Date;
}) {
  const live = day.trips.filter((t) => t.status !== 'cancelled');
  const last = live[live.length - 1] ?? null;
  // where the next trip leaves from, and the earliest it can go
  const endsIn = last ?? startsIn;
  // not before 6 AM on the day picked, and never in the past
  const morning = noonOf(day.key).getTime() - 6 * 3_600_000 - MIN_TURNAROUND_MIN * 60_000;
  const after = endsIn ? new Date(Math.max(endsIn.arriveAt.getTime(), morning, now.getTime())) : null;
  const next = after ? nextDeparture(after) : null;
  const crew = last ?? startsIn;
  const nextHref = (city: string | null) => {
    const q = new URLSearchParams({ bus: String(busId), date: next && next.istDate >= day.key ? next.istDate : day.key });
    if (next) q.set('time', next.departTime);
    if (city) q.set('from', city);
    if (crew?.driver) q.set('driver', String(crew.driver.id));
    if (crew?.conductor) q.set('conductor', String(crew.conductor.id));
    if (crew?.cleaner) q.set('cleaner', String(crew.cleaner.id));
    return `/admin/trips/new?${q.toString()}`;
  };
  const isPastDay = day.key < istDateKey(now);

  return (
    <section className="st-panel pl-dayplan" aria-labelledby="pl-day-title" id="pl-day">
      <div className="st-panel__head">
        <h2 className="st-panel__title" id="pl-day-title">
          {day.isToday ? `Today, ${dayWords(day.key)}` : dayWords(day.key)}
        </h2>
        <Link className="st-link pl-dayplan__all" href={`/admin/trips?date=${day.key}&bus=${busId}`}>
          On the Trips page
        </Link>
      </div>

      <ol className="pl-steps">
        <li className="pl-start">
          <span className="pl-start__dot" aria-hidden="true" />
          <p>
            {startsIn ? (
              <>
                Starts the day in <strong>{startsIn.toCity}</strong>
                <span className="pl-muted">
                  {' '}
                  (after {startsIn.routeName}, in at {formatIstTime(startsIn.arriveAt)}
                  {dayWordsOf(startsIn.arriveAt) !== dayWords(day.key) ? ` on ${dayWordsOf(startsIn.arriveAt)}` : ''})
                </span>
              </>
            ) : (
              <>No trips before this day, so {busCode} can start anywhere.</>
            )}
          </p>
        </li>

        {day.trips.length === 0 ? (
          <li className="pl-empty">
            <p>
              <TripIcon />
              No trips on this day.
            </p>
          </li>
        ) : null}

        {day.trips.map((t) => {
          const problem = problems.get(t.id);
          const state = tripState(t, problem);
          return (
            <li key={t.id} className="pl-step" id={`pl-trip-${t.id}`} data-state={state}>
              {problem ? (
                <p className="pl-warn" role="note">
                  <AlertIcon />
                  <span>
                    {problem.message}.
                    {problem.kind === 'elsewhere' ? ' The bus would need to get there empty first.' : ` Allow at least ${MIN_TURNAROUND_MIN} min.`}
                  </span>
                </p>
              ) : null}
              <div className="pl-trip">
                <div className="pl-trip__when">
                  <span className="pl-trip__clock">{formatIstTime(t.departAt)}</span>
                  <span className="pl-trip__arrive">
                    {formatIstTime(t.arriveAt)}
                    {dayWordsOf(t.arriveAt) !== dayWords(day.key) ? <span className="pl-muted"> next day</span> : null}
                  </span>
                </div>
                <span className="pl-trip__dot" aria-hidden="true" />
                <div className="pl-trip__what">
                  <p className="pl-trip__route">
                    <Link className="pl-trip__name" href={`/admin/routes/${t.routeId}`}>
                      {t.routeName}
                    </Link>
                    {state === 'cancelled' ? <Badge tone="neutral">Cancelled</Badge> : state === 'past' ? <Badge tone="neutral">Left</Badge> : null}
                    {t.scheduleId === null ? <Badge tone="plain">One trip</Badge> : null}
                  </p>
                  <p className="pl-trip__line">
                    {t.fromCity}, {t.fromPoint} <span className="pl-muted">to</span> {t.toCity}, {t.toPoint}
                    <span className="pl-muted">, {formatDuration(Math.round((t.arriveAt.getTime() - t.departAt.getTime()) / 60_000))}</span>
                  </p>
                </div>
                <dl className="pl-trip__crew">
                  <div>
                    <dt>Driver</dt>
                    <dd className={t.driver ? undefined : 'is-blank'}>{t.driver?.name ?? 'Not set'}</dd>
                  </div>
                  <div>
                    <dt>Conductor</dt>
                    <dd className={t.conductor ? undefined : 'is-blank'}>{t.conductor?.name ?? 'Not set'}</dd>
                  </div>
                </dl>
              </div>
            </li>
          );
        })}

        {!isPastDay ? (
          <li className="pl-next">
            <span className="pl-start__dot" aria-hidden="true" />
            <div className="pl-next__body">
              {endsIn ? (
                <p>
                  {last ? 'Ends the day in ' : 'Still in '}
                  <strong>{endsIn.toCity}</strong>
                  {last ? (
                    <span className="pl-muted">
                      , in at {formatIstTime(last.arriveAt)}
                      {istDateKey(last.arriveAt) !== day.key ? ' next day' : ''}
                    </span>
                  ) : null}
                  {next ? (
                    <span className="pl-muted">
                      . Free to leave from {formatClock(next.departTime)}
                      {next.istDate !== day.key ? ` on ${dayWords(next.istDate)}` : ''}.
                    </span>
                  ) : null}
                </p>
              ) : null}
              <Button href={nextHref(endsIn?.toCity ?? null)} icon={PlusIcon} variant={day.trips.length === 0 ? 'primary' : 'secondary'}>
                {endsIn ? `Next trip from ${endsIn.toCity}` : 'Add a trip'}
              </Button>
            </div>
          </li>
        ) : null}
      </ol>
    </section>
  );
}

const dayWordsOf = (at: Date) => formatIstDate(at);

/** Build the seven days of a week from a plan: the trips leaving each day and what the timeline draws. */
export function planDays(monday: string, trips: PlanTrip[], before: PlanTrip | null, today: string, problems: Map<number, ContinuityProblem>): PlanDay[] {
  const all = before ? [before, ...trips] : trips;
  return Array.from({ length: 7 }, (_, i) => {
    const key = addDays(monday, i);
    const leaving = trips.filter((t) => istDateKey(t.departAt) === key);
    return {
      key,
      isToday: key === today,
      trips: leaving,
      segments: daySegments(all, key),
      warnings: leaving.filter((t) => problems.has(t.id) && t.status !== 'cancelled' && !t.isPast).length,
    };
  });
}
