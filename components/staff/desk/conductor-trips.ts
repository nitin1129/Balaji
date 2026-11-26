import { istDateKey } from '@/lib/format';
import type { SessionUser } from '@/lib/roles';
import { tripCounts } from '@/lib/server/desk';
import { upcomingTrips } from '@/lib/server/trips';
import type { DeskTripItem } from './DeskTripList';

/* Every trip still to come that this conductor works (trips.conductor_id), soonest first, a trip on
   the road included, with how full each is and its India day: for his trips list and his passenger
   lists. Read only; a conductor never sees another conductor's trips. */

/** The most trips the lists show (upcomingTrips reads 50 at most). */
const MAX_TRIPS = 50;

export type ConductorTrip = DeskTripItem & { day: string; routeEnds: string };

export async function conductorTrips(me: SessionUser, now: Date = new Date()): Promise<ConductorTrip[]> {
  if (me.role !== 'conductor') return [];
  const list = await upcomingTrips({ conductorId: me.id }, { now, limit: MAX_TRIPS });
  const counts = await tripCounts(
    list.map((t) => t.id),
    now,
  );
  return list.map((t) => {
    const c = counts.get(t.id) ?? { total: 0, booked: 0, held: 0, quota: 0 };
    return {
      id: t.id,
      departAt: t.departAt,
      arriveAt: t.arriveAt,
      busCode: t.busCode,
      routeName: t.routeName,
      routeEnds: `${t.fromCity} to ${t.toCity}`,
      status: t.status,
      onTheWay: t.onTheWay,
      isPast: t.isPast,
      total: c.total,
      booked: c.booked,
      held: c.held,
      day: istDateKey(t.departAt),
    };
  });
}
