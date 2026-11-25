import { SeatIcon } from '@/components/icons';
import { formatIstDate, formatIstTime } from '@/lib/format';
import Badge from '../Badge';
import type { TripRow } from '@/lib/server/trips';
import Button from '../Button';

/* Trips to sell on, for the ticket team and the conductor: when each leaves, the route and bus,
   how full it is, and the way to its desk. The whole row is the link's target on a pointer; the
   button stays the way in for the keyboard. */

export type DeskTripItem = {
  id: number;
  departAt: Date;
  arriveAt: Date;
  busCode: string;
  routeName: string;
  status: 'scheduled' | 'cancelled' | 'departed';
  /** Left and not arrived yet. */
  onTheWay: boolean;
  /** Left already (for admin and team, no more sales from the first stop). */
  isPast: boolean;
  total: number;
  booked: number;
  held: number;
  /** "Ravi", for the team's list. */
  conductor?: string | null;
};

/** A day's trips (listTrips) as desk list items. */
export function deskItems(trips: TripRow[], now = new Date()): DeskTripItem[] {
  return trips.map((t) => ({
    id: t.id,
    departAt: t.departAt,
    arriveAt: t.arriveAt,
    busCode: t.busCode,
    routeName: t.routeName,
    status: t.status,
    isPast: t.isPast,
    onTheWay: t.status !== 'cancelled' && t.departAt <= now && t.arriveAt > now,
    total: t.seatsTotal,
    booked: t.seatsBooked,
    held: Math.max(0, t.seatsTotal - t.seatsBooked - t.seatsFree),
    conductor: t.conductor?.name ?? null,
  }));
}

export default function DeskTripList({ trips, hrefOf, showDate = false }: { trips: DeskTripItem[]; hrefOf: (id: number) => string; showDate?: boolean }) {
  return (
    <ul className="dt-list">
      {trips.map((t) => {
        const pct = t.total > 0 ? Math.round((t.booked / t.total) * 100) : 0;
        const free = Math.max(0, t.total - t.booked - t.held);
        const off = t.status === 'cancelled';
        return (
          <li key={t.id} className="dt-row" data-off={off || undefined}>
            <div className="dt-when">
              <span className="dt-when__time">{formatIstTime(t.departAt)}</span>
              {showDate ? <span className="dt-when__date">{formatIstDate(t.departAt)}</span> : <span className="dt-when__date">Arrives {formatIstTime(t.arriveAt)}</span>}
            </div>
            <div className="dt-what">
              <span className="dt-what__route">{t.routeName}</span>
              <span className="dt-what__bus">
                {t.busCode}
                {t.conductor ? `, conductor ${t.conductor}` : ''}
              </span>
              {off ? (
                <Badge tone="danger">Cancelled</Badge>
              ) : t.onTheWay ? (
                <Badge tone="info">On the road</Badge>
              ) : t.isPast ? (
                <Badge>Left</Badge>
              ) : null}
            </div>
            <div className="dt-fill" aria-label={`${t.booked} of ${t.total} seats booked, ${t.held} on hold, ${free} free`}>
              <span className="dt-fill__text" aria-hidden="true">
                <strong>{t.booked}</strong> of {t.total} booked{t.held ? `, ${t.held} on hold` : ''}
              </span>
              <span className="dt-fill__bar" aria-hidden="true">
                <span style={{ width: `${pct}%` }} />
              </span>
            </div>
            <div className="dt-go">
              {off ? null : (
                <Button size="sm" variant={t.isPast && !t.onTheWay ? 'ghost' : 'secondary'} icon={SeatIcon} href={hrefOf(t.id)}>
                  Open desk<span className="sr-only">, {t.busCode} at {formatIstTime(t.departAt)}</span>
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
