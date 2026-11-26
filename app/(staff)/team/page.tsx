import type { Metadata } from 'next';
import Badge from '@/components/staff/Badge';
import Button from '@/components/staff/Button';
import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import DashCard from '@/components/staff/dash/DashCard';
import { ChatsCard } from '@/components/staff/dash/LaterCards';
import { RequestMiniList } from '@/components/staff/dash/Lists';
import DeskTripList, { deskItems } from '@/components/staff/desk/DeskTripList';
import HoldTimer from '@/components/staff/desk/HoldTimer';
import { InboxIcon, SeatIcon, TicketIcon, TripIcon } from '@/components/icons';
import { formatIstDate, formatIstTime, formatRupees } from '@/lib/format';
import { teamDashboard, type OpenEnquiryStatus, type QueueEnquiry } from '@/lib/server/dashboards';
import { requireRole } from '@/lib/server/guard';
import '@/styles/staff/dash.css';

export const metadata: Metadata = { title: 'Home · Bus Radio ticket team' };

/** "Wed, 25 Nov" for an India date key. */
const dayWords = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return formatIstDate(new Date(Date.UTC(y, m - 1, d, 6)));
};

const STATUS: Record<OpenEnquiryStatus, { tone: 'info' | 'warning' | 'neutral' | 'success'; text: string }> = {
  sent: { tone: 'info', text: 'New' },
  claimed: { tone: 'neutral', text: 'Yours, seats to hold' },
  seats_held: { tone: 'neutral', text: 'Yours, seats held' },
  payment_check: { tone: 'warning', text: 'Yours, check payment' },
};

function EnquiryRows({ items, today }: { items: QueueEnquiry[]; today: string }) {
  return (
    <ul className="dsh-rows">
      {items.map((e) => {
        const s = STATUS[e.status];
        return (
          <li key={e.id}>
            <a className="dsh-row" href={`/team/trips/${e.tripId}?from=${e.fromSeq}&to=${e.toSeq}`}>
              <span className="dsh-row__when">
                <span className="dsh-row__time">{formatIstTime(e.boardAt)}</span>
                <span className="dsh-row__sub">{e.urgent ? (dayWords(today) === formatIstDate(e.boardAt) ? 'Today' : 'Tomorrow') : formatIstDate(e.boardAt)}</span>
              </span>
              <span className="dsh-row__what">
                <span className="dsh-row__title">
                  {e.fromCity} to {e.toCity}
                </span>
                <span className="dsh-row__sub">
                  {e.customerName}, {e.passengers} {e.passengers === 1 ? 'passenger' : 'passengers'}, {formatRupees(e.totalPaise)}. {e.busCode}
                </span>
              </span>
              <span className="dsh-row__tags">
                {e.urgent ? <Badge tone="danger">Soon</Badge> : null}
                <Badge tone={s.tone}>{s.text}</Badge>
              </span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

/* The ticket team's home: enquiries to work (soonest travel first), their own holds running out,
   seat requests passed to them, and today's and tomorrow's buses with how full each is. */
export default async function TeamHome() {
  const me = await requireRole('team');
  const now = new Date();
  const d = await teamDashboard(me, now);
  const urgent = d.enquiries.items.filter((e) => e.urgent).length;

  const days = [
    { key: d.today.key, title: `Today, ${dayWords(d.today.key)}`, trips: d.today.trips },
    { key: d.tomorrow.key, title: `Tomorrow, ${dayWords(d.tomorrow.key)}`, trips: d.tomorrow.trips },
  ];

  return (
    <div className="sf-page dt-page dsh tm-home">
      <PageHeader
        title={`Hello, ${me.name.split(' ')[0]}`}
        description="Enquiries to answer, your holds and today’s buses."
        actions={
          <>
            <Button href="/team/bookings" icon={TicketIcon}>
              Bookings
            </Button>
            <Button href="/team/trips" icon={TripIcon}>
              All trips
            </Button>
          </>
        }
      />

      <div className="dsh-grid">
        <div className="dsh-grid__main">
          <DashCard
            id="dsh-enq"
            title="Enquiries waiting"
            meta={d.enquiries.total ? `${d.enquiries.total} open${urgent ? `, ${urgent} travel today or tomorrow` : ''}` : null}
          >
            {d.enquiries.items.length === 0 ? (
              <EmptyState compact icon={InboxIcon} title="No enquiries waiting">
                Customers’ enquiries show here, the ones travelling today or tomorrow first. Open one to hold its seats at the desk.
              </EmptyState>
            ) : (
              <EnquiryRows items={d.enquiries.items.slice(0, 10)} today={d.today.key} />
            )}
          </DashCard>

          {days.map((day) => (
            <section key={day.key} className="st-panel dt-panel" aria-labelledby={`dt-${day.key}`}>
              <div className="st-panel__head">
                <h2 className="st-panel__title" id={`dt-${day.key}`}>
                  {day.title}
                </h2>
                <p className="st-panel__meta">{day.trips.length === 0 ? 'No trips' : `${day.trips.length} ${day.trips.length === 1 ? 'trip' : 'trips'}`}</p>
              </div>
              {day.trips.length === 0 ? (
                <EmptyState compact icon={TripIcon} title="No buses on this day">
                  Trips show here once the admin schedules them.
                </EmptyState>
              ) : (
                <DeskTripList trips={deskItems(day.trips, now)} hrefOf={(id) => `/team/trips/${id}`} />
              )}
            </section>
          ))}
        </div>

        <div className="dsh-grid__side">
          <DashCard id="dsh-holds" title="My holds" meta={d.holds.length ? `${d.holds.length} running` : null}>
            {d.holds.length === 0 ? (
              <EmptyState compact icon={TicketIcon} title="No holds running">
                Seats you hold at a desk show here with the time left to take payment.
              </EmptyState>
            ) : (
              <ul className="dsh-holds">
                {d.holds.map((h) => (
                  <li key={h.id}>
                    <a className="dsh-hold" href={`/team/bookings/${h.id}`}>
                      <span className="dsh-row__title">
                        {h.code}, {h.seats} {h.seats === 1 ? 'seat' : 'seats'}, {formatRupees(h.totalPaise)}
                      </span>
                      <span className="dsh-row__sub">
                        {h.routeName}, {h.busCode}, {formatIstDate(h.departAt)} {formatIstTime(h.departAt)}
                      </span>
                      <HoldTimer expiresAt={h.expiresAt} />
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </DashCard>

          <DashCard
            id="dsh-req"
            title="Conductor requests"
            meta={d.requests.total ? `${d.requests.total} waiting` : null}
            link={d.requests.total ? { href: '/team/requests', label: 'Answer requests' } : null}
          >
            {d.requests.items.length === 0 ? (
              <EmptyState compact icon={SeatIcon} title="None passed to you">
                When a conductor has not answered a seat request in time, it comes here for you to decide.
              </EmptyState>
            ) : (
              <RequestMiniList items={d.requests.items} href="/team/requests" />
            )}
          </DashCard>

          <ChatsCard data={d.chats} now={now} base="/team" />
        </div>
      </div>
    </div>
  );
}
