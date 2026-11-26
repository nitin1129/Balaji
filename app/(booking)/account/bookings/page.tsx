import type { Metadata } from 'next';
import AccountShell from '@/components/booking/AccountShell';
import { ArrowIcon, ClockIcon, SearchIcon, TicketIcon } from '@/components/booking/icons';
import MyTripsCancel from '@/components/booking/MyTripsCancel';
import { formatIstDate, formatIstTime, formatRupees } from '@/lib/format';
import { myCancellable, type MyCancellable } from '@/lib/server/cancellations';
import { isTicketAhead } from '@/lib/server/customer';
import { myTickets, type MyTicket } from '@/lib/server/dashboards';
import { requireRole } from '@/lib/server/guard';
import { qrSvg } from '@/lib/server/qr';
import { ticketUrl } from '@/lib/server/tickets';

export const metadata: Metadata = { title: 'My bookings · Bus Radio', robots: { index: false } };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const CX_WORDS = {
  requested: 'Cancellation asked',
  approved: 'Cancelled, refund on its way',
  refunded: 'Cancelled, refund paid',
  declined: 'Cancellation declined',
} as const;

/** The chip on a ticket: issued, travelled, cancelled, or where a cancellation stands. */
function stateOf(t: MyTicket, cx: MyCancellable['cancellation'] | undefined, now: Date): { label: string; tone: 'good' | 'off' | 'move' | 'wait' } {
  if (t.tripStatus === 'cancelled') return { label: 'Trip cancelled', tone: 'off' };
  if (cx && cx.status !== 'declined') return { label: CX_WORDS[cx.status], tone: cx.status === 'requested' ? 'move' : 'off' };
  if (t.status === 'cancelled') return { label: 'Cancelled', tone: 'off' };
  if (t.dropAt.getTime() <= now.getTime()) return { label: 'Travelled', tone: 'wait' };
  return { label: 'Ticket issued', tone: 'good' };
}

/** /account/bookings: the customer's tickets, those still to travel first, each as a ticket with its QR. */
export default async function BookingsPage({ searchParams }: Props) {
  const me = await requireRole('customer');
  const sp = await searchParams;
  const now = new Date();
  const [tickets, cancellable] = await Promise.all([myTickets(me.id), myCancellable(me.id, now)]);
  const cxOf = new Map(cancellable.map((c) => [c.bookingId, c.cancellation]));
  const upcoming = tickets.filter((t) => isTicketAhead(t, now)).sort((a, b) => a.boardAt.getTime() - b.boardAt.getTime());
  const past = tickets.filter((t) => !isTicketAhead(t, now));
  const showPast = sp.show === 'past';
  const list = showPast ? past : upcoming;

  return (
    <AccountShell
      me={me}
      here="/account/bookings"
      title="My bookings"
      sub="Your tickets. Show the QR or the ticket page to the conductor when you board."
      actions={
        <a className="bk-btn" href="/book">
          <SearchIcon />
          Book a bus
        </a>
      }
    >
      <nav className="bk-switch" aria-label="Which tickets">
        <a className="bk-switch__a" href="/account/bookings" aria-current={!showPast ? 'page' : undefined}>
          Upcoming <span className="bk-switch__n">{upcoming.length}</span>
        </a>
        <a className="bk-switch__a" href="/account/bookings?show=past" aria-current={showPast ? 'page' : undefined}>
          Past and cancelled <span className="bk-switch__n">{past.length}</span>
        </a>
      </nav>

      {list.length === 0 ? (
        <div className="bk-emptyp">
          <span className="bk-emptyp__icon" aria-hidden="true">
            <TicketIcon />
          </span>
          <h2 className="bk-emptyp__title">{showPast ? 'No past tickets' : 'No upcoming tickets'}</h2>
          <p className="bk-emptyp__text">
            {showPast
              ? 'Tickets you have travelled on or cancelled show here.'
              : 'A ticket shows here once your enquiry is paid and the ticket is issued. Enquiries still on their way are under Enquiries.'}
          </p>
          <div className="bk-emptyp__acts">
            <a className="bk-btn" href="/book">
              Find a bus
            </a>
            {!showPast ? (
              <a className="bk-btn bk-btn--line" href="/account/enquiries">
                Open enquiries
              </a>
            ) : null}
          </div>
        </div>
      ) : (
        <ul className="bk-tix">
          {list.map((t) => {
            const s = stateOf(t, cxOf.get(t.id), now);
            const live = s.tone === 'good';
            return (
              <li key={t.id}>
                <article className="bk-tix__card" data-live={live || undefined}>
                  <div className="bk-tix__main">
                    <div className="bk-tix__top">
                      <span className={`bk-chipst bk-chipst--${s.tone}`}>{s.label}</span>
                      <span className="bk-tix__code">Ticket {t.code}</span>
                    </div>
                    <h2 className="bk-tix__route">
                      {t.fromCity}
                      <span className="bk-tix__line" aria-hidden="true" />
                      <span className="bk-visually-hidden"> to </span>
                      {t.toCity}
                    </h2>
                    <dl className="bk-tix__facts">
                      <div>
                        <dt>Boarding</dt>
                        <dd>
                          {formatIstDate(t.boardAt)}, {formatIstTime(t.boardAt)}
                          {t.fromPoint ? <span>{t.fromPoint}</span> : null}
                        </dd>
                      </div>
                      <div>
                        <dt>Drop</dt>
                        <dd>
                          {formatIstTime(t.dropAt)}
                          {t.toPoint ? <span>{t.toPoint}</span> : null}
                        </dd>
                      </div>
                      <div>
                        <dt>{t.seats.length === 1 ? 'Seat' : 'Seats'}</dt>
                        <dd>{t.seats.join(', ') || 'Given at boarding'}</dd>
                      </div>
                      <div>
                        <dt>Paid</dt>
                        <dd>{formatRupees(t.totalPaise)}</dd>
                      </div>
                    </dl>
                    <p className="bk-tix__bus">
                      <ClockIcon />
                      {t.busName}. Be at {t.fromPoint || 'your stop'} a little before {formatIstTime(t.boardAt)}.
                    </p>
                  </div>
                  <div className="bk-tix__stub">
                    {live ? (
                      <span
                        className="bk-tix__qr"
                        role="img"
                        aria-label={`QR code for ticket ${t.code}`}
                        // the QR is drawn on the server from the ticket's own link (lib/server/qr)
                        dangerouslySetInnerHTML={{ __html: qrSvg(ticketUrl(t.token), { margin: 1 }) }}
                      />
                    ) : null}
                    <a className="bk-btn bk-tix__open" href={`/t/${t.token}`}>
                      {live ? 'Show ticket' : 'View ticket'}
                      <ArrowIcon />
                    </a>
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      )}

      {!showPast ? (
        <div className="bk-tix__cancel">
          <MyTripsCancel me={me} />
        </div>
      ) : null}
    </AccountShell>
  );
}
