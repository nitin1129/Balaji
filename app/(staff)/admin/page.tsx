import type { Metadata } from 'next';
import Button from '@/components/staff/Button';
import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import { navHref, type NavKey } from '@/components/staff/nav';
import ExpiryBadge from '@/components/staff/crew/ExpiryBadge';
import BarList from '@/components/staff/dash/BarList';
import DashCard from '@/components/staff/dash/DashCard';
import RadioLiveCard from '@/components/staff/dash/RadioLiveCard';
import { liveCount, shownCount } from '@/lib/server/listeners';
import { AgentRankCard, CancellationsCard, PaymentsCard } from '@/components/staff/dash/LaterCards';
import { TripFillList } from '@/components/staff/dash/Lists';
import { ActivityIcon, CheckIcon, CrewIcon, ReportIcon, ScheduleIcon, TicketIcon } from '@/components/icons';
import { documentTitle, formatDateKey } from '@/lib/domain/documents';
import { formatIstDate, formatIstTime, formatRupees, formatTimeAgo, initials } from '@/lib/format';
import { adminDashboard, type AdminDash } from '@/lib/server/dashboards';
import type { RenewalEntry } from '@/lib/server/crew-documents';
import { requireRole } from '@/lib/server/guard';
import type { ActivityEntry, Overview } from '@/lib/server/overview';
import '@/styles/staff/dash.css';

export const metadata: Metadata = { title: 'Overview · Bus Radio admin' };

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;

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

/* ---------- what needs someone now ---------- */

function Attention({ d }: { d: AdminDash }) {
  const expired = d.renewals.filter((r) => r.status === 'expired').length;
  const items = [
    {
      key: 'requests',
      value: d.live.escalated,
      label: d.live.escalated === 1 ? 'seat request past the conductor' : 'seat requests past the conductor',
      note: d.live.requests > d.live.escalated ? `${d.live.requests - d.live.escalated} more with conductors` : 'None waiting with conductors',
      href: navHref('admin', 'requests' as NavKey) ?? '/admin/requests',
      warn: d.live.escalated > 0,
    },
    {
      key: 'holds',
      value: d.live.holds,
      label: d.live.holds === 1 ? 'booking on hold' : 'bookings on hold',
      note: d.live.holds ? `${plural(d.live.heldSeats, 'seat')} waiting for payment` : 'No seats waiting for payment',
      href: '/admin/bookings?status=held',
      warn: false,
    },
    {
      key: 'enquiries',
      value: d.enquiries.open,
      label: d.enquiries.open === 1 ? 'open enquiry' : 'open enquiries',
      note: d.enquiries.open
        ? `${d.enquiries.unclaimed} not picked up${d.enquiries.urgent ? `, ${d.enquiries.urgent} travel today or tomorrow` : ''}`
        : 'Customers have nothing waiting',
      href: null,
      warn: d.enquiries.urgent > 0 && d.enquiries.unclaimed > 0,
    },
    {
      key: 'docs',
      value: d.renewals.length,
      label: d.renewals.length === 1 ? 'crew document to renew' : 'crew documents to renew',
      note: d.renewals.length ? (expired ? `${expired} already expired` : 'Within the next 30 days') : 'All papers in date',
      href: '#ov-renew-title',
      warn: expired > 0,
    },
  ];
  return (
    <section aria-label="Needs attention">
      <ul className="dsh-attn">
        {items.map((i) => {
          const body = (
            <>
              <span className="dsh-attn__value">{i.value.toLocaleString('en-IN')}</span>
              <span className="dsh-attn__label">{i.label}</span>
              <span className="dsh-attn__note">{i.note}</span>
            </>
          );
          return (
            <li key={i.key} className="dsh-attn__item" data-warn={i.warn || undefined}>
              {i.href ? (
                <a className="dsh-attn__link" href={i.href}>
                  {body}
                </a>
              ) : (
                <div className="dsh-attn__link">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ---------- sales ---------- */

function SalesStrip({ d }: { d: AdminDash }) {
  const cols = [
    { key: 'today', title: 'Today', s: d.sales.today },
    { key: 'week', title: 'Last 7 days', s: d.sales.week },
  ];
  return (
    <section className="st-panel dsh-sales" aria-labelledby="dsh-sales-title">
      <h2 className="sr-only" id="dsh-sales-title">
        Sales
      </h2>
      {cols.map((c) => (
        <div className="dsh-sales__col" key={c.key}>
          <p className="dsh-sales__head">
            <strong>{c.title}</strong> {plural(c.s.bookings, 'booking')} confirmed
          </p>
          <dl className="dsh-sales__figs">
            <div className="dsh-sales__fig">
              <dt>Seats sold</dt>
              <dd>{c.s.seats.toLocaleString('en-IN')}</dd>
            </div>
            <div className="dsh-sales__fig">
              <dt>Takings</dt>
              <dd>{formatRupees(c.s.takingsPaise)}</dd>
            </div>
          </dl>
        </div>
      ))}
    </section>
  );
}

const CHANNEL_LABEL = { admin: 'Admin', team: 'Ticket team', conductor: 'Conductors' } as const;

/* ---------- the page ---------- */

export default async function AdminOverviewPage() {
  await requireRole('admin');
  const now = new Date();
  const d = await adminDashboard(now);
  const setupDone = Object.values(d.setup).every(Boolean);
  const weekSeats = d.channels.reduce((a, c) => a + c.seats, 0);

  return (
    <div className="ov dsh">
      <PageHeader
        title="Overview"
        description={
          setupDone ? `${formatIstDate(now)}. Sales, today’s buses and what needs someone.` : 'Set up buses, routes and fares, then schedule trips to start selling seats.'
        }
        actions={
          <>
            <Button href="/admin/poster" variant="secondary">
              Bus poster
            </Button>
            <Button href="/admin/bookings" icon={TicketIcon}>
              Bookings
            </Button>
          </>
        }
      />
      <SetupChecklist setup={d.setup} needConductors={d.needConductors} />
      <Attention d={d} />
      <SalesStrip d={d} />

      <div className="dsh-grid">
        <div className="dsh-grid__main">
          <DashCard
            id="dsh-today"
            title="Today’s departures"
            meta={d.departures.length ? plural(d.departures.length, 'trip') : null}
            link={{ href: navHref('admin', 'trips' as NavKey) ?? '/admin/trips', label: 'All trips' }}
          >
            {d.departures.length === 0 ? (
              <EmptyState compact icon={ScheduleIcon} title="No buses leave today">
                Today’s trips show here with how full each one is, sold and on hold.
              </EmptyState>
            ) : (
              <TripFillList trips={d.departures} hrefOf={(id) => `/admin/trips/${id}`} />
            )}
          </DashCard>

          <DashCard id="dsh-occ" title="Occupancy by route" meta="Last 7 days">
            {d.occupancy.length === 0 ? (
              <EmptyState compact icon={ReportIcon} title="No trips in the last 7 days">
                Each route shows here with the share of its seats sold, stop to stop, across its trips.
              </EmptyState>
            ) : (
              <>
                <BarList
                  caption="Seats sold as a share of seats on offer, stop to stop, by route, last 7 days"
                  max={100}
                  bars={d.occupancy.map((r) => ({
                    key: r.routeId,
                    label: r.routeName,
                    value: r.pct,
                    display: `${r.pct}%`,
                    note: plural(r.trips, 'trip'),
                  }))}
                />
                <p className="dsh-foot">A seat sold for half the route counts as half a seat.</p>
              </>
            )}
          </DashCard>

          <DashCard id="dsh-chan" title="Bookings by channel" meta="Last 7 days">
            {weekSeats === 0 ? (
              <EmptyState compact icon={TicketIcon} title="No sales in the last 7 days">
                Confirmed bookings show here split by who sold them: admin, the ticket team or conductors.
              </EmptyState>
            ) : (
              <BarList
                caption="Seats sold by channel, last 7 days"
                bars={d.channels.map((c) => ({
                  key: c.channel,
                  label: CHANNEL_LABEL[c.channel],
                  value: c.seats,
                  display: plural(c.seats, 'seat'),
                  note: `${formatRupees(c.takingsPaise)}, ${plural(c.bookings, 'booking')}`,
                  href: `/admin/bookings?status=confirmed&channel=${c.channel}`,
                }))}
              />
            )}
          </DashCard>
        </div>

        <div className="dsh-grid__side">
          <RadioLiveCard real={liveCount()} shown={shownCount()} />
          <PaymentsCard data={d.payments} />
          <CancellationsCard data={d.cancellations} />
          <AgentRankCard data={d.agents} />
          <Renewals rows={d.renewals} hasCrew={d.hasCrew} />
          <Activity entries={d.activity} now={now} />
        </div>
      </div>
    </div>
  );
}
