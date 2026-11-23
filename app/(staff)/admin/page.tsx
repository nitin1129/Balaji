import type { Metadata } from 'next';
import Image from 'next/image';
import Badge from '@/components/staff/Badge';
import Button from '@/components/staff/Button';
import DataTable from '@/components/staff/DataTable';
import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import { navHref, type NavKey } from '@/components/staff/nav';
import ExpiryBadge from '@/components/staff/crew/ExpiryBadge';
import { ActivityIcon, BusIcon, CheckIcon, CrewIcon, ImageIcon, ScheduleIcon } from '@/components/icons';
import { documentTitle, formatDateKey } from '@/lib/domain/documents';
import { formatIstDate, formatIstTime, formatTimeAgo, initials, istDateKey } from '@/lib/format';
import { listCrew } from '@/lib/server/crew';
import { documentsNeedingRenewal, type RenewalEntry } from '@/lib/server/crew-documents';
import { requireRole } from '@/lib/server/guard';
import {
  fleetList,
  getOverview,
  recentActivity,
  upcomingDepartures,
  type ActivityEntry,
  type Departure,
  type FleetBus,
  type Overview,
} from '@/lib/server/overview';

export const metadata: Metadata = { title: 'Overview · Bus Radio admin' };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/* ---------- Getting ready to sell ---------- */

type Step = { key: keyof Overview['setup']; title: string; text: string; page: NavKey; action: string };

const STEPS: Step[] = [
  { key: 'bus', title: 'Add a bus', text: 'Its code, name and photos.', page: 'buses', action: 'Add a bus' },
  { key: 'layout', title: 'Build its seat layout', text: 'Sleepers and seats placed as they sit in the bus.', page: 'buses', action: 'Build the layout' },
  { key: 'route', title: 'Add a route with stops', text: 'Cities and boarding points in order, with times.', page: 'routes', action: 'Add a route' },
  { key: 'fares', title: 'Set fares', text: 'A price for each part of the route, per seat type.', page: 'fares', action: 'Set fares' },
  { key: 'trips', title: 'Schedule trips', text: 'The days and departure time for each bus.', page: 'schedules', action: 'Schedule trips' },
];

function SetupChecklist({ setup, needConductors }: { setup: Overview['setup']; needConductors: boolean }) {
  const staffHref = navHref('admin', 'staff');
  const done = STEPS.filter((s) => setup[s.key]).length;
  if (done === STEPS.length) return null;
  const nextKey = STEPS.find((s) => !setup[s.key])?.key;

  return (
    <section className="st-panel ov-setup" aria-labelledby="ov-setup-title">
      <div className="st-panel__head">
        <div>
          <h2 className="st-panel__title" id="ov-setup-title">
            Getting ready to sell
          </h2>
          <p className="ov-setup__lede">Five steps before the first seat can be sold.</p>
        </div>
        <p className="ov-setup__count">
          <strong>{done}</strong> of {STEPS.length} done
        </p>
      </div>
      <ol className="ov-route">
        {STEPS.map((step, i) => {
          const isDone = setup[step.key];
          const isNext = step.key === nextKey;
          const href = navHref('admin', step.page);
          const state = isDone ? 'done' : isNext ? 'next' : 'todo';
          return (
            <li key={step.key} className={`ov-stop ov-stop--${state}`} aria-current={isNext ? 'step' : undefined}>
              <span className="ov-stop__mark" aria-hidden="true">
                {isDone ? <CheckIcon /> : <span className="ov-stop__num">{i + 1}</span>}
              </span>
              <div className="ov-stop__body">
                <h3 className="ov-stop__title">{step.title}</h3>
                <p className="ov-stop__text">{step.text}</p>
                <p className="ov-stop__status">
                  {isDone ? (
                    <span className="ov-stop__done">Done</span>
                  ) : href ? (
                    <Button href={href} variant={isNext ? 'primary' : 'secondary'} size="sm">
                      {step.action}
                    </Button>
                  ) : (
                    <span className="ov-stop__soon">Coming next</span>
                  )}
                  {!isDone ? <span className="sr-only">, not done yet</span> : null}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
      {needConductors && staffHref ? (
        <p className="ov-setup__also">
          Also{' '}
          <a className="st-link" href={`${staffHref}/new?role=conductor`}>
            add a conductor for each bus
          </a>
          , so passengers and agents have someone to call. It doesn’t hold up selling.
        </p>
      ) : null}
    </section>
  );
}

/* ---------- key figures ---------- */

function Figures({ o, now }: { o: Overview; now: Date }) {
  const weekEnd = new Date(now.getTime() + 7 * 86_400_000);
  const figures = [
    {
      label: 'Buses in service',
      value: o.busesInService,
      note: o.busesInService > 0 ? 'Marked in service and on sale once trips are set.' : 'None yet. A bus counts once it is in service.',
    },
    {
      label: 'Seats across the fleet',
      value: o.seats.total,
      note: o.seats.total > 0 ? `${plural(o.seats.sleepers, 'sleeper')}, ${plural(o.seats.seaters, 'seater')}` : 'No seat layouts on buses in service.',
    },
    {
      label: 'Routes',
      value: o.routes,
      note: o.routes > 0 ? 'Routes in use, each with its stops.' : 'None yet. Each route lists its stops in order.',
    },
    {
      label: 'Trips in the next 7 days',
      value: o.tripsNext7Days,
      note: `Scheduled departures up to ${formatIstDate(weekEnd)}.`,
    },
    {
      label: 'Staff',
      value: o.staff.conductors + o.staff.team,
      note:
        o.staff.conductors + o.staff.team === 0
          ? 'No conductors or ticket team yet.'
          : `${plural(o.staff.conductors, 'conductor')}, ${o.staff.team} on the ticket team${
              o.staff.conductors < o.busesInService ? '. Some buses have no conductor.' : '.'
            }`,
    },
  ];

  return (
    <section aria-label="Key figures">
      <dl className="ov-figs">
        {figures.map((f) => (
          <div className="ov-fig" key={f.label}>
            <dt className="ov-fig__label">{f.label}</dt>
            <dd className="ov-fig__value">{f.value.toLocaleString('en-IN')}</dd>
            <dd className="ov-fig__note">{f.note}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/* ---------- fleet ---------- */

function layoutSummary(bus: FleetBus): string {
  const sleepers = bus.sleepersLower + bus.sleepersUpper;
  const parts: string[] = [];
  if (sleepers > 0) parts.push(`${plural(sleepers, 'sleeper')} (${bus.sleepersLower} lower, ${bus.sleepersUpper} upper)`);
  if (bus.seaters > 0) parts.push(plural(bus.seaters, 'seat'));
  return parts.length ? parts.join(' + ') : 'No seat layout yet';
}

function busStatus(bus: FleetBus) {
  if (!bus.isActive) return <Badge tone="neutral">Out of service</Badge>;
  if (bus.sleepersLower + bus.sleepersUpper + bus.seaters === 0) return <Badge tone="warning">Needs a layout</Badge>;
  return <Badge tone="success">In service</Badge>;
}

function Fleet({ fleet }: { fleet: FleetBus[] }) {
  const busesHref = navHref('admin', 'buses');
  return (
    <section className="st-panel" aria-labelledby="ov-fleet-title">
      <div className="st-panel__head">
        <h2 className="st-panel__title" id="ov-fleet-title">
          Fleet
        </h2>
        {fleet.length > 0 ? <p className="st-panel__meta">{plural(fleet.length, 'bus', 'buses')}</p> : null}
      </div>
      {fleet.length === 0 ? (
        <EmptyState
          icon={BusIcon}
          title="No buses yet"
          action={busesHref ? <Button href={busesHref} variant="primary">Add a bus</Button> : null}
        >
          Each bus you add shows here with its photo, seat layout and whether it is in service.
        </EmptyState>
      ) : (
        <ul className="ov-fleet">
          {fleet.map((bus) => (
            <li className="ov-bus" key={bus.id}>
              <span className="ov-bus__thumb">
                {bus.photo ? (
                  // resized by next/image from our own /uploads route (images.localPatterns in next.config.mjs)
                  <Image src={`/uploads/${bus.photo}`} alt="" width={72} height={48} />
                ) : (
                  <ImageIcon />
                )}
              </span>
              <span className="ov-bus__name">
                <span className="ov-bus__code">{bus.code}</span>
                <span className="ov-bus__full">{bus.name}</span>
              </span>
              <span className="ov-bus__layout">
                {layoutSummary(bus)}
                <span className="ov-bus__photos">{bus.photos > 0 ? plural(bus.photos, 'photo') : 'No photos yet'}</span>
              </span>
              <span className="ov-bus__status">{busStatus(bus)}</span>
              {busesHref ? (
                <a className="st-link ov-bus__edit" href={`${busesHref}/${bus.id}`}>
                  Edit<span className="sr-only"> {bus.code}</span>
                </a>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ---------- upcoming departures ---------- */

function Departures({ trips }: { trips: Departure[] }) {
  return (
    <section className="st-panel" aria-labelledby="ov-dep-title">
      <div className="st-panel__head">
        <h2 className="st-panel__title" id="ov-dep-title">
          Upcoming departures
        </h2>
        {trips.length > 0 ? <p className="st-panel__meta">Times in India time</p> : null}
      </div>
      <DataTable
        caption="The next scheduled trips"
        rows={trips}
        rowKey={(t) => t.id}
        columns={[
          {
            key: 'when',
            header: 'Departs',
            primary: true,
            cell: (t) => (
              <span className="ov-when">
                <span className="ov-when__time">{formatIstTime(t.departAt)}</span>
                <span className="ov-when__date">{formatIstDate(t.departAt)}</span>
              </span>
            ),
          },
          { key: 'bus', header: 'Bus', cell: (t) => t.busCode },
          { key: 'route', header: 'Route', cell: (t) => t.routeName },
          { key: 'driver', header: 'Driver', cell: (t) => t.driverName ?? <span className="ov-muted">Not set</span> },
          {
            key: 'free',
            header: 'Seats free',
            align: 'end',
            cell: (t) => (
              <span>
                <strong>{t.seatsFree}</strong> <span className="ov-muted">of {t.seatsTotal}</span>
              </span>
            ),
          },
        ]}
        empty={
          <EmptyState icon={ScheduleIcon} title="No trips scheduled yet">
            Once routes and fares are set, schedule trips and they appear here with the seats still free.
          </EmptyState>
        }
      />
    </section>
  );
}

/* ---------- crew documents running out ---------- */

function Renewals({ rows, hasCrew }: { rows: RenewalEntry[]; hasCrew: boolean }) {
  const crewHref = navHref('admin', 'crew') ?? '/admin/crew';
  return (
    <section className="st-panel" aria-labelledby="ov-renew-title">
      <div className="st-panel__head">
        <h2 className="st-panel__title" id="ov-renew-title">
          Documents need renewal
        </h2>
        {rows.length > 0 ? <p className="st-panel__meta">{plural(rows.length, 'document')}</p> : null}
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={CrewIcon} title={hasCrew ? 'All in date' : 'No crew yet'} compact>
          {hasCrew
            ? 'Licences, badges and other crew papers that expire within 30 days, or already have, show here.'
            : 'Add drivers and cleaners with their papers, and any that are about to run out show here.'}
        </EmptyState>
      ) : (
        <ul className="ov-renew">
          {rows.map((r) => (
            <li className="ov-renew__item" key={`${r.crewId}-${r.type}-${r.label ?? ''}-${r.expiresOn}`}>
              <span className="ov-renew__who">
                <a className="ov-renew__name" href={`${crewHref}/${r.crewId}`}>
                  {r.name}
                </a>
                <span className="ov-renew__doc">{documentTitle(r.type, r.label)}</span>
              </span>
              <span className="ov-renew__when">
                <ExpiryBadge status={{ status: r.status, days: r.days }} />
                <span className="ov-renew__date">{formatDateKey(r.expiresOn)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ---------- recent activity ---------- */

function Activity({ entries, now }: { entries: ActivityEntry[]; now: Date }) {
  return (
    <section className="st-panel ov-activity" aria-labelledby="ov-act-title">
      <div className="st-panel__head">
        <h2 className="st-panel__title" id="ov-act-title">
          Recent activity
        </h2>
      </div>
      {entries.length === 0 ? (
        <EmptyState icon={ActivityIcon} title="No activity yet" compact>
          Sign-ins and changes to buses, routes, fares and staff show here, with who made them and when.
        </EmptyState>
      ) : (
        <ol className="ov-feed">
          {entries.map((e, i) => (
            <li className="ov-feed__item" key={`${e.at.getTime()}-${i}`}>
              <span className="ov-feed__avatar" aria-hidden="true">
                {initials(e.who)}
              </span>
              <p className="ov-feed__text">
                <strong>{e.who}</strong> {e.text}
                <time className="ov-feed__time" dateTime={e.at.toISOString()} title={`${formatIstDate(e.at)}, ${formatIstTime(e.at)}`}>
                  {formatTimeAgo(e.at, now)}
                </time>
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/* ---------- the page ---------- */

export default async function AdminOverviewPage() {
  await requireRole('admin');
  const now = new Date();
  const [overview, fleet, trips, activity, renewals, crewCount] = await Promise.all([
    getOverview(now),
    fleetList(),
    upcomingDepartures(now, 6),
    recentActivity(10),
    documentsNeedingRenewal(istDateKey(now)),
    listCrew({ status: 'active' }).then((c) => c.length),
  ]);
  const setupDone = Object.values(overview.setup).every(Boolean);

  return (
    <div className="ov">
      <PageHeader
        title="Overview"
        description={
          setupDone
            ? 'Your fleet, the next departures and the latest changes.'
            : 'Set up buses, routes and fares, then schedule trips to start selling seats.'
        }
      />
      <SetupChecklist setup={overview.setup} needConductors={overview.staff.conductors < Math.max(1, overview.busesInService)} />
      <Figures o={overview} now={now} />
      <div className="ov-grid">
        <div className="ov-grid__main">
          <Fleet fleet={fleet} />
          <Departures trips={trips} />
        </div>
        <div className="ov-grid__side">
          <Renewals rows={renewals} hasCrew={crewCount > 0} />
          <Activity entries={activity} now={now} />
        </div>
      </div>
    </div>
  );
}
