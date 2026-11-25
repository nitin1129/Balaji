import { buses, fares, routes, seats, stops, trips, users } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import type { SessionUser } from '@/lib/roles';
import type { HoldInput } from '@/lib/server/holds';

/* One small world for the desk and bookings tests: a 2+1 sleeper-seater bus with a quota seat, the
   Chennai to Madurai route (Villupuram 2 h 30, Trichy 5 h 30, Madurai 8 h), fares for the whole way,
   an admin, a team member and two conductors (Ravi works the trip, Kumar does not). */

export const MIN = 60_000;
/** Noon in India on Tue 9 Mar 2027. */
export const NOW = new Date('2027-03-09T06:30:00Z');
/** 21:30 in India on Wed 10 Mar 2027. */
export const NIGHT_BUS = new Date('2027-03-10T16:00:00Z');
export const later = (minutes: number, from: Date = NOW) => new Date(from.getTime() + minutes * MIN);

export type World = {
  busId: number;
  routeId: number;
  tripId: number;
  admin: SessionUser;
  team: SessionUser;
  ravi: SessionUser;
  kumar: SessionUser;
};

export async function addUser(db: Db, name: string, role: SessionUser['role']): Promise<SessionUser> {
  const [res] = await db.insert(users).values({ role, name, status: 'active' });
  return { id: Number(res.insertId), role, name, busId: null };
}

export async function world(db: Db): Promise<World> {
  const [b] = await db.insert(buses).values({ code: 'bus_101', name: 'Night Rider', amenities: [], isAc: true, busType: 'seater_sleeper', seatPattern: '2+1' });
  const busId = Number(b.insertId);
  await db.insert(seats).values([
    { busId, label: 'L1', kind: 'sleeper', deck: 'lower', row: 0, col: 0 },
    { busId, label: 'L2', kind: 'sleeper', deck: 'lower', row: 2, col: 0 },
    { busId, label: 'L3', kind: 'sleeper', deck: 'lower', row: 4, col: 0 },
    { busId, label: 'U1', kind: 'sleeper', deck: 'upper', row: 0, col: 0 },
    { busId, label: 'S1', kind: 'seater', deck: 'lower', row: 0, col: 2 },
    { busId, label: 'S2', kind: 'seater', deck: 'lower', row: 0, col: 3 },
    { busId, label: 'S3', kind: 'seater', deck: 'lower', row: 1, col: 2 },
    { busId, label: 'S4', kind: 'seater', deck: 'lower', row: 1, col: 3, isQuota: true },
    { busId, label: 'S5', kind: 'seater', deck: 'lower', row: 2, col: 2 },
    { busId, label: 'S6', kind: 'seater', deck: 'lower', row: 2, col: 3 },
    { busId, label: 'S7', kind: 'seater', deck: 'lower', row: 3, col: 2 },
    { busId, label: 'S8', kind: 'seater', deck: 'lower', row: 3, col: 3 },
  ]);
  const [r] = await db.insert(routes).values({ name: 'Chennai to Madurai' });
  const routeId = Number(r.insertId);
  await db.insert(stops).values([
    { routeId, seq: 0, city: 'Chennai', point: 'Koyambedu', minutesFromStart: 0 },
    { routeId, seq: 1, city: 'Villupuram', point: 'New bus stand', minutesFromStart: 150 },
    { routeId, seq: 2, city: 'Trichy', point: 'Central bus stand', minutesFromStart: 330 },
    { routeId, seq: 3, city: 'Madurai', point: 'Mattuthavani', minutesFromStart: 480 },
  ]);
  await db.insert(fares).values([
    { routeId, fromSeq: 0, toSeq: 3, seatClass: 'seater', amountPaise: 50_000 },
    { routeId, fromSeq: 0, toSeq: 3, seatClass: 'sleeper_lower', amountPaise: 80_000 },
    { routeId, fromSeq: 0, toSeq: 3, seatClass: 'sleeper_upper', amountPaise: 70_000 },
  ]);
  const admin = await addUser(db, 'Owner', 'admin');
  const team = await addUser(db, 'Asha', 'team');
  const ravi = await addUser(db, 'Ravi', 'conductor');
  const kumar = await addUser(db, 'Kumar', 'conductor');
  const [t] = await db.insert(trips).values({ busId, routeId, departAt: NIGHT_BUS, status: 'scheduled', conductorId: ravi.id });
  return { busId, routeId, tripId: Number(t.insertId), admin, team, ravi, kumar };
}

/** One more trip of the same bus and route, a day later, worked by `conductorId`. */
export async function nextDayTrip(db: Db, w: World, conductorId: number): Promise<number> {
  const [t] = await db.insert(trips).values({ busId: w.busId, routeId: w.routeId, departAt: later(24 * 60, NIGHT_BUS), status: 'scheduled', conductorId });
  return Number(t.insertId);
}

/** One seat for one passenger; `part` gives it its own run; `partly` is the free run the desk showed when it sends the seat to the conductor. */
export const one = (label: string, passenger = 0, part?: { fromSeq: number; toSeq: number }, partly?: { fromSeq: number; toSeq: number }) => ({
  label,
  passenger,
  ...part,
  ...(partly ? { partly } : {}),
});

/** A hold of these seats for Chennai to Madurai, one passenger per seat unless given. */
export function hold(tripId: number, seatList: HoldInput['seats'], over: Partial<HoldInput> = {}): HoldInput {
  const count = Math.max(...seatList.map((s) => s.passenger)) + 1;
  return {
    tripId,
    fromSeq: 0,
    toSeq: 3,
    passengers: Array.from({ length: count }, (_, i) => ({ name: i === 0 ? 'Meena R' : `Guest ${'ABCDEFGHIJK'[i]}`, age: 30 + i, gender: i % 2 ? 'male' : 'female' })),
    seats: seatList,
    phone: '+91 98400 12345',
    email: null,
    ...over,
  };
}
