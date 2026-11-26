import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { bookings, chatMessages, chatThreads, enquiries, enquiryEvents, seatLegs, seatRequests, users } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { claimEnquiry, enquiryForDesk, EnquiryDeskError, listQueue } from '@/lib/server/enquiry-desk';
import { cancelMyEnquiry } from '@/lib/server/enquiries';
import { confirmBooking, holdSeats, releaseHold, sweepExpired } from '@/lib/server/holds';
import { NIGHT_BUS, NOW, addUser, hold, later, one, world, type World } from './booking-world';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
});

afterAll(async () => {
  await closeTestDb();
});

/** Meena, the customer behind every enquiry here: one account per phone, made the first time. */
async function meena(): Promise<number> {
  const [had] = await db.select({ id: users.id }).from(users).where(eq(users.phone, '9840012345'));
  if (had) return had.id;
  const [c] = await db.insert(users).values({ role: 'customer', name: 'Meena R', phone: '9840012345', status: 'active' });
  return Number(c.insertId);
}

/** Meena's enquiry for S1 and S2, Chennai to Madurai, on Wednesday's night bus. */
async function anEnquiry(w: World, labels = ['S1', 'S2'], fromSeq = 0, toSeq = 3) {
  const customerId = await meena();
  const [e] = await db.insert(enquiries).values({
    customerId,
    tripId: w.tripId,
    fromSeq,
    toSeq,
    seats: labels.map((label) => ({ label, seatClass: 'seater' as const, farePaise: 50_000, partly: false, fareProvisional: false })),
    seaterCount: labels.length,
    passengers: labels.map((_, i) => ({ name: i === 0 ? 'Meena R' : `Guest ${i}`, age: 30 + i, gender: 'female' as const })),
    contactPhone: '9840012345',
    email: null,
    totalPaise: 50_000 * labels.length,
    status: 'sent',
    createdAt: NOW,
  });
  const id = Number(e.insertId);
  await db.insert(enquiryEvents).values({ enquiryId: id, kind: 'sent', byUser: customerId, createdAt: NOW });
  return { id, customerId };
}

const statusOf = async (id: number) => (await db.select({ s: enquiries.status, by: enquiries.claimedBy }).from(enquiries).where(eq(enquiries.id, id)))[0]!;
const kinds = async (id: number) => (await db.select({ k: enquiryEvents.kind, text: enquiryEvents.text }).from(enquiryEvents).where(eq(enquiryEvents.enquiryId, id)).orderBy(enquiryEvents.id));

/** The desk's hold of the enquiry, as it sends it. */
const fromEnquiry = (w: World, enquiryId: number, labels = ['S1', 'S2'], over = {}) =>
  hold(w.tripId, labels.map((l, i) => one(l, i)), { enquiryId, phone: '9840012345', ...over });

describe('claiming', () => {
  it('a team member picks it up: claimed, by them, with an event', async () => {
    const w = await world(db);
    const e = await anEnquiry(w);
    await claimEnquiry(e.id, w.team, NOW, db);
    expect(await statusOf(e.id)).toEqual({ s: 'claimed', by: w.team.id });
    expect((await kinds(e.id)).map((k) => k.k)).toEqual(['sent', 'claimed']);
    // again by the same person: nothing changes
    await claimEnquiry(e.id, w.team, later(1), db);
    expect((await kinds(e.id)).map((k) => k.k)).toEqual(['sent', 'claimed']);
  });

  it('a second person is told who has it and since when', async () => {
    const w = await world(db);
    const e = await anEnquiry(w);
    await claimEnquiry(e.id, w.team, NOW, db);
    const other = await addUser(db, 'Priya', 'team');
    await expect(claimEnquiry(e.id, other, later(2), db)).rejects.toThrow('Asha picked this up 2 min ago.');
    await expect(claimEnquiry(e.id, w.ravi, later(2), db)).rejects.toBeInstanceOf(EnquiryDeskError);
    expect(await statusOf(e.id)).toEqual({ s: 'claimed', by: w.team.id });
  });

  it('only the one who picked it up (or an admin) gets the desk prefill', async () => {
    const w = await world(db);
    const e = await anEnquiry(w);
    expect(await enquiryForDesk(e.id, w.team, db)).toBeNull(); // not picked up yet
    await claimEnquiry(e.id, w.team, NOW, db);
    const other = await addUser(db, 'Priya', 'team');
    expect(await enquiryForDesk(e.id, other, db)).toBeNull();
    expect(await enquiryForDesk(e.id, w.ravi, db)).toBeNull();
    const p = await enquiryForDesk(e.id, w.team, db);
    expect(p).toMatchObject({ enquiryId: e.id, tripId: w.tripId, fromSeq: 0, toSeq: 3, seats: ['S1', 'S2'], phone: '9840012345', email: null, agentId: null });
    expect(p!.passengers.map((x) => x.name)).toEqual(['Meena R', 'Guest 1']);
    expect(await enquiryForDesk(e.id, w.admin, db)).not.toBeNull();
  });
});

describe('the queue', () => {
  it('lists open enquiries, urgent first, then by boarding time, with who has them', async () => {
    const w = await world(db);
    const a = await anEnquiry(w, ['S1']);
    const b = await anEnquiry(w, ['S2'], 2, 3); // boards at Trichy, Thursday 3 AM
    await claimEnquiry(a.id, w.team, NOW, db);
    // on Tuesday noon, Wednesday's bus is "tomorrow": urgent; Trichy on Thursday is not
    const q = await listQueue(w.team, NOW, db);
    expect(q.map((x) => [x.id, x.urgent])).toEqual([
      [a.id, true],
      [b.id, false],
    ]);
    expect(q[0]).toMatchObject({ status: 'claimed', claimedBy: { id: w.team.id, name: 'Asha' }, seats: ['S1'], passengers: 1, customerName: 'Meena R', fromCity: 'Chennai', toCity: 'Madurai' });
    expect(q[0]!.boardAt.getTime()).toBe(NIGHT_BUS.getTime());
    expect(await listQueue(w.ravi, NOW, db)).toEqual([]);
  });
});

describe('an enquiry becomes a booking', () => {
  it('holding from it: seats held, an event, the customer on the booking; paying: ticketed with the ticket path', async () => {
    const w = await world(db);
    const e = await anEnquiry(w);
    await claimEnquiry(e.id, w.team, NOW, db);
    const h = await holdSeats(fromEnquiry(w, e.id), w.team, NOW, db);
    expect((await statusOf(e.id)).s).toBe('seats_held');
    const [b] = await db.select().from(bookings).where(eq(bookings.id, h.bookingId));
    expect(b!.customerId).toBe(e.customerId);
    expect(b!.enquiryId).toBe(e.id);
    // a second hold for the same enquiry is refused
    await expect(holdSeats(fromEnquiry(w, e.id, ['S3', 'S5']), w.team, NOW, db)).rejects.toThrow(/already held/);

    await confirmBooking(h.bookingId, {}, w.team, later(5), db);
    expect((await statusOf(e.id)).s).toBe('ticketed');
    const ev = await kinds(e.id);
    expect(ev.map((k) => k.k)).toEqual(['sent', 'claimed', 'seats_held', 'ticketed']);
    expect(ev[3]!.text).toBe(`/t/${b!.ticketToken}`);
  });

  it('someone else cannot hold seats for an enquiry another person picked up', async () => {
    const w = await world(db);
    const e = await anEnquiry(w);
    await claimEnquiry(e.id, w.team, NOW, db);
    const other = await addUser(db, 'Priya', 'team');
    await expect(holdSeats(fromEnquiry(w, e.id), other, NOW, db)).rejects.toThrow(/Someone else/);
  });

  it('a hold that runs out sends the enquiry back to picked up, with an event', async () => {
    const w = await world(db);
    const e = await anEnquiry(w);
    await claimEnquiry(e.id, w.team, NOW, db);
    const h = await holdSeats(fromEnquiry(w, e.id), w.team, NOW, db);
    const out = await sweepExpired(later(60), db);
    expect(out.enquiries).toBeGreaterThanOrEqual(1);
    const [b] = await db.select({ s: bookings.status }).from(bookings).where(eq(bookings.id, h.bookingId));
    expect(b!.s).toBe('expired');
    expect(await statusOf(e.id)).toEqual({ s: 'claimed', by: w.team.id });
    expect((await kinds(e.id)).map((k) => k.k)).toEqual(['sent', 'claimed', 'seats_held', 'hold_expired']);
    // and it can be held again
    await holdSeats(fromEnquiry(w, e.id), w.team, later(61), db);
    expect((await statusOf(e.id)).s).toBe('seats_held');
  });

  it('holding and running out post system lines in the customer chat', async () => {
    const w = await world(db);
    const e = await anEnquiry(w);
    await claimEnquiry(e.id, w.team, NOW, db);
    await holdSeats(fromEnquiry(w, e.id), w.team, NOW, db);
    await sweepExpired(later(60), db);
    const lines = await db
      .select({ kind: chatMessages.kind, body: chatMessages.body, author: chatMessages.authorId })
      .from(chatMessages)
      .innerJoin(chatThreads, eq(chatThreads.id, chatMessages.threadId))
      .where(and(eq(chatThreads.enquiryId, e.id), eq(chatThreads.kind, 'customer')))
      .orderBy(chatMessages.id);
    expect(lines.map((l) => l.kind)).toEqual(['system', 'system']);
    expect(lines[0]!.body).toMatch(/^Seats held until \d{1,2}:\d{2} [AP]M$/);
    expect(lines[1]!.body).toBe('Hold expired');
    expect(lines.every((l) => l.author === null)).toBe(true);
  });

  it('an agent’s enquiry: the trip conductor gets the prefill with the agent and holds for them', async () => {
    const w = await world(db);
    const e = await anEnquiry(w);
    const agent = await addUser(db, 'Selvam', 'agent');
    await db.update(enquiries).set({ status: 'claimed', claimedBy: agent.id }).where(eq(enquiries.id, e.id));
    const p = await enquiryForDesk(e.id, w.ravi, db);
    expect(p).toMatchObject({ enquiryId: e.id, tripId: w.tripId, agentId: agent.id });
    // another trip's conductor, and the team, get nothing
    expect(await enquiryForDesk(e.id, w.kumar, db)).toBeNull();
    expect(await enquiryForDesk(e.id, w.team, db)).toBeNull();
    // without the agent as "Referred by" the conductor is not the one holding for them
    await expect(holdSeats(fromEnquiry(w, e.id), w.ravi, NOW, db)).rejects.toThrow(/Someone else/);
    const h = await holdSeats(fromEnquiry(w, e.id, ['S1', 'S2'], { agentId: agent.id }), w.ravi, NOW, db);
    expect(await statusOf(e.id)).toEqual({ s: 'seats_held', by: agent.id });
    const [b] = await db.select({ agentId: bookings.agentId, enquiryId: bookings.enquiryId }).from(bookings).where(eq(bookings.id, h.bookingId));
    expect(b).toEqual({ agentId: agent.id, enquiryId: e.id });
  });

  it('letting the hold go sends it back to picked up too', async () => {
    const w = await world(db);
    const e = await anEnquiry(w);
    await claimEnquiry(e.id, w.team, NOW, db);
    const h = await holdSeats(fromEnquiry(w, e.id), w.team, NOW, db);
    await releaseHold(h.bookingId, w.team, later(1), db);
    expect((await statusOf(e.id)).s).toBe('claimed');
    expect((await kinds(e.id)).at(-1)!.k).toBe('hold_released');
  });

  it('a seat now partly free on the prefilled desk goes to the conductor; the enquiry is still seats held', async () => {
    const w = await world(db);
    const e = await anEnquiry(w, ['S1']);
    await claimEnquiry(e.id, w.team, NOW, db);
    // someone rides S1 from Trichy to Madurai meanwhile
    await holdSeats(hold(w.tripId, [one('S1')], { fromSeq: 2, toSeq: 3, paid: {}, phone: '9000011111' }), w.admin, NOW, db);
    const h = await holdSeats(hold(w.tripId, [one('S1', 0, undefined, { fromSeq: 0, toSeq: 2 })], { enquiryId: e.id, phone: '9840012345' }), w.team, NOW, db);
    expect(h.requests.map((r) => r.label)).toEqual(['S1']);
    expect(await db.select().from(seatRequests).where(eq(seatRequests.bookingId, h.bookingId))).toHaveLength(1);
    expect((await statusOf(e.id)).s).toBe('seats_held');
  });

  it('the customer cancels while seats are held: the hold is let go and the seats are free', async () => {
    const w = await world(db);
    const e = await anEnquiry(w);
    await claimEnquiry(e.id, w.team, NOW, db);
    const h = await holdSeats(fromEnquiry(w, e.id), w.team, NOW, db);
    await cancelMyEnquiry(e.id, e.customerId, db, later(2));
    expect((await statusOf(e.id)).s).toBe('cancelled');
    const [b] = await db.select({ s: bookings.status }).from(bookings).where(eq(bookings.id, h.bookingId));
    expect(b!.s).toBe('released');
    expect(await db.select().from(seatLegs).where(and(eq(seatLegs.tripId, w.tripId), eq(seatLegs.bookingId, h.bookingId)))).toHaveLength(0);
    // the seats can be sold to someone else at once
    await holdSeats(hold(w.tripId, [one('S1'), one('S2', 1)], { phone: '9000011111' }), w.team, later(3), db);
  });

  it('an enquiry whose boarding time passed without a ticket is closed by the sweep', async () => {
    const w = await world(db);
    const e = await anEnquiry(w);
    const done = await anEnquiry(w, ['S3']);
    await claimEnquiry(done.id, w.team, NOW, db);
    const h = await holdSeats(fromEnquiry(w, done.id, ['S3']), w.team, NOW, db);
    await confirmBooking(h.bookingId, {}, w.team, NOW, db);
    await sweepExpired(later(1, NIGHT_BUS), db);
    expect((await statusOf(e.id)).s).toBe('expired');
    expect((await kinds(e.id)).at(-1)!.k).toBe('expired');
    expect((await statusOf(done.id)).s).toBe('ticketed');
  });
});
