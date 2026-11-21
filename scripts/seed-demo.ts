/*
 * Sample data for trying the booking side: buses of each type, three Tamil Nadu routes with stops and fares,
 * surcharges, daily trips for the next 30 days, conductors, a ticket-team member, customers and a few booked
 * seats so the figures are not all zero.
 *
 *   npm run seed:demo
 *
 * Safe to run again: anything that already exists (by bus code, route name, phone or email, trip time) is
 * left alone. Demo staff and customers share one password, printed at the end. Development data only.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { connect, type Db } from '@/lib/db/client';
import { buses, fares, routes, schedules, seatLegs, seats, stops, surcharges, trips, users } from '@/lib/db/schema';
import { expandSchedule } from '@/lib/domain/schedule';
import { env } from '@/lib/env';
import { istDateKey } from '@/lib/format';
import { logActivity } from '@/lib/server/activity';
import { hashPassword, normalizePhone } from '@/lib/server/users';

const DEMO_PASSWORD = 'BusRadio@Demo1';

type SeatRow = { label: string; kind: 'seater' | 'sleeper'; deck: 'main' | 'lower' | 'upper'; row: number; col: number };

/** 2+2 seats on the main deck: columns 0,1 | aisle 2 | 3,4. */
function seater22(rows: number): SeatRow[] {
  const out: SeatRow[] = [];
  let n = 1;
  for (let r = 0; r < rows; r++) for (const c of [0, 1, 3, 4]) out.push({ label: `S${n++}`, kind: 'seater', deck: 'main', row: r, col: c });
  return out;
}
/** 2+1 sleepers on both decks: single berth on the left, aisle, double berth on the right. */
function sleeper21(rows: number): SeatRow[] {
  const out: SeatRow[] = [];
  for (const deck of ['lower', 'upper'] as const) {
    let n = 1;
    const p = deck === 'lower' ? 'L' : 'U';
    for (let r = 0; r < rows; r++) for (const c of [0, 2, 3]) out.push({ label: `${p}${n++}`, kind: 'sleeper', deck, row: r, col: c });
  }
  return out;
}
/** Seater + sleeper: 2+1 seats below, 2+1 berths above. */
function mixed(seatRows: number, berthRows: number): SeatRow[] {
  const out: SeatRow[] = [];
  let n = 1;
  for (let r = 0; r < seatRows; r++) for (const c of [0, 2, 3]) out.push({ label: `S${n++}`, kind: 'seater', deck: 'main', row: r, col: c });
  n = 1;
  for (let r = 0; r < berthRows; r++) for (const c of [0, 2, 3]) out.push({ label: `U${n++}`, kind: 'sleeper', deck: 'upper', row: r, col: c });
  return out;
}

const BUSES = [
  { code: 'bus_102', name: 'Kaveri Express', amenities: ['AC', 'Charging point', 'Blanket', 'Water bottle', 'Reading light'], layout: sleeper21(6) },
  { code: 'bus_103', name: 'Vaigai Day Liner', amenities: ['Charging point', 'Water bottle'], layout: seater22(10) },
  { code: 'bus_104', name: 'Kongu Comfort', amenities: ['AC', 'Charging point', 'Blanket', 'CCTV', 'GPS tracking'], layout: mixed(8, 6) },
];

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

// bus code → route index, IST departure time, weekday mask (127 = every day, 126 = Mon to Sat)
const SCHEDULES = [
  { bus: 'bus_101', route: 0, time: '21:30', weekdays: 127 },
  { bus: 'bus_102', route: 0, time: '22:15', weekdays: 127 },
  { bus: 'bus_104', route: 1, time: '21:00', weekdays: 126 },
  { bus: 'bus_103', route: 2, time: '07:00', weekdays: 127 },
];

const CONDUCTORS = [
  { name: 'Murugan K', phone: '9840023451', bus: 'bus_102' },
  { name: 'Karthik R', phone: '9840023452', bus: 'bus_103' },
  { name: 'Vijay S', phone: '9840023453', bus: 'bus_104' },
];
const TEAM = [{ name: 'Priya Shankar', phone: '9840023460', email: 'priya@bustickets.com' }];
const CUSTOMERS = [
  { name: 'Arun Prakash', phone: '9876543210', email: 'arun@example.com' },
  { name: 'Lakshmi Narayanan', phone: '9876543211', email: 'lakshmi@example.com' },
  { name: 'Fathima Begum', phone: '9876543212', email: 'fathima@example.com' },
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
      if (busId.has(b.code)) continue;
      const [res] = await db.insert(buses).values({ code: b.code, name: b.name, amenities: b.amenities, isActive: true });
      const id = Number(res.insertId);
      busId.set(b.code, id);
      await db.insert(seats).values(b.layout.map((s) => ({ ...s, busId: id, isQuota: false })));
      await logActivity(actor, 'create_bus', 'bus', id, { code: b.code }, db);
      await logActivity(actor, 'save_layout', 'bus', id, { seats: b.layout.length }, db);
      made.push(`bus ${b.code} (${b.layout.length} seats)`);
    }

    // routes, stops and full-route fares (other parts of a route are worked out from these)
    const routeId: number[] = [];
    for (const r of ROUTES) {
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
        (Object.entries(r.fare) as [keyof typeof r.fare, number][]).map(([seatClass, amountPaise]) => ({ routeId: id, fromSeq: 0, toSeq: last, seatClass, amountPaise })),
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
      const have = new Set(
        (await db.select({ at: trips.departAt }).from(trips).where(eq(trips.busId, bus))).map((t) => t.at.getTime()),
      );
      const fresh = times.filter((t) => !have.has(t.getTime()));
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
      if (row.role === 'conductor' && row.busId) {
        const [busy] = await db.select({ id: users.id }).from(users).where(and(eq(users.role, 'conductor'), eq(users.busId, row.busId), eq(users.status, 'active'))).limit(1);
        if (busy) return;
      }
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

    // a few seats already sold on the next three days' trips, so seat counts look lived-in
    const soon = await db
      .select({ id: trips.id, busId: trips.busId, routeId: trips.routeId })
      .from(trips)
      .where(eq(trips.status, 'scheduled'))
      .orderBy(trips.departAt)
      .limit(12);
    const soonIds = soon.map((t) => t.id);
    const withLegs = soonIds.length
      ? new Set((await db.select({ trip: seatLegs.tripId }).from(seatLegs).where(inArray(seatLegs.tripId, soonIds))).map((l) => l.trip))
      : new Set<number>();
    let sold = 0;
    for (const t of soon) {
      if (withLegs.has(t.id)) continue;
      const busSeats = await db.select({ id: seats.id }).from(seats).where(eq(seats.busId, t.busId));
      const [{ count: stopCount }] = await countStops(db, t.routeId);
      const last = stopCount - 1;
      const pick = busSeats.filter((_, i) => i % 3 === 0).slice(0, Math.ceil(busSeats.length * 0.35));
      if (!pick.length || last < 1) continue;
      await db.insert(seatLegs).values(
        pick.map((s, i) => ({ tripId: t.id, seatId: s.id, fromSeq: i % 4 === 3 ? 1 : 0, toSeq: i % 5 === 4 ? Math.max(1, last - 1) : last, kind: 'booked' as const, createdBy: actor })),
      );
      sold += pick.length;
    }
    if (sold) made.push(`${sold} seats sold on the next trips`);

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

main().catch((error: unknown) => {
  const e = error as { code?: string; message?: string };
  console.error(e?.code ? `Database error ${e.code}` : (e?.message ?? String(error)));
  process.exitCode = 1;
});
