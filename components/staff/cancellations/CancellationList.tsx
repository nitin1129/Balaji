import Link from 'next/link';
import { formatIstDate, formatIstDateTime, formatIstTime, formatPhone, formatRupees } from '@/lib/format';
import { ROLE_LABEL } from '@/lib/roles';
import type { CancellationRow } from '@/lib/server/cancellations';
import Badge from '../Badge';
import DataTable from '../DataTable';
import { CX_STATUS } from './href';

/* The Cancellations list: one row per cancellation on the shared list grid. The whole row opens its
   page. The refund carries its tier, and a changed amount says so. On phones each row becomes a
   compact block: code and status, trip and refund, passenger and what was paid, who asked and the seats. */

export default function CancellationList({ rows, hrefOf, empty }: { rows: CancellationRow[]; hrefOf: (id: number) => string; empty: React.ReactNode }) {
  return (
    <DataTable
      caption="Cancellations"
      className="cx-list"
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
          className: 'cl-c-code',
          cell: (r) => (
            <Link className="bl-code" href={hrefOf(r.id)}>
              {r.code}
            </Link>
          ),
        },
        {
          key: 'trip',
          header: 'Trip',
          className: 'cl-c-trip',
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
        {
          key: 'who',
          header: 'Passenger',
          className: 'cl-c-who',
          cell: (r) => (
            <span className="bl-who">
              <span>
                {r.who}
                {r.passengers > 1 ? <span className="bl-more"> +{r.passengers - 1}</span> : null}
              </span>
              {r.who !== formatPhone(r.phone) ? <span className="bl-phone">{formatPhone(r.phone)}</span> : null}
            </span>
          ),
        },
        { key: 'seats', header: 'Seats', col: 'num', className: 'cl-c-seats', cell: (r) => <span className="bl-seats">{r.seats.join(', ') || 'None'}</span> },
        { key: 'total', header: 'Paid', align: 'end', col: 'num', className: 'cl-c-total', cell: (r) => <span className="bl-seats">{formatRupees(r.totalPaise)}</span> },
        {
          key: 'refund',
          header: 'Refund',
          align: 'end',
          col: 'num',
          className: 'cl-c-refund',
          cell: (r) => (
            <span className="cl-refund">
              <span className="cl-refund__amt">{formatRupees(r.refundPaise)}</span>
              <span className="cl-refund__tier">{r.refundPaise !== r.quotedPaise ? `Changed from ${r.percent} %` : `${r.percent} % tier`}</span>
            </span>
          ),
        },
        {
          key: 'asked',
          header: 'Asked',
          className: 'cl-c-asked',
          cell: (r) => (
            <span className="bl-who">
              <span>
                {r.requestedBy.name}, {ROLE_LABEL[r.requestedBy.role].toLowerCase()}
              </span>
              <span className="bl-phone">{formatIstDateTime(new Date(r.requestedAt))}</span>
            </span>
          ),
        },
        { key: 'status', header: 'Status', width: '9.5rem', className: 'cl-c-status', cell: (r) => <Badge tone={CX_STATUS[r.status].tone}>{CX_STATUS[r.status].label}</Badge> },
      ]}
    />
  );
}
