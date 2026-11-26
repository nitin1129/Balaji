/*
 * Sample data for trying the booking side: buses of each type, three Tamil Nadu routes and their ways back with stops and fares,
 * surcharges, daily trips for the next 30 days, conductors, drivers and cleaners (put on the sample schedules and their trips), a ticket-team member, customers
 * and a few booked seats so the figures are not all zero.
 *
 *   npm run seed:demo                      add what is missing; sample buses keep their seats
 *   npm run seed:demo -- --reset-layouts   also rebuild the four sample buses' layouts (see below)
 *
 * Safe to run again: anything that already exists (by bus code, route name, phone or email, trip time, a crew
 * member's role and phone) is
 * left alone, except that the sample buses' type, pattern and AC flag are set to the values below.
 * With --reset-layouts, the sample buses (bus_101 to bus_104 only) lose their bookings on scheduled trips
 * and get a freshly generated layout; booked seats are then added again on the next trips. A bus with
 * bookings on a departed or cancelled trip is left as it is. Demo staff and customers share one password,
 * printed at the end. Development data only.
 *
 * Then scripts/seed-demo-activity.ts fills every page: settings, UPI IDs, agents, 30 days of sales and the
 * coming week, enquiries in every state with chats and payment screenshots, seat requests, commission
 * and cancellations, all through the app's own server functions.
 */
import { and, asc, eq, gt, gte, inArray, isNull } from 'drizzle-orm';
import { connect, type Db } from '@/lib/db/client';
import {
  bookingEvents,
  bookingItems,
  bookingPassengers,
  bookings,
  buses,
  crew,
  fares,
  outbox,
  routes,
  schedules,
  seatLegSteps,
  seatLegs,
  seatRequests,
  seats,
  stops,
  surcharges,
  trips,
  users,
} from '@/lib/db/schema';
import { generateLayout } from '@/lib/domain/generateLayout';
import type { BusType, SeatPattern } from '@/lib/domain/layout';
import { reverseStops } from '@/lib/domain/plan';
import { expandSchedule } from '@/lib/domain/schedule';
import { env } from '@/lib/env';
import { istDateKey } from '@/lib/format';
import { logActivity } from '@/lib/server/activity';
import { parseAmenities } from '@/lib/server/buses';
import { BookingError, holdSeats } from '@/lib/server/holds';
import type { SessionUser } from '@/lib/roles';
import { hashPassword, normalizePhone } from '@/lib/server/users';
import { seedActivity } from './seed-demo-activity';

const DEMO_PASSWORD = 'BusRadio@Demo1';
const RESET_LAYOUTS = process.argv.includes('--reset-layouts');

type SampleBus = {
  code: string;
  name: string;
  amenities: string[];
  isAc: boolean;
  busType: BusType;
  pattern: SeatPattern;
  /** seat rows for a seater bus, berth rows otherwise */
  rows: number;
};

// AC is a bus field now, not an amenity
const BUSES: SampleBus[] = [
  { code: 'bus_101', name: 'Bus 101', amenities: ['Charging point', 'Water bottle', 'Blanket', 'CCTV', 'Bus Radio on board'], isAc: true, busType: 'seater_sleeper', pattern: '2+1', rows: 6 },
  { code: 'bus_102', name: 'Kaveri Express', amenities: ['Charging point', 'Blanket', 'Water bottle', 'Reading light'], isAc: true, busType: 'sleeper', pattern: '2+1', rows: 6 },
  { code: 'bus_103', name: 'Vaigai Day Liner', amenities: ['Charging point', 'Water bottle'], isAc: false, busType: 'seater', pattern: '2+2', rows: 10 },
  { code: 'bus_104', name: 'Kongu Comfort', amenities: ['Charging point', 'Blanket', 'CCTV', 'GPS tracking'], isAc: true, busType: 'seater_sleeper', pattern: '2+1', rows: 6 },
];

const layoutOf = (b: SampleBus) => generateLayout({ busType: b.busType, pattern: b.pattern, rows: b.rows }).seats;

/**
 * Rebuild one sample bus's layout: its bookings on scheduled trips go, then its seats are replaced by the
 * generated ones, in one transaction. Returns false (and changes nothing) when a booking on a departed or
 * cancelled trip still needs its seats.
 */
async function resetLayout(db: Db, b: SampleBus, id: number, actor: number): Promise<boolean> {
  return db.transaction(async (tx) => {
    const seatIds = (await tx.select({ id: seats.id }).from(seats).where(eq(seats.busId, id))).map((s) => s.id);
    if (seatIds.length) {
      const legs = await tx
        .select({ id: seatLegs.id, status: trips.status, bookingId: seatLegs.bookingId })
        .from(seatLegs)
        .innerJoin(trips, eq(trips.id, seatLegs.tripId))
        .where(inArray(seatLegs.seatId, seatIds));
      if (legs.some((l) => l.status !== 'scheduled')) return false;
      // every booking with a seat on this bus (held, run out or let go too), all on its scheduled trips
      const sold = await tx
        .select({ bookingId: bookingItems.bookingId, status: trips.status })
        .from(bookingItems)
        .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
        .innerJoin(trips, eq(trips.id, bookings.tripId))
        .where(inArray(bookingItems.seatId, seatIds));
      if (sold.some((s) => s.status !== 'scheduled')) return false;
      const bookingIds = [...new Set([...sold.map((s) => s.bookingId), ...legs.flatMap((l) => (l.bookingId ? [l.bookingId] : []))])];
      const legIds = [
        ...new Set([
          ...legs.map((l) => l.id),
          ...(bookingIds.length ? (await tx.select({ id: seatLegs.id }).from(seatLegs).where(inArray(seatLegs.bookingId, bookingIds))).map((l) => l.id) : []),
        ]),
      ];
      // the legs and their steps first, then the bookings and what hangs off them
      if (legIds.length) {
        await tx.delete(seatLegSteps).where(inArray(seatLegSteps.legId, legIds));
        await tx.delete(seatLegs).where(inArray(seatLegs.id, legIds));
      }
      if (bookingIds.length) {
        await tx.delete(seatRequests).where(inArray(seatRequests.bookingId, bookingIds));
        await tx.delete(bookingItems).where(inArray(bookingItems.bookingId, bookingIds));
        await tx.delete(outbox).where(inArray(outbox.bookingId, bookingIds));
        await tx.delete(bookingEvents).where(inArray(bookingEvents.bookingId, bookingIds));
        await tx.delete(bookingPassengers).where(inArray(bookingPassengers.bookingId, bookingIds));
        await tx.delete(bookings).where(inArray(bookings.id, bookingIds));
      }
      await tx.delete(seats).where(eq(seats.busId, id));
    }
    const layout = layoutOf(b);
    await tx.insert(seats).values(layout.map((s) => ({ ...s, busId: id, isQuota: false, isDouble: s.isDouble === true })));
    await logActivity(actor, 'save_layout', 'bus', id, { seats: layout.length }, tx);
    return true;
  });
}

const ROUTES = [
  {
    name: 'Chennai to Madurai via Trichy',
    stops: [
      ['Chennai', 'Koyambedu (CMBT)', 0],
      ['Chennai', 'Perungalathur', 45],
      ['Trichy', 'Central Bus Stand', 330],
      ['Madurai', 'Mattuthavani', 510],
    ],
    fare: { seater: 75000, sleeper_lower: 110000, sleeper_upper: 95000 },
  },
  {
    name: 'Chennai to Coimbatore via Salem',
    stops: [
      ['Chennai', 'Koyambedu (CMBT)', 0],
      ['Salem', 'New Bus Stand', 300],
      ['Erode', 'Central Bus Stand', 390],
      ['Coimbatore', 'Gandhipuram', 510],
    ],
    fare: { seater: 70000, sleeper_lower: 120000, sleeper_upper: 105000 },
  },
  {
    name: 'Bengaluru to Chennai via Vellore',
    stops: [
      ['Bengaluru', 'Majestic (Kempegowda)', 0],
      ['Hosur', 'Bus Stand', 60],
      ['Vellore', 'New Bus Stand', 240],
      ['Chennai', 'Koyambedu (CMBT)', 390],
    ],
    fare: { seater: 65000, sleeper_lower: 105000, sleeper_upper: 90000 },
  },
] as const;

type SampleRoute = { name: string; stops: readonly (readonly [string, string, number])[]; fare: { seater: number; sleeper_lower: number; sleeper_upper: number } };

// the way back of each sample route (stops reversed, times mirrored, the same full-route fares),
// so each bus ends its day where the next one starts
const RETURNS = [
  { of: 0, name: 'Madurai to Chennai via Trichy' },
  { of: 1, name: 'Coimbatore to Chennai via Salem' },
  { of: 2, name: 'Chennai to Bengaluru via Vellore' },
];
const ALL_ROUTES: SampleRoute[] = [
  ...ROUTES,
  ...RETURNS.map((r) => ({ name: r.name, stops: reverseStops(ROUTES[r.of].stops.map(([city, point, minutesFromStart]) => ({ city, point, minutesFromStart }))).map((s) => [s.city, s.point, s.minutesFromStart] as const), fare: ROUTES[r.of].fare })),
];

// bus code → route index (in ALL_ROUTES), IST departure time, weekday mask (127 = every day, 126 = Mon to Sat,
// 125 = Tue to Sun). Each outbound run has its return leg, back in time for the next departure.
const SCHEDULES = [
  { bus: 'bus_101', route: 0, time: '21:30', weekdays: 127 }, // Chennai 9:30 PM, Madurai 6:00 AM
  { bus: 'bus_102', route: 0, time: '22:15', weekdays: 127 },
  { bus: 'bus_104', route: 1, time: '21:00', weekdays: 126 },
  { bus: 'bus_103', route: 2, time: '07:00', weekdays: 127 }, // Bengaluru 7:00 AM, Chennai 1:30 PM
  { bus: 'bus_101', route: 3, time: '12:00', weekdays: 127 }, // Madurai noon, Chennai 8:30 PM
  { bus: 'bus_102', route: 3, time: '12:30', weekdays: 127 }, // Madurai 12:30 PM, Chennai 9:00 PM
  { bus: 'bus_104', route: 4, time: '11:00', weekdays: 125 }, // Coimbatore 11:00 AM the day after, Chennai 7:30 PM
  { bus: 'bus_103', route: 5, time: '15:00', weekdays: 127 }, // Chennai 3:00 PM, Bengaluru 9:30 PM
];

// one usual conductor per sample bus: a bus with none gets no crew rather than borrowing another's
// (bus_101 and bus_102 both run at night, so one conductor can't work both)
const CONDUCTORS = [
  { name: 'Dinesh Kumar', phone: '9840023454', bus: 'bus_101' },
  { name: 'Murugan K', phone: '9840023451', bus: 'bus_102' },
  { name: 'Karthik R', phone: '9840023452', bus: 'bus_103' },
  { name: 'Vijay S', phone: '9840023453', bus: 'bus_104' },
];
// drivers and cleaners: they never sign in
const CREW: { role: 'driver' | 'cleaner'; name: string; phone: string; licenceNo?: string }[] = [
  { role: 'driver', name: 'Ravi Kumar', phone: '9840034561', licenceNo: 'TN01 20150004521' },
  { role: 'driver', name: 'Selvam P', phone: '9840034562', licenceNo: 'TN09 20120011873' },
  { role: 'driver', name: 'Anbalagan M', phone: '9840034563', licenceNo: 'TN45 20180002290' },
  { role: 'driver', name: 'Prakash R', phone: '9840034564' },
  { role: 'cleaner', name: 'Mani S', phone: '9840034571' },
  { role: 'cleaner', name: 'Senthil V', phone: '9840034572' },
];
// who works each sample schedule (same order as SCHEDULES), by the crew member's phone
const SCHEDULE_CREW: { driver: string; cleaner: string | null }[] = [
  { driver: '9840034561', cleaner: '9840034571' },
  { driver: '9840034562', cleaner: '9840034572' },
  { driver: '9840034563', cleaner: null },
  { driver: '9840034564', cleaner: null },
  // the return legs: the same people bring the bus back
  { driver: '9840034561', cleaner: '9840034571' },
  { driver: '9840034562', cleaner: '9840034572' },
  { driver: '9840034563', cleaner: null },
  { driver: '9840034564', cleaner: null },
];
const TEAM = [{ name: 'Priya Shankar', phone: '9840023460', email: 'priya@bustickets.com' }];
const CUSTOMERS = [
  { name: 'Arun Prakash', phone: '9876543210', email: 'arun@example.com' },
  { name: 'Lakshmi Narayanan', phone: '9876543211', email: 'lakshmi@example.com' },
  { name: 'Fathima Begum', phone: '9876543212', email: 'fathima@example.com' },
];

/** Who travels on the sample bookings. */
const SAMPLE_PASSENGERS = [
  { name: 'Karthik Raman', age: 34, gender: 'male' },
  { name: 'Meena Sundar', age: 29, gender: 'female' },
  { name: 'Selvi Murugan', age: 52, gender: 'female' },
  { name: 'Ravi Chandran', age: 41, gender: 'male' },
  { name: 'Divya Krishnan', age: 23, gender: 'female' },
  { name: 'Suresh Babu', age: 37, gender: 'male' },
  { name: 'Anitha Pandian', age: 45, gender: 'female' },
];

function addDays(key: string, n: number): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

async function main() {
  try {
    process.loadEnvFile('.env.local');
  } catch {
    // the environment must hold DATABASE_URL
  }
  const { db, pool } = connect(env.DATABASE_URL, 2);
  const made: string[] = [];
  try {
    const [admin] = await db.select({ id: users.id }).from(users).where(and(eq(users.role, 'admin'), eq(users.status, 'active'))).limit(1);
    if (!admin) throw new Error('No active admin yet. Run npm run seed:admin first.');
    const actor = admin.id;
    const hash = await hashPassword(DEMO_PASSWORD);

    // buses and their layouts
    const busId = new Map<string, number>();
    for (const b of await db.select({ id: buses.id, code: buses.code }).from(buses)) busId.set(b.code, b.id);
    for (const b of BUSES) {
      const fields = { isAc: b.isAc, busType: b.busType, seatPattern: b.pattern };
      const found = busId.get(b.code);
      if (found === undefined) {
        const layout = layoutOf(b);
        const [res] = await db.insert(buses).values({ code: b.code, name: b.name, amenities: b.amenities, isActive: true, ...fields });
        const id = Number(res.insertId);
        busId.set(b.code, id);
        await db.insert(seats).values(layout.map((s) => ({ ...s, busId: id, isQuota: false, isDouble: s.isDouble === true })));
        await logActivity(actor, 'create_bus', 'bus', id, { code: b.code }, db);
        await logActivity(actor, 'save_layout', 'bus', id, { seats: layout.length }, db);
        made.push(`bus ${b.code} (${layout.length} seats)`);
        continue;
      }
      // an existing sample bus: set its type (AC moves out of the amenities into its own field)
      const [current] = await db.select({ amenities: buses.amenities }).from(buses).where(eq(buses.id, found));
      const amenities = parseAmenities(current?.amenities).filter((a) => a !== 'AC');
      await db.update(buses).set({ ...fields, amenities }).where(eq(buses.id, found));
      if (RESET_LAYOUTS) {
        if (await resetLayout(db, b, found, actor)) made.push(`new layout for ${b.code} (${layoutOf(b).length} seats)`);
        else made.push(`kept the layout of ${b.code}: it has bookings on a departed or cancelled trip`);
      }
    }

    // routes, stops and full-route fares (other parts of a route are worked out from these)
    const routeId: number[] = [];
    for (const r of ALL_ROUTES) {
      const [found] = await db.select({ id: routes.id }).from(routes).where(eq(routes.name, r.name)).limit(1);
      if (found) {
        routeId.push(found.id);
        continue;
      }
      const [res] = await db.insert(routes).values({ name: r.name, isActive: true });
      const id = Number(res.insertId);
      routeId.push(id);
      await db.insert(stops).values(r.stops.map(([city, point, minutes], seq) => ({ routeId: id, seq, city, point, minutesFromStart: minutes })));
      const last = r.stops.length - 1;
      await db.insert(fares).values(
        (Object.entries(r.fare) as [keyof SampleRoute['fare'], number][]).map(([seatClass, amountPaise]) => ({ routeId: id, fromSeq: 0, toSeq: last, seatClass, amountPaise })),
      );
      made.push(`route "${r.name}" (${r.stops.length} stops)`);
    }

    // surcharges
    const existing = new Set((await db.select({ name: surcharges.name }).from(surcharges)).map((s) => s.name));
    const SURCHARGES = [
      { name: 'Pongal 2027', percent: 20, dateFrom: '2027-01-13', dateTo: '2027-01-16', weekdays: null },
      { name: 'Weekend', percent: 10, dateFrom: null, dateTo: null, weekdays: 1 | 64 },
    ];
    for (const s of SURCHARGES) {
      if (existing.has(s.name)) continue;
      await db.insert(surcharges).values({ ...s, isActive: true });
      made.push(`surcharge ${s.name} +${s.percent}%`);
    }

    // schedules and their trips for the next 30 days
    const today = istDateKey(new Date());
    const until = addDays(today, 29);
    for (const s of SCHEDULES) {
      const bus = busId.get(s.bus);
      const route = routeId[s.route];
      if (!bus || !route) continue;
      const [found] = await db
        .select({ id: schedules.id })
        .from(schedules)
        .where(and(eq(schedules.busId, bus), eq(schedules.routeId, route), eq(schedules.departTime, s.time)))
        .limit(1);
      let scheduleId = found?.id;
      if (!scheduleId) {
        const [res] = await db.insert(schedules).values({ busId: bus, routeId: route, departTime: s.time, weekdays: s.weekdays, dateFrom: today, dateTo: until });
        scheduleId = Number(res.insertId);
      }
      const times = expandSchedule({ departTime: s.time, weekdays: s.weekdays, dateFrom: today, dateTo: until }).filter((t) => t.getTime() > Date.now());
      const theirs = await db.select({ at: trips.departAt, routeId: trips.routeId, status: trips.status }).from(trips).where(eq(trips.busId, bus));
      const have = new Set(theirs.map((t) => t.at.getTime()));
      // never two trips of one bus at once: skip a day where the bus is already out (a trip added by hand)
      const minutes = new Map<number, number>();
      for (const r of await db.select({ routeId: stops.routeId, m: stops.minutesFromStart }).from(stops)) minutes.set(r.routeId, Math.max(minutes.get(r.routeId) ?? 0, r.m));
      const span = (at: Date, routeOf: number) => [at.getTime(), at.getTime() + (minutes.get(routeOf) ?? 0) * 60_000] as const;
      const busy = theirs.filter((t) => t.status !== 'cancelled').map((t) => span(t.at, t.routeId));
      const fresh = times.filter((t) => {
        if (have.has(t.getTime())) return false;
        const [a, b] = span(t, route);
        return !busy.some(([c, d]) => a < d && c < b);
      });
      if (fresh.length) {
        await db.insert(trips).values(fresh.map((departAt) => ({ scheduleId, busId: bus, routeId: route, departAt, status: 'scheduled' as const })));
        made.push(`${fresh.length} trips for ${s.bus} at ${s.time}`);
      }
    }

    // staff and customers (skipped when the phone or email already has an account)
    const taken = await db.select({ phone: users.phone, email: users.email }).from(users);
    const phones = new Set(taken.map((u) => u.phone).filter(Boolean));
    const emails = new Set(taken.map((u) => u.email).filter(Boolean));
    const add = async (row: { role: 'conductor' | 'team' | 'customer'; name: string; phone: string; email?: string; busId?: number }) => {
      const phone = normalizePhone(row.phone);
      if (!phone || phones.has(phone) || (row.email && emails.has(row.email))) return;
      const [res] = await db.insert(users).values({
        role: row.role,
        name: row.name,
        phone,
        email: row.email ?? null,
        passwordHash: hash,
        busId: row.busId ?? null,
        canEditUpi: false,
        status: 'active',
      });
      phones.add(phone);
      if (row.email) emails.add(row.email);
      if (row.role !== 'customer') await logActivity(actor, 'create_staff', 'user', Number(res.insertId), { role: row.role }, db);
      made.push(`${row.role} ${row.name}`);
    };
    for (const c of CONDUCTORS) await add({ role: 'conductor', name: c.name, phone: c.phone, busId: busId.get(c.bus) });
    for (const t of TEAM) await add({ role: 'team', ...t });
    for (const c of CUSTOMERS) await add({ role: 'customer', ...c });

    // drivers and cleaners (skipped when that role already has the phone)
    const crewHas = new Set((await db.select({ role: crew.role, phone: crew.phone }).from(crew)).map((c) => `${c.role}:${c.phone}`));
    for (const c of CREW) {
      const phone = normalizePhone(c.phone);
      if (!phone || crewHas.has(`${c.role}:${phone}`)) continue;
      const [res] = await db.insert(crew).values({ role: c.role, name: c.name, phone, licenceNo: c.licenceNo ?? null, status: 'active' });
      crewHas.add(`${c.role}:${phone}`);
      await logActivity(actor, 'create_crew', 'crew', Number(res.insertId), { name: c.name, role: c.role }, db);
      made.push(`${c.role} ${c.name}`);
    }

    // crew on the sample schedules (a driver, the bus's usual conductor, and a cleaner on two), then copied
    // onto their trips still to come that have no crew yet; a schedule or trip given crew by hand keeps it.
    // A bus with no usual conductor gets no crew: borrowing another bus's would put one person on two buses.
    const crewIdOf = new Map((await db.select({ id: crew.id, role: crew.role, phone: crew.phone }).from(crew)).map((c) => [`${c.role}:${c.phone}`, c.id]));
    const conductorRows = await db
      .select({ id: users.id, busId: users.busId })
      .from(users)
      .where(and(eq(users.role, 'conductor'), eq(users.status, 'active')))
      .orderBy(asc(users.id));
    let crewed = 0;
    let crewedTrips = 0;
    for (const [i, s] of SCHEDULES.entries()) {
      const bus = busId.get(s.bus);
      const route = routeId[s.route];
      if (!bus || !route) continue;
      const [sched] = await db
        .select({ id: schedules.id, driverId: schedules.driverId, conductorId: schedules.conductorId, cleanerId: schedules.cleanerId })
        .from(schedules)
        .where(and(eq(schedules.busId, bus), eq(schedules.routeId, route), eq(schedules.departTime, s.time)))
        .limit(1);
      if (!sched) continue;
      let team = { driverId: sched.driverId, conductorId: sched.conductorId, cleanerId: sched.cleanerId };
      if (!team.driverId) {
        const pick = SCHEDULE_CREW[i];
        team = {
          driverId: crewIdOf.get(`driver:${pick.driver}`) ?? null,
          conductorId: conductorRows.find((c) => c.busId === bus)?.id ?? null,
          cleanerId: pick.cleaner ? (crewIdOf.get(`cleaner:${pick.cleaner}`) ?? null) : null,
        };
        if (!team.driverId || !team.conductorId) {
          made.push(`no crew for ${s.bus} at ${s.time}: it has no usual conductor`);
          continue;
        }
        await db.update(schedules).set(team).where(eq(schedules.id, sched.id));
        crewed++;
      }
      const [res] = await db
        .update(trips)
        .set(team)
        .where(
          and(
            eq(trips.scheduleId, sched.id),
            eq(trips.status, 'scheduled'),
            gt(trips.departAt, new Date()),
            isNull(trips.driverId),
            isNull(trips.conductorId),
            isNull(trips.cleanerId),
          ),
        );
      crewedTrips += Number(res.affectedRows ?? 0);
    }
    if (crewed) made.push(`crew on ${crewed} schedules`);
    if (crewedTrips) made.push(`crew on ${crewedTrips} trips`);

    // about a third of the seats already sold on the next trips, so seat counts look lived-in. Real bookings,
    // as the admin's "Payment received" at the desk: their legs go through placeLeg with their stop steps,
    // and the desk shows each with a code and a passenger. Seats with the same part share a booking (3 at most).
    const seller: SessionUser = { id: actor, role: 'admin', name: 'Admin', busId: null };
    const soon = await db
      .select({ id: trips.id, busId: trips.busId, routeId: trips.routeId })
      .from(trips)
      .where(and(eq(trips.status, 'scheduled'), gte(trips.departAt, new Date())))
      .orderBy(trips.departAt)
      .limit(12);
    const soonIds = soon.map((t) => t.id);
    const withLegs = soonIds.length
      ? new Set((await db.select({ trip: seatLegs.tripId }).from(seatLegs).where(inArray(seatLegs.tripId, soonIds))).map((l) => l.trip))
      : new Set<number>();
    let sold = 0;
    let bookingsMade = 0;
    const skipped: string[] = [];
    for (const t of soon) {
      if (withLegs.has(t.id)) continue;
      const busSeats = await db.select({ label: seats.label, isQuota: seats.isQuota }).from(seats).where(eq(seats.busId, t.busId)).orderBy(asc(seats.id));
      const [{ count: stopCount }] = await countStops(db, t.routeId);
      const last = stopCount - 1;
      // every third seat, starting at a different one on each trip (never a quota seat: the conductor sells those)
      const pick = busSeats.filter((s, i) => (i + t.id) % 3 === 0 && !s.isQuota).slice(0, Math.ceil(busSeats.length * 0.35));
      if (!pick.length || last < 1) continue;
      const parts = new Map<string, { fromSeq: number; toSeq: number; labels: string[] }>();
      pick.forEach((s, i) => {
        let fromSeq = i % 4 === 3 ? 1 : 0;
        let toSeq = i % 5 === 4 ? Math.max(1, last - 1) : last;
        if (fromSeq >= toSeq) [fromSeq, toSeq] = [0, last];
        const key = `${fromSeq}-${toSeq}`;
        const part = parts.get(key) ?? { fromSeq, toSeq, labels: [] };
        part.labels.push(s.label);
        parts.set(key, part);
      });
      for (const part of parts.values()) {
        for (let at = 0; at < part.labels.length; at += 3) {
          const labels = part.labels.slice(at, at + 3);
          const who = CUSTOMERS[bookingsMade % CUSTOMERS.length];
          try {
            await holdSeats(
              {
                tripId: t.id,
                fromSeq: part.fromSeq,
                toSeq: part.toSeq,
                passengers: labels.map((_, k) => SAMPLE_PASSENGERS[(bookingsMade + k) % SAMPLE_PASSENGERS.length]),
                seats: labels.map((label, k) => ({ label, passenger: k })),
                phone: who.phone,
                email: who.email,
                paid: {},
              },
              seller,
              new Date(),
              db,
            );
            bookingsMade++;
            sold += labels.length;
          } catch (error) {
            if (!(error instanceof BookingError)) throw error;
            skipped.push(`trip ${t.id} ${labels.join(', ')}: ${error.message}`);
          }
        }
      }
    }
    if (sold) made.push(`${sold} seats sold on the next trips, in ${bookingsMade} bookings`);

    for (const s of skipped.slice(0, 5)) made.push(`not sold: ${s}`);

    // the rest of the demo: settings, UPI IDs, agents, 30 days of sales, enquiries in every state, chats,
    // payments to check, seat requests, commission and cancellations (scripts/seed-demo-activity.ts)
    await seedActivity({
      db,
      adminId: actor,
      password: DEMO_PASSWORD,
      schedules: SCHEDULES.flatMap((s) => {
        const bus = busId.get(s.bus);
        const route = routeId[s.route];
        return bus && route ? [{ busId: bus, routeId: route, time: s.time, weekdays: s.weekdays }] : [];
      }),
      routeIds: routeId,
      made,
    });

    console.log(made.length ? `Added:\n  ${made.join('\n  ')}` : 'Nothing to add: the sample data is already there.');
    console.log(`\nDemo staff and customers sign in with their phone or email and the password ${DEMO_PASSWORD}`);
  } finally {
    await pool.end();
  }
}

async function countStops(database: Db, route: number) {
  const rows = await database.select({ seq: stops.seq }).from(stops).where(eq(stops.routeId, route));
  return [{ count: rows.length }];
}

main()
  .catch((error: unknown) => {
    const e = error as { code?: string; message?: string; cause?: { message?: string } };
    console.error(e?.code ? `Database error ${e.code}` : (e?.message ?? String(error)));
    if (e?.cause?.message) console.error(e.cause.message);
    process.exitCode = 1;
  })
  // the server functions may have opened the app's own pool too: nothing is left to wait for
  .finally(() => process.exit(process.exitCode ?? 0));
