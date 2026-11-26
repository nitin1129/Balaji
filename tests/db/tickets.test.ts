import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { bookings, outbox } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { confirmBooking, holdSeats, onConfirmed, releaseHold, sweepExpired } from '@/lib/server/holds';
import { drainOutbox, queueTicketMessages } from '@/lib/server/outbox';
import { getTicket, maskPhone, ticketPath, ticketUrl } from '@/lib/server/tickets';
import { NIGHT_BUS, NOW, hold, later, one, world } from './booking-world';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
});

afterAll(async () => {
  await closeTestDb();
});

const tokenOf = async (bookingId: number) => (await db.select({ t: bookings.ticketToken }).from(bookings).where(eq(bookings.id, bookingId)))[0]!.t;
const rowsOf = (bookingId: number) => db.select().from(outbox).where(eq(outbox.bookingId, bookingId));

describe('ticket links', () => {
  it('opens /t/<token>, on APP_URL', () => {
    expect(ticketPath('abc_DEF-123')).toBe('/t/abc_DEF-123');
    const base = process.env.APP_URL!.replace(/\/+$/, '');
    expect(ticketUrl('abc_DEF-123')).toBe(`${base}/t/abc_DEF-123`);
  });

  it('masks a phone, keeping the first two and last three digits', () => {
    expect(maskPhone('9840012345')).toBe('98••• ••345');
    expect(maskPhone('+447700900123')).toBe('+44•••••••123');
  });
});

describe('getTicket', () => {
  it('shows a confirmed booking: trip, stops, passengers with their seats, total, the phone masked', async () => {
    const w = await world(db);
    const b = await holdSeats(
      hold(w.tripId, [one('S1'), one('S2', 1)], {
        fromSeq: 1,
        toSeq: 3,
        paid: {},
        passengers: [
          { name: 'Priya S', age: 28, gender: 'female' },
          { name: 'Ravi S', age: 30, gender: 'male' },
        ],
      }),
      w.admin,
      NOW,
      db,
    );
    const t = await getTicket(await tokenOf(b.bookingId), db);
    expect(t).not.toBeNull();
    expect(t).toMatchObject({
      code: b.code,
      status: 'confirmed',
      trip: { routeName: 'Chennai to Madurai', busCode: 'bus_101', busName: 'Night Rider' },
      board: { city: 'Villupuram', point: 'New bus stand' },
      drop: { city: 'Madurai', point: 'Mattuthavani' },
      passengers: [
        { name: 'Priya S', age: 28, gender: 'female', seats: ['S1'] },
        { name: 'Ravi S', age: 30, gender: 'male', seats: ['S2'] },
      ],
      phoneMasked: '98••• ••345',
    });
    expect(t!.trip.departAt.getTime()).toBe(NIGHT_BUS.getTime());
    expect(t!.board.at.getTime()).toBe(later(150, NIGHT_BUS).getTime());
    expect(t!.drop.at.getTime()).toBe(later(480, NIGHT_BUS).getTime());
    expect(t!.totalPaise).toBeGreaterThan(0);
    expect(t!.issuedAt).toBeInstanceOf(Date);
    // nothing internal leaves through it: no ids, no full phone, no token
    expect(JSON.stringify(t)).not.toContain('9840012345');
    expect(Object.keys(t!).sort()).toEqual(['board', 'code', 'drop', 'issuedAt', 'passengers', 'phoneMasked', 'status', 'totalPaise', 'trip']);
    expect(Object.keys(t!.trip).sort()).toEqual(['busCode', 'busName', 'departAt', 'routeName']);
    expect(Object.keys(t!.board).sort()).toEqual(['at', 'city', 'point']);
    expect(Object.keys(t!.passengers[0]!).sort()).toEqual(['age', 'gender', 'name', 'seats']);
  });

  it('lists a passenger’s second seat with them', async () => {
    const w = await world(db);
    const b = await holdSeats(hold(w.tripId, [one('S1', 0, { fromSeq: 0, toSeq: 2 }), one('S2', 0, { fromSeq: 2, toSeq: 3 })], { paid: {} }), w.ravi, NOW, db);
    const t = await getTicket(await tokenOf(b.bookingId), db);
    expect(t!.passengers).toEqual([{ name: 'Meena R', age: 30, gender: 'female', seats: ['S1', 'S2'] }]);
  });

  it('is no ticket for a hold, a hold let go, or a hold that ran out', async () => {
    const w = await world(db);
    const held = await holdSeats(hold(w.tripId, [one('S1')]), w.team, NOW, db);
    expect(await getTicket(await tokenOf(held.bookingId), db)).toBeNull();

    const gone = await holdSeats(hold(w.tripId, [one('S2')]), w.team, NOW, db);
    await releaseHold(gone.bookingId, w.team, NOW, db);
    expect(await getTicket(await tokenOf(gone.bookingId), db)).toBeNull();

    await sweepExpired(later(24 * 60), db);
    const [row] = await db.select({ status: bookings.status }).from(bookings).where(eq(bookings.id, held.bookingId));
    expect(row!.status).toBe('expired');
    expect(await getTicket(await tokenOf(held.bookingId), db)).toBeNull();
  });

  it('shows a cancelled booking as cancelled', async () => {
    const w = await world(db);
    const b = await holdSeats(hold(w.tripId, [one('S1')], { paid: {} }), w.admin, NOW, db);
    await db.update(bookings).set({ status: 'cancelled' }).where(eq(bookings.id, b.bookingId));
    expect((await getTicket(await tokenOf(b.bookingId), db))?.status).toBe('cancelled');
  });

  it('is no ticket for an unknown token, a malformed one, or the booking code', async () => {
    const w = await world(db);
    const b = await holdSeats(hold(w.tripId, [one('S1')], { paid: {} }), w.admin, NOW, db);
    expect(await getTicket('AAAAAAAAAAAAAAAAAAAAAA', db)).toBeNull();
    expect(await getTicket('', db)).toBeNull();
    expect(await getTicket("' OR 1=1 --", db)).toBeNull();
    expect(await getTicket(b.code, db)).toBeNull();
    expect(await getTicket(b.code.toLowerCase(), db)).toBeNull();
    expect(await getTicket(b.code.replace('-', ''), db)).toBeNull();
    // the token with its letters' case changed (the column's collation ignores case)
    const token = await tokenOf(b.bookingId);
    const flipped = [...token].map((c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase())).join('');
    expect(flipped).not.toBe(token);
    expect(await getTicket(flipped, db)).toBeNull();
    expect(await getTicket(token, db)).not.toBeNull();
  });
});

describe('ticket messages', () => {
  it('is registered once on onConfirmed', () => {
    expect(onConfirmed.filter((h) => h === queueTicketMessages)).toHaveLength(1);
  });

  it('queues one SMS and one email when the booking is paid at once, with the ticket link and first names only', async () => {
    const w = await world(db);
    const b = await holdSeats(
      hold(w.tripId, [one('S1'), one('S2', 1)], {
        paid: {},
        email: 'Priya@Example.com',
        passengers: [
          { name: 'Priya Sundaram', age: 28, gender: 'female' },
          { name: 'Ravi Shankar', age: 30, gender: 'male' },
        ],
      }),
      w.admin,
      NOW,
      db,
    );
    const token = await tokenOf(b.bookingId);
    const rows = await rowsOf(b.bookingId);
    expect(rows.map((r) => r.channel).sort()).toEqual(['email', 'sms']);
    const sms = rows.find((r) => r.channel === 'sms')!;
    const email = rows.find((r) => r.channel === 'email')!;
    expect(sms.toAddress).toBe('9840012345');
    expect(email.toAddress).toBe('priya@example.com');
    expect(email.subject).toContain(b.code);
    for (const r of rows) {
      expect(r.status).toBe('queued');
      expect(r.body).toContain(ticketUrl(token));
      expect(r.body).toContain(b.code);
      expect(r.body).toContain('Priya');
      expect(r.body).toContain('Ravi');
      // no surnames, ages, phone number or email in the text
      expect(r.body).not.toContain('Sundaram');
      expect(r.body).not.toContain('Shankar');
      expect(r.body).not.toContain('98400');
      expect(r.body.toLowerCase()).not.toContain('priya@example.com');
      expect(r.body).not.toMatch(/\b28\b/);
    }
    expect(sms.body.length).toBeLessThanOrEqual(320);
  });

  it('queues only the SMS when no email was given, on "Payment received"', async () => {
    const w = await world(db);
    const b = await holdSeats(hold(w.tripId, [one('S1')]), w.team, NOW, db);
    expect(await rowsOf(b.bookingId)).toHaveLength(0);
    await confirmBooking(b.bookingId, {}, w.team, NOW, db);
    const rows = await rowsOf(b.bookingId);
    expect(rows.map((r) => r.channel)).toEqual(['sms']);
    expect(rows[0]!.body).toContain(ticketUrl(await tokenOf(b.bookingId)));
  });

  it('queues nothing for a hold that is let go', async () => {
    const w = await world(db);
    const b = await holdSeats(hold(w.tripId, [one('S1')], { email: 'a@b.in' }), w.team, NOW, db);
    await releaseHold(b.bookingId, w.team, NOW, db);
    expect(await rowsOf(b.bookingId)).toHaveLength(0);
  });

  it('leaves every row queued while no sender is switched on', async () => {
    const w = await world(db);
    const b = await holdSeats(hold(w.tripId, [one('S1')], { paid: {}, email: 'a@b.in' }), w.admin, NOW, db);
    expect(await drainOutbox(10, db)).toEqual({ sent: 0, off: 0, failed: 0 });
    const rows = await rowsOf(b.bookingId);
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.status === 'queued' && r.tries === 0)).toBe(true);
  });
});
