/*
 * The lived-in half of the demo data, run by scripts/seed-demo.ts after the buses, routes, trips and staff:
 * settings, UPI IDs, more customers, agents, 30 days of sold trips and the coming week, enquiries in every
 * state with their chats, payment screenshots, seat requests, commission and cancellations.
 *
 * Everything goes through the app's own server functions (holdSeats, createEnquiry, claimEnquiry,
 * postScreenshot, confirmPayment, approveCancellation...), so every row follows the app's rules. Past
 * sales are made by handing those functions the time they happened at (`now`), never by hand.
 *
 * Safe to run again: each part looks for its own marker first (a phone, a UPI ID, a demo email on an
 * enquiry or booking, a booking per trip with a `t<trip>.rider` email) and adds nothing when it is there.
 * Fake data only: example.com emails, 98400xxxxx phones. Development data only.
 */
import { and, asc, eq, gt, inArray, isNull, like, lt, ne, sql } from 'drizzle-orm';
import sharp from 'sharp';
import type { Db } from '@/lib/db/client';
import {
  agentProfiles,
  bookings,
  commissionPayouts,
  enquiries,
  notifications,
  paymentProofs,
  payRequests,
  schedules,
  seatLegs,
  seatRequests,
  stops,
  trips,
  upiIds,
  users,
} from '@/lib/db/schema';
// the hooks the app's actions load: ticketing an enquiry, commission, pay cards, proofs and their notices
import '@/lib/server/enquiry-desk';
import '@/lib/server/payment-hooks';
import { approveAgent, setAgentCommission, setAgentStatus, signUpAgent } from '@/lib/server/agents';
import { approveCancellation, declineCancellation, recordRefund, requestCancellation } from '@/lib/server/cancellations';
import { openThread, postScreenshot, postText } from '@/lib/server/chat';
import { payOut } from '@/lib/server/commission';
import { cancelMyEnquiry, createEnquiry } from '@/lib/server/enquiries';
import { claimEnquiry } from '@/lib/server/enquiry-queue';
import { BookingError, busSeats, confirmBooking, holdSeats, legsBySeat, sweepExpired } from '@/lib/server/holds';
import { createPayRequest } from '@/lib/server/pay';
import { confirmPayment } from '@/lib/server/payments';
import { decideRequest } from '@/lib/server/requests';
import { getSettings, saveSettings } from '@/lib/server/settings';
import { saveUpiId, setUpiFlags } from '@/lib/server/upi';
import { signUpCustomer } from '@/lib/server/users';
import { SUGGESTED_QUESTIONS as Q } from '@/lib/domain/chat';
import { expandSchedule } from '@/lib/domain/schedule';
import { seatState } from '@/lib/domain/segments';
import { istDateKey } from '@/lib/format';
import type { SessionUser } from '@/lib/roles';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** The demo staff from scripts/seed-demo.ts (they sign in with the demo password). */
const DEMO_TEAM_PHONE = '9840023460';
const DEMO_CONDUCTOR_PHONES = ['9840023454', '9840023451', '9840023452', '9840023453'];
/** Live demo holds and the agents' window are stretched to this, the longest an admin can set, so the owner has time to try them. */
const DEMO_WINDOW_MS = 120 * MIN;

export type ActivityContext = {
  db: Db;
  adminId: number;
  password: string;
  /** The sample schedules as ids: which bus runs which route when. */
  schedules: { busId: number; routeId: number; time: string; weekdays: number }[];
  /** ALL_ROUTES order: 0 Chennai→Madurai, 1 Chennai→Coimbatore, 2 Bengaluru→Chennai, 3 Madurai→Chennai, 4 Coimbatore→Chennai, 5 Chennai→Bengaluru. */
  routeIds: number[];
  made: string[];
};

type TripRow = { id: number; busId: number; routeId: number; departAt: Date; conductorId: number | null };
type Person = { name: string; age: number; gender: 'male' | 'female' };
type Customer = SessionUser & { phone: string; email: string };

/* ---------- small helpers ---------- */

let seedState = 20261126;
/** A repeatable random number in [0, 1): the same run makes the same choices. */
function rand(): number {
  seedState = (seedState * 1103515245 + 12345) % 2147483648;
  return seedState / 2147483648;
}
const pick = <T>(list: T[]): T => list[Math.floor(rand() * list.length)];
const between = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
function shuffle<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
/** A 12-digit UPI reference, different for every n (n × a prime, modulo 9×10¹¹, is one-to-one). */
const utrFor = (n: number) => String(100_000_000_000 + ((n * 982_451_653 + 123_456_789) % 900_000_000_000));
const ago = (ms: number) => new Date(Date.now() - ms);
const later = (d: Date, ms: number) => new Date(d.getTime() + ms);

const FIRST = ['Karthik', 'Meena', 'Selvi', 'Ravi', 'Divya', 'Suresh', 'Anitha', 'Bala', 'Gayathri', 'Prakash', 'Janani', 'Mohan', 'Priya', 'Saravanan', 'Lavanya', 'Ganesh', 'Uma', 'Arjun', 'Kavya', 'Dinesh', 'Shalini', 'Manoj', 'Keerthana', 'Vel', 'Pooja', 'Ashok', 'Nithya', 'Rahul', 'Bhavani', 'Siva'];
const LAST = ['Raman', 'Sundar', 'Murugan', 'Chandran', 'Krishnan', 'Babu', 'Pandian', 'Iyer', 'Natarajan', 'Rajan', 'Shankar', 'Gopal', 'Kannan', 'Velu', 'Arumugam'];
const FEMALE = new Set(['Meena', 'Selvi', 'Divya', 'Anitha', 'Gayathri', 'Janani', 'Priya', 'Lavanya', 'Uma', 'Kavya', 'Shalini', 'Keerthana', 'Pooja', 'Nithya', 'Bhavani']);
function people(n: number): Person[] {
  return Array.from({ length: n }, () => {
    const first = pick(FIRST);
    return { name: `${first} ${pick(LAST)}`, age: between(19, 68), gender: FEMALE.has(first) ? 'female' : 'male' };
  });
}

/** The bus's seats free for this run right now (or at `at`), in a shuffled order; quota seats only when asked. */
async function freeSeats(db: Db, trip: TripRow, from: number, to: number, at: Date, quota = false): Promise<string[]> {
  const [bySeat, legs] = await Promise.all([busSeats(trip.busId, db), legsBySeat(trip.id, db)]);
  const free = [...bySeat.values()]
    .filter((s) => (quota || !s.isQuota) && seatState(legs.get(s.id) ?? [], { from, to }, at).state === 'free')
    .sort((a, b) => a.id - b.id)
    .map((s) => s.label);
  return shuffle(free);
}

async function enquiryByEmail(db: Db, email: string): Promise<number | null> {
  const [e] = await db.select({ id: enquiries.id }).from(enquiries).where(eq(enquiries.email, email)).limit(1);
  return e?.id ?? null;
}

async function bookingOfEnquiry(db: Db, enquiryId: number) {
  const [b] = await db
    .select({ id: bookings.id, code: bookings.code, totalPaise: bookings.totalPaise, status: bookings.status })
    .from(bookings)
    .where(eq(bookings.enquiryId, enquiryId))
    .orderBy(sql`${bookings.id} desc`)
    .limit(1);
  return b ?? null;
}

/** A small PNG that looks like a UPI app's "payment successful" screen. */
async function paymentPng(amount: string, vpa: string, utr: string, note: string): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="560">
  <rect width="360" height="560" fill="#f3f5f7"/>
  <rect width="360" height="190" fill="#127a49"/>
  <circle cx="180" cy="82" r="34" fill="#ffffff"/>
  <path d="M163 83 l12 12 l23 -25" stroke="#127a49" stroke-width="7" fill="none" stroke-linecap="round"/>
  <text x="180" y="156" font-family="Arial, sans-serif" font-size="21" fill="#ffffff" text-anchor="middle">Payment successful</text>
  <text x="180" y="250" font-family="Arial, sans-serif" font-size="38" font-weight="bold" fill="#111111" text-anchor="middle">Rs. ${amount}</text>
  <text x="180" y="292" font-family="Arial, sans-serif" font-size="16" fill="#444444" text-anchor="middle">Paid to Bus Radio Travels</text>
  <text x="180" y="316" font-family="Arial, sans-serif" font-size="15" fill="#666666" text-anchor="middle">${vpa}</text>
  <line x1="30" y1="350" x2="330" y2="350" stroke="#d8dde2"/>
  <text x="30" y="385" font-family="Arial, sans-serif" font-size="14" fill="#666666">UPI Ref No.</text>
  <text x="330" y="385" font-family="Arial, sans-serif" font-size="14" fill="#111111" text-anchor="end">${utr}</text>
  <text x="30" y="415" font-family="Arial, sans-serif" font-size="14" fill="#666666">Note</text>
  <text x="330" y="415" font-family="Arial, sans-serif" font-size="14" fill="#111111" text-anchor="end">${note}</text>
</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

const rupees = (paise: number) => (paise / 100).toLocaleString('en-IN');

/* ---------- the run ---------- */

export async function seedActivity(ctx: ActivityContext): Promise<void> {
  const { db, made } = ctx;
  const now = new Date();
  const [adminRow] = await db.select({ name: users.name }).from(users).where(eq(users.id, ctx.adminId)).limit(1);
  const admin: SessionUser = { id: ctx.adminId, role: 'admin', name: adminRow?.name ?? 'Admin', busId: null };
  const [teamRow] = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(and(eq(users.role, 'team'), eq(users.status, 'active')))
    // the demo's own team member (Priya, who signs in with the demo password) when she is there
    .orderBy(sql`${users.phone} = ${DEMO_TEAM_PHONE} desc`, asc(users.id))
    .limit(1);
  if (!teamRow) throw new Error('No ticket-team member: the demo needs one.');
  const team: SessionUser = { id: teamRow.id, role: 'team', name: teamRow.name, busId: null };

  /* settings: business details, the notice banner, UPI rotation */
  const settingsBefore = JSON.stringify(await getSettings(db));
  const settingsAfter = await saveSettings(
    {
      businessName: 'Bus Radio',
      supportPhone: '9840012345',
      supportEmail: 'support@example.com',
      officeAddress: '12 Station Road, Koyambedu\nChennai 600107, Tamil Nadu',
      gstin: '33ABCDE1234F1Z5',
      noticeOn: true,
      noticeText: 'Pongal rush: book early, buses fill fast.',
      upiRotation: true,
    },
    admin.id,
    db,
  );
  if (JSON.stringify(settingsAfter) !== settingsBefore) made.push('settings: business details, notice banner on, UPI rotation on');

  /* UPI IDs: three demo IDs, the first locked */
  const UPI = [
    { vpa: 'busradio.demo1@okaxis', payee: 'Bus Radio Travels', label: 'Main (Axis)', lock: true },
    { vpa: 'busradio.demo2@okicici', payee: 'Bus Radio Travels', label: 'Second (ICICI)', lock: false },
    { vpa: 'busradio.demo3@oksbi', payee: 'Bus Radio Travels', label: 'Weekend (SBI)', lock: false },
  ];
  for (const u of UPI) {
    const [have] = await db.select({ id: upiIds.id }).from(upiIds).where(eq(upiIds.vpa, u.vpa)).limit(1);
    if (have) continue;
    const id = await saveUpiId({ vpa: u.vpa, payee: u.payee, label: u.label }, admin, db);
    if (u.lock) await setUpiFlags(id, { isLocked: true }, admin, db);
    made.push(`UPI ID ${u.vpa}${u.lock ? ' (locked)' : ''}`);
  }
  const upiRows = await db.select({ id: upiIds.id, vpa: upiIds.vpa }).from(upiIds).where(inArray(upiIds.vpa, UPI.map((u) => u.vpa)));

  /* customers: more people to send enquiries */
  const NEW_CUSTOMERS = [
    { name: 'Deepa Ramesh', phone: '9840051201', email: 'deepa.r@example.com' },
    { name: 'Vignesh Kumar', phone: '9840051202', email: 'vignesh.k@example.com' },
    { name: 'Revathi Subramanian', phone: '9840051203', email: 'revathi.s@example.com' },
    { name: 'Imran Khan', phone: '9840051204', email: 'imran.k@example.com' },
    { name: 'Sangeetha Mohan', phone: '9840051205', email: 'sangeetha.m@example.com' },
    { name: 'Harish Babu', phone: '9840051206', email: 'harish.b@example.com' },
    { name: 'Nandhini Prakash', phone: '9840051207', email: 'nandhini.p@example.com' },
    { name: 'Joseph Antony', phone: '9840051208', email: 'joseph.a@example.com' },
  ];
  for (const c of NEW_CUSTOMERS) {
    const [have] = await db.select({ id: users.id }).from(users).where(eq(users.email, c.email)).limit(1);
    if (have) continue;
    await signUpCustomer({ ...c, password: ctx.password }, db);
    made.push(`customer ${c.name}`);
  }
  const custRows = await db
    .select({ id: users.id, name: users.name, phone: users.phone, email: users.email })
    .from(users)
    .where(and(eq(users.role, 'customer'), eq(users.status, 'active'), like(users.email, '%@example.com')))
    .orderBy(asc(users.id));
  const customers: Customer[] = custRows.map((c) => ({ id: c.id, role: 'customer', name: c.name, busId: null, phone: c.phone ?? '', email: c.email ?? '' }));
  const cust = (email: string) => {
    const c = customers.find((x) => x.email === email);
    if (!c) throw new Error(`demo customer ${email} is missing`);
    return c;
  };

  /* agents: four approved, one waiting, one switched off (after the history, so he has some) */
  const AGENTS = [
    { name: 'Ramesh Kumar', phone: '9840045601', email: 'ramesh.agent@example.com', city: 'Chennai', businessName: 'Ramesh Travels', address: '45 Poonamallee High Road, Koyambedu, Chennai', bps: 500, state: 'active' },
    { name: 'Saravanan M', phone: '9840045602', email: 'saravanan.agent@example.com', city: 'Trichy', businessName: 'Rockfort Tours', address: '8 Williams Road, Cantonment, Trichy', bps: 400, state: 'active' },
    { name: 'Kavitha R', phone: '9840045603', email: 'kavitha.agent@example.com', city: 'Madurai', businessName: 'Meenakshi Travels', address: '21 Town Hall Road, Madurai', bps: 600, state: 'active' },
    { name: 'Naveen Gowda', phone: '9840045604', email: 'naveen.agent@example.com', city: 'Bengaluru', businessName: 'Garden City Holidays', address: '3rd Cross, Gandhinagar, Bengaluru', bps: 450, state: 'active' },
    { name: 'Senthil Nathan', phone: '9840045605', email: 'senthil.agent@example.com', city: 'Coimbatore', businessName: 'Kovai Travel Point', address: '102 Cross Cut Road, Gandhipuram, Coimbatore', bps: null, state: 'pending' },
    { name: 'Mohan Raj', phone: '9840045606', email: 'mohan.agent@example.com', city: 'Salem', businessName: 'Salem Express Tours', address: '14 Omalur Main Road, Salem', bps: 350, state: 'disabled' },
  ] as const;
  for (const a of AGENTS) {
    const [have] = await db.select({ id: users.id }).from(users).where(eq(users.email, a.email)).limit(1);
    if (have) continue;
    const id = await signUpAgent({ name: a.name, phone: a.phone, email: a.email, password: ctx.password, city: a.city, businessName: a.businessName, address: a.address }, db);
    if (a.state !== 'pending') {
      await approveAgent(id, { verifiedByCall: true }, admin.id, db);
      if (a.bps !== null) await setAgentCommission(id, a.bps, admin.id, db);
    }
    made.push(`agent ${a.name}, ${a.city} (${a.state === 'pending' ? 'waiting for approval' : `${(a.bps ?? 0) / 100} %`})`);
  }
  const agentRows = await db
    .select({ id: users.id, name: users.name, status: users.status, email: users.email, city: agentProfiles.city })
    .from(users)
    .innerJoin(agentProfiles, eq(agentProfiles.userId, users.id))
    .where(inArray(users.email, AGENTS.map((a) => a.email)));
  const agentOf = (email: string): SessionUser & { city: string; status: string } => {
    const a = agentRows.find((r) => r.email === email);
    if (!a) throw new Error(`demo agent ${email} is missing`);
    return { id: a.id, role: 'agent', name: a.name, busId: null, city: a.city, status: a.status };
  };
  const ramesh = agentOf('ramesh.agent@example.com');
  const saravanan = agentOf('saravanan.agent@example.com');
  const kavitha = agentOf('kavitha.agent@example.com');
  const naveen = agentOf('naveen.agent@example.com');
  const mohan = agentOf('mohan.agent@example.com');

  /* stops and conductors */
  const stopRows = await db.select({ routeId: stops.routeId, seq: stops.seq, city: stops.city, minutes: stops.minutesFromStart }).from(stops).orderBy(asc(stops.seq));
  const stopsOf = (routeId: number) => stopRows.filter((s) => s.routeId === routeId);
  const lastSeq = (routeId: number) => Math.max(...stopsOf(routeId).map((s) => s.seq));
  const minutesAt = (routeId: number, seq: number) => stopsOf(routeId).find((s) => s.seq === seq)?.minutes ?? 0;
  const conductorRows = await db.select({ id: users.id, name: users.name, busId: users.busId }).from(users).where(eq(users.role, 'conductor'));
  const demoConductorIds = new Set(
    (await db.select({ id: users.id }).from(users).where(and(eq(users.role, 'conductor'), eq(users.status, 'active'), inArray(users.phone, DEMO_CONDUCTOR_PHONES)))).map((c) => c.id),
  );
  const conductorUser = (id: number): SessionUser => {
    const c = conductorRows.find((r) => r.id === id);
    return { id, role: 'conductor', name: c?.name ?? 'Conductor', busId: c?.busId ?? null };
  };

  /* ---------- trips in the last 30 days ---------- */

  const today = istDateKey(now);
  const addDays = (key: string, n: number) => {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
  };
  const from30 = addDays(today, -30);
  let pastTrips = 0;
  const spanMin = new Map<number, number>();
  for (const s of stopRows) spanMin.set(s.routeId, Math.max(spanMin.get(s.routeId) ?? 0, s.minutes));
  for (const s of ctx.schedules) {
    const [sched] = await db
      .select({ id: schedules.id, dateFrom: schedules.dateFrom, driverId: schedules.driverId, conductorId: schedules.conductorId, cleanerId: schedules.cleanerId })
      .from(schedules)
      .where(and(eq(schedules.busId, s.busId), eq(schedules.routeId, s.routeId), eq(schedules.departTime, s.time)))
      .limit(1);
    if (!sched) continue;
    const times = expandSchedule({ departTime: s.time, weekdays: s.weekdays, dateFrom: from30, dateTo: today }).filter((t) => t.getTime() < now.getTime());
    const theirs = await db.select({ at: trips.departAt, routeId: trips.routeId, status: trips.status }).from(trips).where(eq(trips.busId, s.busId));
    const have = new Set(theirs.map((t) => t.at.getTime()));
    const span = (at: Date, routeOf: number) => [at.getTime(), at.getTime() + (spanMin.get(routeOf) ?? 0) * MIN] as const;
    const busy = theirs.filter((t) => t.status !== 'cancelled').map((t) => span(t.at, t.routeId));
    const fresh = times.filter((t) => {
      if (have.has(t.getTime())) return false;
      const [a, b] = span(t, s.routeId);
      return !busy.some(([c, d]) => a < d && c < b);
    });
    if (fresh.length) {
      await db.insert(trips).values(
        fresh.map((departAt) => ({
          scheduleId: sched.id,
          busId: s.busId,
          routeId: s.routeId,
          departAt,
          status: 'scheduled' as const,
          driverId: sched.driverId,
          conductorId: sched.conductorId,
          cleanerId: sched.cleanerId,
        })),
      );
      pastTrips += fresh.length;
    }
    // the schedule has run since the first of those trips
    if (sched.dateFrom > from30) await db.update(schedules).set({ dateFrom: from30 }).where(eq(schedules.id, sched.id));
  }
  if (pastTrips) made.push(`${pastTrips} trips over the last 30 days`);

  /* ---------- selling: past 30 days and the coming week ---------- */

  const sampleBusIds = [...new Set(ctx.schedules.map((s) => s.busId))];
  const sampleRouteIds = [...new Set(ctx.schedules.map((s) => s.routeId))];
  const allTrips: TripRow[] = await db
    .select({ id: trips.id, busId: trips.busId, routeId: trips.routeId, departAt: trips.departAt, conductorId: trips.conductorId })
    .from(trips)
    .where(
      and(
        eq(trips.status, 'scheduled'),
        inArray(trips.busId, sampleBusIds),
        inArray(trips.routeId, sampleRouteIds),
        gt(trips.departAt, new Date(Date.parse(`${from30}T00:00:00+05:30`))),
        lt(trips.departAt, later(now, 8 * DAY)),
      ),
    )
    .orderBy(asc(trips.departAt));
  const doneTrips = new Set(
    (await db.selectDistinct({ tripId: bookings.tripId }).from(bookings).where(like(bookings.email, 't%.rider%@example.com'))).map((r) => r.tripId),
  );
  const activeAgents = [ramesh, saravanan, kavitha, naveen, mohan].filter((a) => a.status === 'active');
  const agentsFor = (routeId: number, from: number, to: number) => {
    const cities = [stopsOf(routeId).find((s) => s.seq === from)?.city, stopsOf(routeId).find((s) => s.seq === to)?.city].map((c) => c?.toLowerCase());
    return activeAgents.filter((a) => cities.includes(a.city.toLowerCase()));
  };
  const upiCycle = () => upiRows[between(0, upiRows.length - 1)]?.id ?? null;

  const notesBefore = (await db.select({ n: sql<number>`coalesce(max(${notifications.id}), 0)` }).from(notifications))[0].n;
  const counts = { trips: 0, bookings: 0, seats: 0, fromEnquiry: 0, viaAgent: 0, conductor: 0, failed: 0 };
  const failures: string[] = [];

  for (const trip of allTrips) {
    if (doneTrips.has(trip.id)) continue;
    // each trip's own choices, so a run again decides the same for a trip it left empty
    seedState = 1 + ((trip.id * 7919) % 2147483647);
    const past = trip.departAt.getTime() < now.getTime();
    // the coming week sells only until a couple of hours before the bus leaves
    if (!past && trip.departAt.getTime() < now.getTime() + 2 * HOUR) continue;
    const last = lastSeq(trip.routeId);
    const all = await freeSeats(db, trip, 0, last, now, true);
    const seatTotal = (await busSeats(trip.busId, db)).size;
    const dow = new Date(trip.departAt.getTime() + 5.5 * HOUR).getUTCDay();
    const weekend = dow === 5 || dow === 6 || dow === 0;
    // fuller at weekends; the coming week fills less the further out it is
    const daysOut = (trip.departAt.getTime() - now.getTime()) / DAY;
    let fill = (weekend ? 0.55 : 0.32) + rand() * 0.25;
    if (!past) fill *= Math.max(0.35, 1 - daysOut / 9);
    const target = Math.round(seatTotal * fill) - (seatTotal - all.length);
    if (target <= 0) continue;
    let placed = 0;
    let k = 0;
    while (placed < target && k < 30) {
      k++;
      const first = k === 1;
      // the trip's conductor sells on the road (past trips only), from a stop after the first
      const conductorSale = past && !first && trip.conductorId !== null && rand() < 0.22;
      let from = 0;
      let to = last;
      const shape = rand();
      if (conductorSale) from = between(1, last - 1);
      else if (shape < 0.15) to = last - 1;
      else if (shape < 0.25) from = 1;
      const n = Math.min(target - placed, rand() < 0.5 ? 1 : rand() < 0.7 ? 2 : 3);
      const sellAt = conductorSale
        ? later(trip.departAt, (minutesAt(trip.routeId, from) + between(5, 20)) * MIN)
        : past
          ? new Date(trip.departAt.getTime() - between(3, 96) * HOUR)
          : new Date(Math.min(now.getTime() - between(20, 60 * 60) * MIN, trip.departAt.getTime() - 3 * HOUR));
      if (sellAt.getTime() >= now.getTime()) continue;
      const labels = (await freeSeats(db, trip, from, to, sellAt, conductorSale)).slice(0, n);
      if (labels.length === 0) break;
      const passengers = people(labels.length);
      const email = `t${trip.id}.rider${k}@example.com`;
      const phone = `98400${String(60000 + ((trip.id * 37 + k * 11) % 40000)).padStart(5, '0')}`;
      try {
        if (conductorSale) {
          const conductor = conductorUser(trip.conductorId!);
          const h = await holdSeats({ tripId: trip.id, fromSeq: from, toSeq: to, passengers, seats: labels.map((label, i) => ({ label, passenger: i })), phone, email }, conductor, sellAt, db);
          await confirmBooking(h.bookingId, { utr: utrFor(h.bookingId * 10 + 1), upiId: rand() < 0.6 ? upiCycle() : null }, conductor, later(sellAt, 3 * MIN), db);
          counts.conductor++;
        } else if (!first && rand() < 0.3) {
          // a customer's enquiry: an agent of the city picks it up first, else the team once the agents' time is up
          const who = pick(customers);
          const { id: enquiryId } = await createEnquiry({ tripId: trip.id, fromSeq: from, toSeq: to, seats: labels, passengers, phone: who.phone, email: who.email }, who.id, sellAt, db);
          const [e] = await db.select({ route: enquiries.route, teamAt: enquiries.teamAt }).from(enquiries).where(eq(enquiries.id, enquiryId)).limit(1);
          const agents = agentsFor(trip.routeId, from, to);
          const byAgent = e.route === 'agents' && agents.length > 0 && rand() < 0.55;
          const agent = byAgent ? pick(agents) : null;
          const claimAt = agent ? later(sellAt, between(2, 4) * MIN) : later(new Date(Math.max(e.teamAt.getTime(), sellAt.getTime())), between(1, 25) * MIN);
          await claimEnquiry(enquiryId, agent ?? team, claimAt, db);
          const seller = agent ? admin : team;
          const holdAt = later(claimAt, between(2, 6) * MIN);
          const h = await holdSeats(
            { tripId: trip.id, fromSeq: from, toSeq: to, passengers, seats: labels.map((label, i) => ({ label, passenger: i })), phone: who.phone, email: who.email, enquiryId, agentId: agent?.id ?? null },
            seller,
            holdAt,
            db,
          );
          await createPayRequest(h.bookingId, seller, later(holdAt, MIN), db);
          await confirmBooking(h.bookingId, { utr: utrFor(h.bookingId * 10 + 1) }, seller, later(holdAt, between(4, 15) * MIN), db);
          counts.fromEnquiry++;
          if (agent) counts.viaAgent++;
        } else {
          // at the desk: admin or the team, sometimes for an agent's customer
          const seller = rand() < 0.5 ? admin : team;
          const agents = agentsFor(trip.routeId, from, to);
          const agent = !first && agents.length > 0 && rand() < 0.25 ? pick(agents) : null;
          const h = await holdSeats(
            { tripId: trip.id, fromSeq: from, toSeq: to, passengers, seats: labels.map((label, i) => ({ label, passenger: i })), phone, email, agentId: agent?.id ?? null },
            seller,
            sellAt,
            db,
          );
          const usePayLink = rand() < 0.6;
          if (usePayLink) await createPayRequest(h.bookingId, seller, later(sellAt, MIN), db);
          await confirmBooking(
            h.bookingId,
            { utr: utrFor(h.bookingId * 10 + 1), upiId: usePayLink ? undefined : rand() < 0.7 ? upiCycle() : null },
            seller,
            later(sellAt, between(3, 15) * MIN),
            db,
          );
          if (agent) counts.viaAgent++;
        }
        placed += labels.length;
        counts.bookings++;
        counts.seats += labels.length;
      } catch (error) {
        counts.failed++;
        if (failures.length < 6) failures.push(`trip ${trip.id}: ${(error as Error).message}`);
        // a rule saying no (BookingError, EnquiryError, QueueError) is counted; a database failure stops the run
        if (!(error instanceof BookingError) && ((error as { code?: unknown }).code || (error as { cause?: unknown }).cause)) throw error;
      }
    }
    counts.trips++;
  }
  if (counts.bookings) {
    made.push(
      `${counts.bookings} confirmed bookings (${counts.seats} seats) on ${counts.trips} trips over the last 30 days and the coming week: ${counts.fromEnquiry} from enquiries, ${counts.viaAgent} for agents, ${counts.conductor} sold by conductors`,
    );
  }
  for (const f of failures) made.push(`not sold: ${f}`);
  // the history's notices (new enquiries, picked up, referred) were read long ago
  const notesAfter = (await db.select({ n: sql<number>`coalesce(max(${notifications.id}), 0)` }).from(notifications))[0].n;
  if (Number(notesAfter) > Number(notesBefore)) {
    await db
      .update(notifications)
      .set({ readAt: now })
      .where(and(gt(notifications.id, Number(notesBefore)), sql`${notifications.id} <= ${Number(notesAfter)}`, isNull(notifications.readAt)));
  }

  // from here on, tickets also queue their email and SMS (as the booking actions do): only the live demo's
  await import('@/lib/server/outbox');

  /* the Salem agent is switched off after his share of the history */
  if (mohan.status === 'active') {
    await setAgentStatus(mohan.id, 'disabled', admin.id, db);
    mohan.status = 'disabled';
    made.push('agent Mohan Raj switched off');
  }

  /* commission payout: Ramesh is paid everything earned up to two days ago */
  const [paid] = await db.select({ id: commissionPayouts.id }).from(commissionPayouts).where(eq(commissionPayouts.agentId, ramesh.id)).limit(1);
  if (!paid) {
    try {
      const p = await payOut(ramesh.id, { utr: utrFor(9_000_001), note: 'November first payout, by UPI' }, admin.id, ago(2 * DAY), db);
      made.push(`commission payout to Ramesh Kumar: Rs. ${rupees(p.amountPaise)}`);
    } catch (error) {
      made.push(`no payout: ${(error as Error).message}`);
    }
  }

  /* ---------- live enquiries, in every state ---------- */

  const liveTrip = async (route: number, day: number, lead = 3 * HOUR): Promise<TripRow> => {
    const rid = ctx.routeIds[route];
    const rows = await db
      .select({ id: trips.id, busId: trips.busId, routeId: trips.routeId, departAt: trips.departAt, conductorId: trips.conductorId })
      .from(trips)
      .where(and(eq(trips.routeId, rid), eq(trips.status, 'scheduled'), inArray(trips.busId, sampleBusIds), gt(trips.departAt, later(now, lead))))
      .orderBy(asc(trips.departAt));
    // a trip worked by one of the demo conductors, so the owner can sign in as him and see the chat and requests
    const withCrew = rows.filter((t) => t.conductorId !== null && demoConductorIds.has(t.conductorId));
    const want = addDays(today, day);
    const t = withCrew.find((r) => istDateKey(r.departAt) >= want) ?? withCrew[0];
    if (!t) throw new Error(`no trip for route ${route} from day ${day}`);
    return t;
  };
  const pastTrip = async (route: number, daysAgo: number): Promise<TripRow> => {
    const rid = ctx.routeIds[route];
    const want = addDays(today, -daysAgo);
    const rows = await db
      .select({ id: trips.id, busId: trips.busId, routeId: trips.routeId, departAt: trips.departAt, conductorId: trips.conductorId })
      .from(trips)
      .where(and(eq(trips.routeId, rid), eq(trips.status, 'scheduled'), inArray(trips.busId, sampleBusIds), lt(trips.departAt, ago(6 * HOUR))))
      .orderBy(sql`${trips.departAt} desc`);
    const t = rows.find((r) => istDateKey(r.departAt) <= want);
    if (!t) throw new Error(`no past trip for route ${route}`);
    return t;
  };

  type Made = { id: number; trip: TripRow; from: number; to: number; labels: string[]; passengers: Person[]; customer: Customer; email: string; at: Date };
  /** Pick it up as early as the rules allow: an agent at once, the team once the agents' time is up. Returns when. */
  const claim = async (e: Made, who: SessionUser): Promise<Date> => {
    let at = later(e.at, 2 * MIN);
    if (who.role !== 'agent') {
      const [row] = await db.select({ teamAt: enquiries.teamAt }).from(enquiries).where(eq(enquiries.id, e.id)).limit(1);
      at = later(new Date(Math.max(row.teamAt.getTime(), e.at.getTime())), MIN);
    }
    await claimEnquiry(e.id, who, at, db);
    return at;
  };
  /** An enquiry from a customer, unless the demo one with this key is already there (then null: skip what follows). */
  const enquire = async (key: string, customer: Customer, trip: TripRow, o: { from?: number; to?: number; seats: number; team?: boolean; at?: Date }): Promise<Made | null> => {
    const email = `demo.${key}@example.com`;
    if (await enquiryByEmail(db, email)) return null;
    const from = o.from ?? 0;
    const to = o.to ?? lastSeq(trip.routeId);
    const at = o.at ?? ago(between(25, 50) * MIN);
    const labels = (await freeSeats(db, trip, from, to, at)).slice(0, o.seats);
    if (labels.length < o.seats) throw new Error(`not enough free seats on trip ${trip.id} for ${key}`);
    const passengers = people(o.seats);
    passengers[0] = { ...passengers[0], name: customer.name };
    // `route: 'team'` is the customer's "Chat with our team"
    const input = { tripId: trip.id, fromSeq: from, toSeq: to, seats: labels, passengers, phone: customer.phone, email, ...(o.team ? { route: 'team' } : {}) } as Parameters<typeof createEnquiry>[0];
    const { id } = await createEnquiry(input, customer.id, at, db);
    return { id, trip, from, to, labels, passengers, customer, email, at };
  };
  const chat = async (enquiryId: number, kind: 'customer' | 'conductor', lines: [SessionUser, string][], start: Date): Promise<number> => {
    const opened = await openThread(enquiryId, kind, lines[0][0], db);
    if (!opened) throw new Error(`${lines[0][0].name} cannot open the ${kind} thread of enquiry ${enquiryId}`);
    let t = start;
    for (const [who, text] of lines) {
      await postText(opened.threadId, text, who, t, db);
      t = later(t, between(1, 3) * MIN);
    }
    return opened.threadId;
  };
  /**
   * A live demo hold is held at once for as long as the longest hold an admin can set: one made a few
   * minutes back would otherwise run out (and be swept by any page load) before the owner gets to it.
   */
  const stretch = async (bookingId: number) => {
    const until = later(new Date(), DEMO_WINDOW_MS);
    await db.update(bookings).set({ holdExpiresAt: until }).where(and(eq(bookings.id, bookingId), eq(bookings.status, 'held')));
    await db.update(seatLegs).set({ expiresAt: until }).where(and(eq(seatLegs.bookingId, bookingId), ne(seatLegs.kind, 'booked')));
  };
  const hold = async (e: Made, seller: SessionUser, at: Date, agentId: number | null = null, keep = true) => {
    const h = await holdSeats(
      { tripId: e.trip.id, fromSeq: e.from, toSeq: e.to, passengers: e.passengers, seats: e.labels.map((label, i) => ({ label, passenger: i })), phone: e.customer.phone, email: e.email, enquiryId: e.id, agentId },
      seller,
      at,
      db,
    );
    if (keep) await stretch(h.bookingId);
    return h;
  };
  const screenshot = async (e: Made, png: Buffer, at: Date) => {
    const opened = await openThread(e.id, 'customer', e.customer, db);
    if (!opened) throw new Error(`no customer thread for enquiry ${e.id}`);
    await postText(opened.threadId, 'Paid just now. Screenshot below.', e.customer, at, db);
    await postScreenshot(opened.threadId, new File([new Uint8Array(png)], 'payment.png', { type: 'image/png' }), e.customer, later(at, 20_000), db);
  };
  const liveHolds: number[] = [];
  const live = { enquiries: 0, chats: 0, screenshots: 0, holds: 0, ticketed: 0 };

  // 1. sent, still with the agents: today (urgent) and in five days
  const e1 = await enquire('with-agents-today', cust('deepa.r@example.com'), await liveTrip(0, 0), { seats: 2, at: ago(6 * MIN) });
  const e2 = await enquire('with-agents-later', cust('vignesh.k@example.com'), await liveTrip(2, 5), { seats: 1, at: ago(4 * MIN) });
  for (const e of [e1, e2]) if (e) live.enquiries++;
  // the agents keep these a while, so the owner sees them in an agent's inbox
  const stillWithAgents = [e1, e2].filter((e): e is Made => e !== null).map((e) => e.id);
  if (stillWithAgents.length) await db.update(enquiries).set({ teamAt: later(now, DEMO_WINDOW_MS) }).where(inArray(enquiries.id, stillWithAgents));

  // 2. with the team: the agents' time ran out, and one sent straight to the team (tomorrow, urgent)
  const e3 = await enquire('team-time-passed', cust('revathi.s@example.com'), await liveTrip(1, 3), { seats: 2, at: ago(45 * MIN) });
  const e4 = await enquire('team-direct', cust('imran.k@example.com'), await liveTrip(3, 1), { seats: 1, team: true, at: ago(12 * MIN) });
  for (const e of [e3, e4]) if (e) live.enquiries++;

  // 3. claimed by an agent (Trichy to Madurai, tomorrow), with the customer and the conductor chats
  const e5 = await enquire('agent-claimed', cust('sangeetha.m@example.com'), await liveTrip(0, 1), { from: 2, seats: 2, at: ago(40 * MIN) });
  if (e5) {
    live.enquiries++;
    await claim(e5, saravanan);
    await chat(
      e5.id,
      'customer',
      [
        [saravanan, `Vanakkam, I am Saravanan from Rockfort Tours. ${Q[0]}`],
        [e5.customer, 'Trichy Central Bus Stand, near the main gate.'],
        [saravanan, Q[3]],
        [e5.customer, `${e5.passengers[0].name} ${e5.passengers[0].age}, and ${e5.passengers[1].name} ${e5.passengers[1].age}.`],
        [saravanan, Q[4]],
        [e5.customer, 'Yes, same number. Please send the details there also.'],
      ],
      ago(35 * MIN),
    );
    const t5 = e5.trip.conductorId ? conductorUser(e5.trip.conductorId) : null;
    if (t5) {
      await chat(
        e5.id,
        'conductor',
        [
          [saravanan, `Anna, two passengers boarding at Trichy tomorrow on your bus. They asked for ${e5.labels.join(' and ')}. Are they fine?`],
          [t5, `${e5.labels[0]} is fine. Tell them to be at the stand 15 minutes early, we stop only 5 minutes.`],
          [saravanan, Q[0]],
          [t5, 'Central Bus Stand, platform 4. Call me when they reach.'],
        ],
        ago(20 * MIN),
      );
      live.chats++;
    }
    live.chats++;
  }

  // 4. claimed by the team, with the customer chat
  const e6 = await enquire('team-claimed', cust('harish.b@example.com'), await liveTrip(5, 4), { seats: 2, team: true, at: ago(50 * MIN) });
  if (e6) {
    live.enquiries++;
    await claim(e6, team);
    await chat(
      e6.id,
      'customer',
      [
        [team, `Hello, this is ${team.name} from Bus Radio. ${Q[1]}`],
        [e6.customer, 'Both seater is fine. Window if possible.'],
        [team, Q[4]],
        [e6.customer, 'Yes, WhatsApp is on this number.'],
        [team, 'Thank you. I will hold the seats and send the payment link shortly.'],
      ],
      ago(42 * MIN),
    );
    live.chats++;
  }

  // 5. seats held from an enquiry: one by the team, one for an agent's customer (held by the admin), each with a pay link
  const e7 = await enquire('held-team', cust('nandhini.p@example.com'), await liveTrip(3, 2), { seats: 2, team: true, at: ago(30 * MIN) });
  if (e7) {
    live.enquiries++;
    await claim(e7, team);
    await chat(e7.id, 'customer', [[team, Q[0]], [e7.customer, 'Madurai, Mattuthavani bus stand.']], ago(26 * MIN));
    const h = await hold(e7, team, ago(6 * MIN));
    await createPayRequest(h.bookingId, team, ago(5 * MIN), db);
    await chat(e7.id, 'customer', [[team, 'Seats are held for you. Pay with the link above and send the screenshot here.']], ago(4 * MIN));
    liveHolds.push(h.bookingId);
    live.holds++;
    live.chats++;
  }
  const e8 = await enquire('held-agent', cust('joseph.a@example.com'), await liveTrip(2, 6), { seats: 1, at: ago(35 * MIN) });
  if (e8) {
    live.enquiries++;
    await claim(e8, naveen);
    await chat(
      e8.id,
      'customer',
      [
        [naveen, `Hi, Naveen from Garden City Holidays here. ${Q[2]}`],
        [e8.customer, 'The date I picked. Morning bus to Chennai.'],
        [naveen, 'Got it. Our office will hold your seat and send a payment link here.'],
      ],
      ago(31 * MIN),
    );
    const c8 = e8.trip.conductorId ? conductorUser(e8.trip.conductorId) : null;
    if (c8) {
      await chat(
        e8.id,
        'conductor',
        [
          [naveen, `One passenger from Majestic on your 7 AM, seat ${e8.labels[0]}. Elderly, please help with the luggage.`],
          [c8, 'Sure sir, will take care.'],
          [naveen, 'Thank you. Payment link going to him now.'],
        ],
        ago(25 * MIN),
      );
      live.chats++;
    }
    const h = await hold(e8, admin, ago(7 * MIN), naveen.id);
    await createPayRequest(h.bookingId, admin, ago(6 * MIN), db);
    liveHolds.push(h.bookingId);
    live.holds++;
    live.chats++;
  }

  // 6. payment check: four screenshots waiting, the fourth the same picture as the first
  const shots: Buffer[] = [];
  const checks: [string, string, number, number, SessionUser | null][] = [
    ['pay-check-1', 'arun@example.com', 0, 3, null],
    ['pay-check-2', 'lakshmi@example.com', 1, 2, ramesh],
    ['pay-check-3', 'fathima@example.com', 5, 1, null],
    ['pay-check-4', 'deepa.r@example.com', 3, 4, null],
  ];
  for (const [i, [key, email, route, day, agent]] of checks.entries()) {
    const e = await enquire(key, cust(email), await liveTrip(route, day), { seats: i === 2 ? 2 : 1, at: ago(between(40, 55) * MIN) });
    if (!e) continue;
    live.enquiries++;
    const claimedAt = await claim(e, agent ?? team);
    const seller = agent ? admin : team;
    const h = await hold(e, seller, later(claimedAt, 2 * MIN), agent?.id ?? null);
    const pay = await createPayRequest(h.bookingId, seller, later(claimedAt, 3 * MIN), db);
    if (i < 3) shots[i] = await paymentPng(rupees(pay.amountPaise), pay.vpa, utrFor(h.bookingId * 10 + 2), h.code);
    await screenshot(e, i === 3 ? shots[0] ?? (await paymentPng(rupees(pay.amountPaise), pay.vpa, utrFor(h.bookingId * 10 + 2), h.code)) : shots[i], later(claimedAt, 6 * MIN));
    liveHolds.push(h.bookingId);
    live.screenshots++;
    live.holds++;
  }

  // 7. ticketed: held, paid, screenshot checked with its UPI reference. Two for agents' customers.
  const ticketed: (Made & { bookingId: number })[] = [];
  const tickets: [string, string, number, number, SessionUser | null][] = [
    ['ticketed-1', 'vignesh.k@example.com', 0, 5, null],
    ['ticketed-2', 'revathi.s@example.com', 1, 6, ramesh],
    ['ticketed-3', 'imran.k@example.com', 5, 4, null],
    ['ticketed-4', 'sangeetha.m@example.com', 2, 3, null],
    ['ticketed-5', 'harish.b@example.com', 4, 6, null],
    ['ticketed-6', 'nandhini.p@example.com', 3, 5, kavitha],
    ['ticketed-7', 'joseph.a@example.com', 0, 2, null],
  ];
  for (const [key, email, route, day, agent] of tickets) {
    const e = await enquire(key, cust(email), await liveTrip(route, day), { seats: between(1, 2), at: ago(between(90, 120) * MIN) });
    if (!e) continue;
    live.enquiries++;
    const claimedAt = await claim(e, agent ?? team);
    const seller = agent ? admin : team;
    const h = await hold(e, seller, later(claimedAt, 2 * MIN), agent?.id ?? null);
    const pay = await createPayRequest(h.bookingId, seller, later(claimedAt, 3 * MIN), db);
    const utr = utrFor(h.bookingId * 10 + 1);
    await screenshot(e, await paymentPng(rupees(pay.amountPaise), pay.vpa, utr, h.code), later(claimedAt, 6 * MIN));
    const [proof] = await db.select({ id: paymentProofs.id }).from(paymentProofs).where(and(eq(paymentProofs.bookingId, h.bookingId), eq(paymentProofs.status, 'waiting'))).limit(1);
    if (proof) await confirmPayment(proof.id, { utr }, seller, later(claimedAt, 10 * MIN), db);
    else await confirmBooking(h.bookingId, { utr }, seller, later(claimedAt, 10 * MIN), db);
    ticketed.push({ ...e, bookingId: h.bookingId });
    live.ticketed++;
    live.screenshots++;
  }

  // 8. cancelled by the customer, and closed after the bus left (one with a hold that ran out first)
  const e9 = await enquire('cancelled', cust('imran.k@example.com'), await liveTrip(4, 5), { seats: 1, at: ago(90 * MIN) });
  if (e9) {
    live.enquiries++;
    await cancelMyEnquiry(e9.id, e9.customer.id, db, ago(70 * MIN));
  }
  const past1 = await pastTrip(0, 1);
  const e10 = await enquire('expired', cust('nandhini.p@example.com'), past1, { seats: 1, at: new Date(past1.departAt.getTime() - 30 * HOUR) });
  if (e10) {
    live.enquiries++;
    await claim(e10, team);
  }
  const past2 = await pastTrip(3, 2);
  const e11 = await enquire('expired-hold', cust('joseph.a@example.com'), past2, { seats: 2, at: new Date(past2.departAt.getTime() - 20 * HOUR) });
  if (e11) {
    live.enquiries++;
    const claimedAt = await claim(e11, team);
    // this one is meant to run out
    await hold(e11, team, later(claimedAt, 5 * MIN), null, false);
  }

  /* ---------- seat requests: pending, escalated, approved, declined ---------- */

  const reqTrip = await liveTrip(0, 2);
  const reqLast = lastSeq(reqTrip.routeId);
  const [haveReq] = await db.select({ id: bookings.id }).from(bookings).where(like(bookings.email, 'demo.request-%@example.com')).limit(1);
  let requestCount = 0;
  if (!haveReq && reqTrip.conductorId) {
    const conductor = conductorUser(reqTrip.conductorId);
    const seatsFree = await freeSeats(db, reqTrip, 0, reqLast, now);
    const blocked = seatsFree.slice(0, 4);
    const spare = seatsFree[4];
    // each asked seat is already sold from Chennai to Trichy, so it is free only from Trichy on
    for (const [i, label] of blocked.entries()) {
      const p = people(1);
      await holdSeats(
        { tripId: reqTrip.id, fromSeq: 0, toSeq: reqLast - 1, passengers: p, seats: [{ label, passenger: 0 }], phone: `984007${String(1000 + i)}`, email: `demo.request-block${i + 1}@example.com`, paid: { utr: null } },
        team,
        ago(3 * HOUR),
        db,
      );
    }
    const asks: [string, number][] = [
      ['pending', 2],
      ['escalated', 14],
      ['approved', 9],
      ['declined', 8],
    ];
    for (const [i, [kind, minutesAgo]] of asks.entries()) {
      const p = people(1);
      const h = await holdSeats(
        {
          tripId: reqTrip.id,
          fromSeq: 0,
          toSeq: reqLast,
          passengers: p,
          seats: [{ label: blocked[i], passenger: 0, partly: { fromSeq: reqLast - 1, toSeq: reqLast } }],
          phone: `984007${String(2000 + i)}`,
          email: `demo.request-${kind}@example.com`,
        },
        team,
        ago(minutesAgo * MIN),
        db,
      );
      await stretch(h.bookingId);
      liveHolds.push(h.bookingId);
      const [r] = await db.select({ id: seatRequests.id }).from(seatRequests).where(eq(seatRequests.bookingId, h.bookingId)).limit(1);
      if (r && kind === 'approved' && spare) {
        await decideRequest(r.id, { approve: true, extra: [{ label: spare, fromSeq: 0, toSeq: reqLast - 1 }] }, conductor, ago(5 * MIN), db);
      } else if (r && kind === 'declined') {
        await decideRequest(r.id, { approve: false, reason: 'Kept for a regular passenger who boards at Trichy' }, conductor, ago(4 * MIN), db);
      }
      requestCount++;
    }
  }

  /* a plain desk hold with a pay link, no enquiry */
  const [haveDesk] = await db.select({ id: bookings.id }).from(bookings).where(eq(bookings.email, 'demo.desk-hold@example.com')).limit(1);
  if (!haveDesk) {
    const t = await liveTrip(5, 1);
    const labels = (await freeSeats(db, t, 0, lastSeq(t.routeId), now)).slice(0, 2);
    const h = await holdSeats(
      { tripId: t.id, fromSeq: 0, toSeq: lastSeq(t.routeId), passengers: people(2), seats: labels.map((label, i) => ({ label, passenger: i })), phone: '9840073001', email: 'demo.desk-hold@example.com' },
      team,
      ago(3 * MIN),
      db,
    );
    await stretch(h.bookingId);
    await createPayRequest(h.bookingId, team, ago(2 * MIN), db);
    liveHolds.push(h.bookingId);
    live.holds++;
  }

  // the demo's live holds last as long as the longest hold an admin can set, so there is time to try them
  if (liveHolds.length) {
    const until = later(now, DEMO_WINDOW_MS);
    const heldNow = (await db.select({ id: bookings.id }).from(bookings).where(and(inArray(bookings.id, liveHolds), eq(bookings.status, 'held')))).map((b) => b.id);
    if (heldNow.length) {
      await db.update(bookings).set({ holdExpiresAt: until }).where(inArray(bookings.id, heldNow));
      await db.update(seatLegs).set({ expiresAt: until }).where(and(inArray(seatLegs.bookingId, heldNow), ne(seatLegs.kind, 'booked')));
      await db.update(payRequests).set({ expiresAt: until }).where(and(inArray(payRequests.bookingId, heldNow), eq(payRequests.status, 'open')));
    }
  }

  /* ---------- cancellations on the ticketed ones ---------- */

  let cancelCount = 0;
  if (ticketed.length >= 5) {
    const [t1, t2, t3, t4, t5] = ticketed;
    const ask = async (t: (typeof ticketed)[number], reason: string, minutesAgo: number) =>
      requestCancellation(t.bookingId, reason, t.customer, ago(minutesAgo * MIN), db);
    // asked, waiting for staff
    await ask(t1, 'Plans changed, travelling next week instead.', 25);
    // approved, refund still to pay (an agent's booking: his commission is reversed)
    const c2 = await ask(t2, 'Office meeting moved, cannot travel.', 40);
    await approveCancellation(c2.id, {}, team, ago(30 * MIN), db);
    // approved and the refund paid
    const c3 = await ask(t3, 'Booked the wrong date by mistake.', 45);
    await approveCancellation(c3.id, {}, admin, ago(35 * MIN), db);
    await recordRefund(c3.id, { utr: utrFor(t3.bookingId * 10 + 4), note: 'Refunded to the same UPI ID' }, team, ago(20 * MIN), db);
    // declined
    const c4 = await ask(t4, 'Want to change to an AC bus.', 35);
    await declineCancellation(c4.id, 'This bus is AC already. Call us to change the seat instead.', team, ago(28 * MIN), db);
    // approved with a different amount, and why
    const c5 = await ask(t5, 'Father unwell, travel cancelled.', 50);
    const [b5] = await db.select({ totalPaise: bookings.totalPaise }).from(bookings).where(eq(bookings.id, t5.bookingId)).limit(1);
    await approveCancellation(c5.id, { refundPaise: b5.totalPaise, note: 'Full refund as a goodwill gesture: medical reason' }, admin, ago(22 * MIN), db);
    cancelCount = 5;
  }

  /* run-out holds and enquiries whose bus has left close, as the pages' sweep would */
  const swept = await sweepExpired(now, db, 1000);

  if (live.enquiries || live.holds || requestCount || cancelCount) made.push(
    `live demo: ${live.enquiries} enquiries, ${live.chats} chat threads, ${live.screenshots} payment screenshots, ${live.holds} live holds, ${live.ticketed} ticketed, ${requestCount} seat requests, ${cancelCount} cancellations`,
  );
  if (swept.holds || swept.enquiries) made.push(`swept: ${swept.holds} holds ran out, ${swept.enquiries} enquiries moved or closed`);
}
