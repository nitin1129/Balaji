import type { Metadata } from 'next';
import Badge from '@/components/staff/Badge';
import Button from '@/components/staff/Button';
import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import DashCard from '@/components/staff/dash/DashCard';
import DayBars from '@/components/staff/dash/DayBars';
import { RequestMiniList } from '@/components/staff/dash/Lists';
import DeskTripList from '@/components/staff/desk/DeskTripList';
import { ArrowRightIcon, BusIcon, SeatIcon, WalletIcon } from '@/components/icons';
import { formatIstDate, formatIstTime, formatRupees, istDateKey } from '@/lib/format';
import { conductorDashboard } from '@/lib/server/dashboards';
import { requireRole } from '@/lib/server/guard';
import '@/styles/staff/dash.css';

export const metadata: Metadata = { title: 'My trips · Bus Radio conductor' };

/* The conductor's home: his next trip up front with its counts, the passenger list and the way to
   its desk, then requests waiting for him, his takings this week and the trips after. Only trips he
   conducts (trips.conductor_id), never other trips of his usual bus. */
export default async function ConductorHome() {
  const me = await requireRole('conductor');
  const now = new Date();
  const d = await conductorDashboard(me, now);
  const n = d.next;
  const free = n ? Math.max(0, n.total - n.booked - n.held) : 0;

  const requestsCard = (
    <DashCard
      id="dsh-req"
      title="Requests waiting for you"
      meta={d.requests.total ? `${d.requests.total} waiting` : null}
      link={d.requests.total ? { href: '/conductor/requests', label: 'Answer requests' } : null}
    >
      {d.requests.items.length === 0 ? (
        <EmptyState compact icon={SeatIcon} title="Nothing to answer">
          When the office asks for a seat that is only partly free on your bus, it waits here for your yes or no.
        </EmptyState>
      ) : (
        <RequestMiniList items={d.requests.items} href="/conductor/requests" />
      )}
    </DashCard>
  );
  // a request waiting for his yes or no runs on a clock: it comes before everything else
  const asksFirst = d.requests.total > 0;

  return (
    <div className="sf-page dt-page dsh cd-home">
      <PageHeader title={`Hello, ${me.name.split(' ')[0]}`} description="Your next bus and anything waiting for you." />

      {asksFirst ? requestsCard : null}

      {n ? (
        <section className="dsh-hero cd-next" aria-labelledby="dsh-next-title">
          <p className="dsh-hero__eyebrow">
            {n.onTheWay ? <Badge tone="info">On the road</Badge> : <span className="cd-next__label">Next trip</span>}
            <span>
              {formatIstDate(n.departAt)}, {formatIstTime(n.departAt)}
            </span>
          </p>
          <div className="cd-next__head">
            <h2 className="dsh-hero__title" id="dsh-next-title">
              {n.fromCity} to {n.toCity}
            </h2>
            <p className="dsh-hero__sub">
              {n.routeName}, bus {n.busCode}. Arrives {formatIstTime(n.arriveAt)}
              {n.driver ? `, driver ${n.driver.name}` : ''}
            </p>
          </div>
          <dl className="cd-counts">
            <div className="cd-counts__free">
              <dt>Free</dt>
              <dd>{free}</dd>
            </div>
            <div>
              <dt>Booked</dt>
              <dd>{n.booked}</dd>
            </div>
            <div>
              <dt>On hold</dt>
              <dd>{n.held}</dd>
            </div>
            <div>
              <dt>Quota</dt>
              <dd>{n.quota}</dd>
            </div>
          </dl>
          <div className="cd-next__actions">
            <Button href={`/conductor/trips/${n.id}`} variant="primary" className="cd-next__go" icon={ArrowRightIcon} iconEnd>
              Open desk
            </Button>
            <details className="dsh-manifest cd-manifest">
              <summary className="st-btn st-btn--secondary st-btn--md">
                <span className="st-btn__label">Passenger list</span>
                <span className="cd-manifest__n">{d.manifest.length}</span>
              </summary>
              {d.manifest.length === 0 ? (
                <p className="dsh-pending">No confirmed passengers yet. Seats you or the office sell show here by seat.</p>
              ) : (
                <ol className="dsh-manifest__list">
                  {d.manifest.map((p, i) => (
                    <li key={`${p.bookingId}-${p.seatLabel}-${i}`} className="dsh-manifest__row">
                      <span className="dsh-manifest__seat">{p.seatLabel}</span>
                      <span className="dsh-manifest__who">
                        <strong>{p.name}</strong>, {p.age}
                        <span className="dsh-row__sub">
                          {p.fromCity} to {p.toCity}, <span className="cd-manifest__code">{p.code}</span>
                        </span>
                      </span>
                      <a className="dsh-manifest__call" href={`tel:${p.phone.replace(/\s+/g, '')}`}>
                        Call<span className="sr-only"> {p.name}</span>
                      </a>
                    </li>
                  ))}
                </ol>
              )}
            </details>
          </div>
        </section>
      ) : (
        <section className="st-panel">
          <EmptyState icon={BusIcon} title="No trips for you yet">
            Your trips show here once the admin puts you on a bus as its conductor.
          </EmptyState>
        </section>
      )}

      <div className="dsh-grid">
        <div className="dsh-grid__main">
          {asksFirst ? null : requestsCard}

          <DashCard
            id="dsh-up"
            title="Coming up"
            meta={d.upcoming.length ? `${d.upcoming.length} more ${d.upcoming.length === 1 ? 'trip' : 'trips'}` : null}
            link={n ? { href: '/conductor/trips', label: 'All my trips' } : null}
          >
            {d.upcoming.length === 0 ? (
              <EmptyState compact icon={BusIcon} title="Nothing after this one">
                Your later trips show here with how full each is.
              </EmptyState>
            ) : (
              <DeskTripList
                showDate
                trips={d.upcoming.map((t) => ({
                  id: t.id,
                  departAt: t.departAt,
                  arriveAt: t.arriveAt,
                  busCode: t.busCode,
                  routeName: t.routeName,
                  status: t.status,
                  onTheWay: t.onTheWay,
                  isPast: t.isPast,
                  total: t.total,
                  booked: t.booked,
                  held: t.held,
                }))}
                hrefOf={(id) => `/conductor/trips/${id}`}
              />
            )}
          </DashCard>
        </div>

        <div className="dsh-grid__side">
          <DashCard id="dsh-take" title="My takings" meta="Last 7 days">
            {d.takings.bookings === 0 ? (
              <EmptyState compact icon={WalletIcon} title="Nothing taken this week">
                Payments you take for tickets on your trips add up here, day by day.
              </EmptyState>
            ) : (
              <>
                <dl className="dsh-pair">
                  <div>
                    <dt>Taken</dt>
                    <dd>{formatRupees(d.takings.takingsPaise)}</dd>
                  </div>
                  <div>
                    <dt>Seats sold</dt>
                    <dd>{d.takings.seats}</dd>
                  </div>
                </dl>
                <DayBars days={d.takings.days} today={istDateKey(now)} />
              </>
            )}
          </DashCard>
        </div>
      </div>
    </div>
  );
}
