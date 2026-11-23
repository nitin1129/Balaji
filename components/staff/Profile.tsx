import Link from 'next/link';
import BackLink from './BackLink';
import Badge from './Badge';
import EmptyState from './EmptyState';
import { ActivityIcon, CalendarIcon, type Icon } from '@/components/icons';
import { formatIstDate, formatIstDateTime, formatIstTime, formatTimeAgo, istDateKey } from '@/lib/format';
import type { ThingActivity } from '@/lib/server/overview';
import type { UpcomingTrip } from '@/lib/server/trips';

/* The view-first profile pages (a staff member, a driver or cleaner, a bus, a route).

   ProfileHero: the top, painted like the bus's livery: a cream band with the radio's red and gold
   stripe, the photo (or initials, or an icon) in a ticket-stub frame, the name in the radio's
   headline face, its kind and status, the page's actions, and three or four key figures as tear-off
   ticket stubs.

   ProfileBody: two columns on a wide screen. On the left the read-only cards (InfoCard, or
   EditCard where a card can turn into its own small form); on the right what is happening around
   it (upcoming trips, papers, the activity timeline). One column on phones, the left cards first. */

export type Stat = { label: string; value: React.ReactNode; icon: Icon; tone?: 'warn' | 'bad' };

export function ProfileHero({
  title,
  media,
  badges,
  meta,
  actions,
  stats = [],
}: {
  title: string;
  /** The photo, initials or an icon, shown in the ticket-stub frame. */
  media: React.ReactNode;
  badges?: React.ReactNode;
  /** One quiet line under the badges (a phone number, the route's ends). */
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  stats?: Stat[];
}) {
  return (
    <header className="pf-hero">
      <div className="pf-hero__band">
        <BackLink />
        <div className="pf-hero__id">
          <div className="pf-stub">{media}</div>
          <div className="pf-hero__name">
            <h1 className="st-page-head__title pf-hero__title">{title}</h1>
            {badges ? <div className="pf-hero__badges">{badges}</div> : null}
            {meta ? <p className="pf-hero__meta">{meta}</p> : null}
          </div>
          {actions ? <div className="pf-hero__actions">{actions}</div> : null}
        </div>
        <span className="pf-hero__stripe" aria-hidden="true" />
      </div>
      {stats.length > 0 ? (
        <dl className="pf-stats" data-count={stats.length}>
          {stats.map((s) => {
            const IconEl = s.icon;
            return (
              <div className="pf-stat" key={s.label} data-tone={s.tone}>
                <dt>
                  <IconEl />
                  {s.label}
                </dt>
                <dd>{s.value}</dd>
              </div>
            );
          })}
        </dl>
      ) : null}
    </header>
  );
}

export function ProfileBody({ main, side }: { main: React.ReactNode; side: React.ReactNode }) {
  return (
    <div className="pf-body">
      <div className="pf-col">{main}</div>
      <aside className="pf-side" aria-label="Around this profile">
        {side}
      </aside>
    </div>
  );
}

export type Row = { label: string; value: React.ReactNode; blank?: boolean; wide?: boolean };

/** Label and value rows: labels quiet, values in ink, figures tabular. */
export function InfoRows({ rows }: { rows: Row[] }) {
  return (
    <dl className="ic-rows">
      {rows.map((r) => (
        <div key={r.label} className={r.wide ? 'is-wide' : undefined}>
          <dt>{r.label}</dt>
          <dd className={r.blank ? 'is-blank' : undefined}>{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A read-only card on a profile: an icon, a title, maybe something on the right, then its body. */
export function InfoCard({
  id,
  icon: IconEl,
  title,
  meta,
  actions,
  children,
  className,
}: {
  id: string;
  icon: Icon;
  title: string;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`ic${className ? ` ${className}` : ''}`} id={id} aria-labelledby={`${id}-title`}>
      <div className="ic__head">
        <span className="ic__icon" aria-hidden="true">
          <IconEl />
        </span>
        <div className="ic__titles">
          <h2 className="ic__title" id={`${id}-title`}>
            {title}
          </h2>
          {meta ? <p className="ic__meta">{meta}</p> : null}
        </div>
        {actions ? <div className="ic__actions">{actions}</div> : null}
      </div>
      <div className="ic__body">{children}</div>
    </section>
  );
}

/* ---------- the right column ---------- */

/** The same thing done by the same person several times in a row reads once, with how many times. */
function runs(entries: ThingActivity[]): { entry: ThingActivity; times: number }[] {
  const out: { entry: ThingActivity; times: number }[] = [];
  for (const e of entries) {
    const last = out[out.length - 1];
    if (last && last.entry.who === e.who && last.entry.text === e.text) last.times += 1;
    else out.push({ entry: e, times: 1 });
  }
  return out;
}

/** What happened to it, newest first, from the activity log. */
export function Timeline({ entries, now, more }: { entries: ThingActivity[]; now: Date; more?: React.ReactNode }) {
  return (
    <InfoCard id="pf-activity" icon={ActivityIcon} title="Activity" meta={entries.length > 0 ? 'Newest first' : undefined}>
      {entries.length === 0 ? (
        <EmptyState compact title="Nothing logged yet">
          Every change made here is noted with who made it and when.
        </EmptyState>
      ) : (
        <ol className="tl">
          {runs(entries)
            .slice(0, 8)
            .map(({ entry: e, times }, i) => (
            <li className="tl__item" key={`${e.at.getTime()}-${i}`} data-kind={e.action.split('_')[0]}>
              <span className="tl__dot" aria-hidden="true" />
              <p className="tl__text">
                <span className="tl__who">{e.who}</span> {e.text}
                {times > 1 ? <span className="tl__times">{`, ${times} times`}</span> : null}
              </p>
              <time className="tl__when" dateTime={e.at.toISOString()} title={formatIstDateTime(e.at, now)}>
                {formatTimeAgo(e.at, now)}
              </time>
            </li>
          ))}
        </ol>
      )}
      {more}
    </InfoCard>
  );
}

/** The trips still to come for a bus or a person; a teaching empty state when there are none. */
export function UpcomingTrips({
  trips,
  now,
  show = 'bus',
  empty,
  emptyAction,
  more,
}: {
  trips: UpcomingTrip[];
  now: Date;
  /** What each row names besides the route: the bus (a person's trips) or the crew (a bus's). */
  show?: 'bus' | 'crew';
  empty: string;
  emptyAction?: React.ReactNode;
  more?: React.ReactNode;
}) {
  const today = istDateKey(now);
  const tomorrow = istDateKey(new Date(now.getTime() + 86_400_000));
  const dayWord = (d: Date) => {
    const key = istDateKey(d);
    return key === today ? 'Today' : key === tomorrow ? 'Tomorrow' : formatIstDate(d);
  };
  return (
    <InfoCard id="pf-trips" icon={CalendarIcon} title="Upcoming trips" meta={trips.length > 0 ? `Next ${trips.length === 1 ? 'trip' : `${trips.length} trips`}` : undefined}>
      {trips.length === 0 ? (
        <EmptyState compact title="No trips coming up" action={emptyAction}>
          {empty}
        </EmptyState>
      ) : (
        <ol className="ut">
          {trips.map((t) => (
            <li className="ut__item" key={t.id}>
              <Link className="ut__link" href={`/admin/trips?date=${istDateKey(t.departAt)}#trip-${t.id}`}>
                <span className="ut__when">
                  <span className="ut__day">{dayWord(t.departAt)}</span>
                  <span className="ut__time">{formatIstTime(t.departAt)}</span>
                </span>
                <span className="ut__what">
                  <span className="ut__route">
                    {t.fromCity || t.routeName}
                    <span className="ut__arrow" aria-hidden="true">
                      {' '}
                      to{' '}
                    </span>
                    <span className="sr-only"> to </span>
                    {t.toCity}
                  </span>
                  <span className="ut__sub">
                    {show === 'bus'
                      ? t.busCode
                      : [t.driver ? `Driver ${t.driver.name}` : 'No driver', t.conductor ? `conductor ${t.conductor.name}` : 'no conductor'].join(', ')}
                    {`, in at ${formatIstTime(t.arriveAt)}`}
                  </span>
                </span>
                {t.onTheWay ? <Badge tone="info">On the way</Badge> : null}
              </Link>
            </li>
          ))}
        </ol>
      )}
      {more}
    </InfoCard>
  );
}
