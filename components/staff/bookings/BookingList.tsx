import Link from 'next/link';
import type { BookingChannel, BookingStatus } from '@/lib/domain/booking';
import { formatIstDate, formatIstTime, formatPhone, formatRupees } from '@/lib/format';
import type { BookingRow } from '@/lib/server/bookings';
import Badge, { type BadgeTone } from '../Badge';
import DataTable from '../DataTable';

/* The Bookings list: one row per booking, newest first. The code opens it; the trip says which bus
   and when the passenger boards; then the seats, the lead passenger, the total, how it stands and
   who sold it. On phones each row becomes a small block. */

export const STATUS: Record<BookingStatus, { label: string; tone: BadgeTone }> = {
  held: { label: 'On hold', tone: 'warning' },
  confirmed: { label: 'Ticketed', tone: 'success' },
  released: { label: 'Let go', tone: 'neutral' },
  expired: { label: 'Hold ran out', tone: 'neutral' },
  cancelled: { label: 'Cancelled', tone: 'danger' },
};

export const CHANNEL: Record<BookingChannel, string> = { admin: 'Admin', team: 'Ticket team', conductor: 'Conductor' };

export function StatusBadge({ status }: { status: BookingStatus }) {
  return <Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge>;
}

export default function BookingList({ rows, hrefOf, empty }: { rows: BookingRow[]; hrefOf: (id: number) => string; empty: React.ReactNode }) {
  return (
    <DataTable
      caption="Bookings"
      className="bk-list"
      rows={rows}
      rowKey={(r) => r.id}
      rowHref={(r) => hrefOf(r.id)}
      empty={empty}
      columns={[
        {
          key: 'code',
          header: 'Booking',
          primary: true,
          col: 'tag',
          className: 'bl-c-code',
          cell: (r) => (
            <Link className="bl-code" href={hrefOf(r.id)}>
              {r.code}
            </Link>
          ),
        },
        {
          key: 'trip',
          header: 'Trip',
          className: 'bl-c-trip',
          cell: (r) => (
            <span className="bl-trip">
              <span className="bl-trip__when">
                {formatIstDate(r.boardAt)}, {formatIstTime(r.boardAt)}
              </span>
              <span className="bl-trip__what">
                {r.boardCity} to {r.dropCity}, {r.busCode}
              </span>
            </span>
          ),
        },
        { key: 'seats', header: 'Seats', col: 'num', className: 'bl-c-seats', cell: (r) => <span className="bl-seats">{r.seats.join(', ') || 'None'}</span> },
        {
          key: 'who',
          header: 'Passenger',
          className: 'bl-c-who',
          cell: (r) => (
            <span className="bl-who">
              <span>
                {r.lead ?? 'No name'}
                {r.passengers > 1 ? <span className="bl-more"> +{r.passengers - 1}</span> : null}
              </span>
              <span className="bl-phone">{formatPhone(r.phone)}</span>
            </span>
          ),
        },
        { key: 'total', header: 'Total', align: 'end', col: 'num', className: 'bl-c-total', cell: (r) => <span className="bl-total">{formatRupees(r.totalPaise)}</span> },
        { key: 'status', header: 'Status', col: 'status', className: 'bl-c-status', cell: (r) => <StatusBadge status={r.status} /> },
        { key: 'channel', header: 'Sold by', col: 'tag', className: 'bl-c-chan', cell: (r) => <Badge tone="plain">{CHANNEL[r.channel]}</Badge> },
      ]}
    />
  );
}
