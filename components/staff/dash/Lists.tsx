import Badge from '@/components/staff/Badge';
import { formatIstDate, formatIstTime } from '@/lib/format';
import type { FillTrip, RequestCard } from '@/lib/server/dashboards';
import FillBar from './FillBar';

/* The dashboards' compact lists: trips with how full they are, and seat requests waiting. Each row
   is one link (40 px or taller) to the page where the work is done. */

export function TripFillList({ trips, hrefOf, showDate = false }: { trips: FillTrip[]; hrefOf: (id: number) => string; showDate?: boolean }) {
  return (
    <ul className="dsh-rows">
      {trips.map((t) => (
        <li key={t.id}>
          <a className="dsh-row dsh-row--trip" href={hrefOf(t.id)} data-off={t.status === 'cancelled' || undefined}>
            <span className="dsh-row__when">
              <span className="dsh-row__time">{formatIstTime(t.departAt)}</span>
              {showDate ? <span className="dsh-row__sub">{formatIstDate(t.departAt)}</span> : null}
            </span>
            <span className="dsh-row__what">
              <span className="dsh-row__title">{t.routeName}</span>
              <span className="dsh-row__sub">
                {t.busCode}
                {t.status === 'cancelled' ? (
                  <>
                    {' '}
                    <Badge tone="danger">Cancelled</Badge>
                  </>
                ) : t.status === 'departed' ? (
                  <>
                    {' '}
                    <Badge tone="info">Left</Badge>
                  </>
                ) : null}
              </span>
            </span>
            <FillBar total={t.total} booked={t.booked} held={t.held} quota={t.quota} />
          </a>
        </li>
      ))}
    </ul>
  );
}

export function RequestMiniList({ items, href }: { items: RequestCard[]; href: string }) {
  return (
    <ul className="dsh-rows">
      {items.map((r) => (
        <li key={r.id}>
          <a className="dsh-row dsh-row--req" href={href}>
            <span className="dsh-row__seat" aria-label={`Seat ${r.seatLabel}`}>
              {r.seatLabel}
            </span>
            <span className="dsh-row__what">
              <span className="dsh-row__title">
                {r.passenger.name}, {r.ask.fromCity} to {r.ask.toCity}
              </span>
              <span className="dsh-row__sub">
                {r.busCode}, boards {formatIstDate(r.boardAt)} {formatIstTime(r.boardAt)}
              </span>
              <span className="dsh-row__sub">Hold until {formatIstTime(r.expiresAt)}</span>
            </span>
            {r.escalated ? <Badge tone="warning">Conductor overdue</Badge> : <Badge tone="info">Waiting</Badge>}
          </a>
        </li>
      ))}
    </ul>
  );
}
