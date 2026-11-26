import { redirect } from 'next/navigation';
import { TicketIcon } from '@/components/icons';
import { BOOKING_STATUSES, type BookingChannel, type BookingStatus } from '@/lib/domain/booking';
import { isDateKey } from '@/lib/domain/documents';
import { istDateKey } from '@/lib/format';
import type { SessionUser } from '@/lib/roles';
import { BOOKINGS_PAGE, BOOKING_CHANNELS, listBookings } from '@/lib/server/bookings';
import { listRoutes } from '@/lib/server/routes';
import { busChoices } from '@/lib/server/staff';
import Button from '../Button';
import EmptyState from '../EmptyState';
import PageHeader from '../PageHeader';
import { sweepFirst } from '@/lib/server/sweep';
import BookingFilters from './BookingFilters';
import BookingList from './BookingList';
import { bookingsHref, pageOf, type BookingFilterValues } from './href';

/* The Bookings list page for admin and the ticket team: run-out holds are made permanent, then the
   filters in the address are read, and 50 bookings a page are shown with Previous and Next. */

export type BookingsSearch = Record<'q' | 'date' | 'status' | 'channel' | 'route' | 'bus' | 'page', string | string[] | undefined>;

const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : '');
const idOf = (v: string) => (/^\d{1,15}$/.test(v) ? Number(v) : '');

export default async function BookingsPage({
  me,
  base,
  search,
  description = 'Every booking, newest first. Find one by its code, the phone number or a passenger’s name.',
}: {
  me: SessionUser;
  base: string;
  search: Partial<BookingsSearch>;
  /** Under the title: what this list holds (a conductor's is only his trips'). */
  description?: string;
}) {
  await sweepFirst();
  const status = one(search.status);
  const channel = one(search.channel);
  const date = one(search.date);
  const filter: BookingFilterValues = {
    q: one(search.q).trim().slice(0, 60),
    date: isDateKey(date) ? date : '',
    status: (BOOKING_STATUSES as readonly string[]).includes(status) ? (status as BookingStatus) : '',
    channel: (BOOKING_CHANNELS as string[]).includes(channel) ? (channel as BookingChannel) : '',
    route: idOf(one(search.route)),
    bus: idOf(one(search.bus)),
  };
  // a whole page number; one past the end is sent to the last page once the total is known
  const page = pageOf(one(search.page), Number.MAX_SAFE_INTEGER, BOOKINGS_PAGE);
  const [{ rows, total }, routes, buses] = await Promise.all([
    listBookings(
      {
        q: filter.q || undefined,
        istDate: filter.date || undefined,
        status: filter.status || undefined,
        channel: filter.channel || undefined,
        routeId: filter.route || undefined,
        busId: filter.bus || undefined,
        page,
      },
      me,
    ),
    listRoutes(),
    busChoices(),
  ]);
  const pages = Math.max(1, Math.ceil(total / BOOKINGS_PAGE));
  if (page > pages) redirect(bookingsHref(base, filter, pageOf(String(page), total, BOOKINGS_PAGE)));
  const filtered = Object.values(filter).some(Boolean);
  const first = (page - 1) * BOOKINGS_PAGE + 1;

  return (
    <div className="sf-page bl-page">
      <PageHeader title="Bookings" description={description} />
      <BookingFilters base={base} filter={filter} today={istDateKey(new Date())} routes={routes.map((r) => ({ id: r.id, name: r.name }))} buses={buses.map((b) => ({ id: b.id, code: b.code }))} />
      <section className="st-panel bl-panel" aria-labelledby="bl-title">
        <div className="st-panel__head">
          <h2 className="st-panel__title" id="bl-title">
            {filtered ? 'Matching bookings' : 'All bookings'}
          </h2>
          <p className="st-panel__meta" role="status">
            {total === 0 ? 'None' : total <= BOOKINGS_PAGE ? `${total} ${total === 1 ? 'booking' : 'bookings'}` : `${first} to ${first + rows.length - 1} of ${total}`}
          </p>
        </div>
        <BookingList
          rows={rows}
          hrefOf={(id) => `${base}/${id}`}
          empty={
            <EmptyState
              compact
              icon={TicketIcon}
              title={filtered ? 'No bookings match' : 'No bookings yet'}
              action={filtered ? <Button href={base}>Show every booking</Button> : null}
            >
              {filtered ? 'Try another day, or fewer filters.' : 'Seats held or sold on a trip’s desk show here.'}
            </EmptyState>
          }
        />
        {pages > 1 ? (
          <nav className="bl-pages" aria-label="Pages">
            {page > 1 ? (
              <Button size="sm" href={bookingsHref(base, filter, page - 1)}>
                Previous
              </Button>
            ) : (
              <span />
            )}
            <span className="bl-pages__at">
              Page {page} of {pages}
            </span>
            {page < pages ? (
              <Button size="sm" href={bookingsHref(base, filter, page + 1)}>
                Next
              </Button>
            ) : (
              <span />
            )}
          </nav>
        ) : null}
      </section>
    </div>
  );
}
