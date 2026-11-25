import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { bookings } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { confirmBooking, holdSeats } from '@/lib/server/holds';
import { getBooking, listBookings } from '@/lib/server/bookings';
import { NIGHT_BUS, NOW, hold, later, nextDayTrip, one, world } from './booking-world';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
});

afterAll(async () => {
  await closeTestDb();
});

/**
 * Priya's paid booking (BR-7K4Q2M, phone 98400 12345) and Arun's hold by the team on Wednesday's trip
 * (Ravi's); a Trichy to Madurai seat on the same trip (boards after midnight, so Thursday); and a
 * conductor sale on Thursday's trip (Kumar's).
 */
async function someBookings() {
  const w = await world(db);
  const priya = await holdSeats(
    hold(w.tripId, [one('S1'), one('S2', 1)], { paid: {}, passengers: [{ name: 'Priya S', age: 28, gender: 'female' }, { name: 'Ravi S', age: 30, gender: 'male' }] }),
    w.admin,
    NOW,
    db,
  );
  await db.update(bookings).set({ code: 'BR-7K4Q2M' }).where(eq(bookings.id, priya.bookingId));
  const arun = await holdSeats(hold(w.tripId, [one('S3')], { phone: '91234 56789', passengers: [{ name: 'Arun K', age: 40, gender: 'male' }] }), w.team, NOW, db);
  const late = await holdSeats(
    hold(w.tripId, [one('S5')], { fromSeq: 2, toSeq: 3, phone: '9000011111', passengers: [{ name: 'Lakshmi', age: 60, gender: 'female' }] }),
    w.team,
    NOW,
    db,
  );
  const tripB = await nextDayTrip(db, w, w.kumar.id);
  const roadside = await holdSeats(hold(tripB, [one('S4')], { paid: {}, phone: '9555512345', passengers: [{ name: 'Murugan', age: 45, gender: 'male' }] }), w.kumar, NOW, db);
  return { w, tripB, priya, arun, late, roadside };
}

const codes = (r: { rows: { code: string }[] }) => r.rows.map((b) => b.code).sort();

describe('listBookings', () => {
  it('lists every booking newest first, with its trip, seats, lead passenger and total', async () => {
    const { w, priya } = await someBookings();
    const all = await listBookings({}, w.admin, NOW, db);
    expect(all.total).toBe(4);
    const row = all.rows.find((r) => r.id === priya.bookingId)!;
    expect(row).toMatchObject({
      code: 'BR-7K4Q2M',
      status: 'confirmed',
      channel: 'admin',
      tripId: w.tripId,
      routeName: 'Chennai to Madurai',
      busCode: 'bus_101',
      boardCity: 'Chennai',
      dropCity: 'Madurai',
      seats: ['S1', 'S2'],
      lead: 'Priya S',
      passengers: 2,
      totalPaise: 100_000,
      phone: '9840012345',
    });
    expect(row.boardAt.getTime()).toBe(NIGHT_BUS.getTime());
  });

  it('filters by the India date the passenger boards', async () => {
    const { w, priya, arun, late, roadside } = await someBookings();
    expect(codes(await listBookings({ istDate: '2027-03-10' }, w.admin, NOW, db))).toEqual(['BR-7K4Q2M', arun.code].sort());
    // Trichy at 3 AM Thursday, and Thursday's trip
    expect(codes(await listBookings({ istDate: '2027-03-11' }, w.admin, NOW, db))).toEqual([late.code, roadside.code].sort());
    expect((await listBookings({ istDate: '2027-03-12' }, w.admin, NOW, db)).total).toBe(0);
  });

  it('filters by status, channel, route and bus', async () => {
    const { w, arun, late, roadside } = await someBookings();
    expect(codes(await listBookings({ status: 'held' }, w.admin, NOW, db))).toEqual([arun.code, late.code].sort());
    expect(codes(await listBookings({ channel: 'conductor' }, w.admin, NOW, db))).toEqual([roadside.code]);
    expect((await listBookings({ routeId: w.routeId }, w.admin, NOW, db)).total).toBe(4);
    expect((await listBookings({ routeId: w.routeId + 9 }, w.admin, NOW, db)).total).toBe(0);
    expect((await listBookings({ busId: w.busId, status: 'confirmed' }, w.admin, NOW, db)).total).toBe(2);
  });

  it('finds a booking by code, phone digits or passenger name', async () => {
    const { w, roadside } = await someBookings();
    expect(codes(await listBookings({ q: 'BR-7K4' }, w.admin, NOW, db))).toEqual(['BR-7K4Q2M']);
    expect(codes(await listBookings({ q: ' br-7k4q2m ' }, w.admin, NOW, db))).toEqual(['BR-7K4Q2M']);
    expect(codes(await listBookings({ q: '7K4Q' }, w.admin, NOW, db))).toEqual(['BR-7K4Q2M']);
    expect(codes(await listBookings({ q: '98400' }, w.admin, NOW, db))).toEqual(['BR-7K4Q2M']);
    expect(codes(await listBookings({ q: '+91 98400 12' }, w.admin, NOW, db))).toEqual(['BR-7K4Q2M']);
    // the whole number with its country code or trunk 0, as people read it out
    expect(codes(await listBookings({ q: '919840012345' }, w.admin, NOW, db))).toEqual(['BR-7K4Q2M']);
    expect(codes(await listBookings({ q: '09840012345' }, w.admin, NOW, db))).toEqual(['BR-7K4Q2M']);
    expect(codes(await listBookings({ q: 'priya' }, w.admin, NOW, db))).toEqual(['BR-7K4Q2M']);
    // the second passenger's name finds it too
    expect(codes(await listBookings({ q: 'ravi s' }, w.admin, NOW, db))).toEqual(['BR-7K4Q2M']);
    expect(codes(await listBookings({ q: 'murug' }, w.admin, NOW, db))).toEqual([roadside.code]);
    expect((await listBookings({ q: 'nobody' }, w.admin, NOW, db)).total).toBe(0);
    // LIKE wildcards are only letters here
    expect((await listBookings({ q: '%' }, w.admin, NOW, db)).total).toBe(0);
  });

  it('shows a conductor only the trips he works, and nothing to anyone else', async () => {
    const { w, priya, arun, late, roadside } = await someBookings();
    expect(codes(await listBookings({}, w.kumar, NOW, db))).toEqual([roadside.code]);
    expect(codes(await listBookings({}, w.ravi, NOW, db))).toEqual(['BR-7K4Q2M', arun.code, late.code].sort());
    expect(codes(await listBookings({}, w.team, NOW, db))).toHaveLength(4);
    expect(priya.code).toBeTruthy();
    expect(await listBookings({}, { id: 999, role: 'agent', name: 'A', busId: null }, NOW, db)).toEqual({ rows: [], total: 0 });
  });

  it('pages 50 at a time with the total', async () => {
    const w = await world(db);
    await db.insert(bookings).values(
      Array.from({ length: 55 }, (_, i) => ({
        code: `BR-PAGE${String(i).padStart(2, '0')}`,
        ticketToken: `token-${i}`,
        tripId: w.tripId,
        fromSeq: 0,
        toSeq: 3,
        status: 'released' as const,
        channel: 'team' as const,
        bookedBy: w.team.id,
        contactPhone: '9840012345',
        totalPaise: 50_000,
        createdAt: later(i),
      })),
    );
    const first = await listBookings({}, w.admin, NOW, db);
    expect(first.total).toBe(55);
    expect(first.rows).toHaveLength(50);
    expect(first.rows[0].code).toBe('BR-PAGE54');
    const second = await listBookings({ page: 2 }, w.admin, NOW, db);
    expect(second.total).toBe(55);
    expect(second.rows.map((r) => r.code)).toEqual(['BR-PAGE04', 'BR-PAGE03', 'BR-PAGE02', 'BR-PAGE01', 'BR-PAGE00']);
    // no passengers or seats: still a row
    expect(second.rows[0]).toMatchObject({ seats: [], lead: null, passengers: 0 });
  });
});

describe('getBooking', () => {
  it('reads one booking with its passengers, seats, payment and what happened', async () => {
    const { w, arun } = await someBookings();
    await confirmBooking(arun.bookingId, { utr: '4321 0987 6543' }, w.team, later(5), db);
    const b = await getBooking(arun.bookingId, w.admin, db);
    expect(b).toMatchObject({
      id: arun.bookingId,
      code: arun.code,
      status: 'confirmed',
      channel: 'team',
      phone: '9123456789',
      email: null,
      totalPaise: 50_000,
      utr: '432109876543',
      bookedBy: 'Asha',
      confirmedBy: 'Asha',
      agent: null,
      board: { seq: 0, city: 'Chennai', point: 'Koyambedu' },
      drop: { seq: 3, city: 'Madurai', point: 'Mattuthavani' },
      trip: { id: w.tripId, routeName: 'Chennai to Madurai', busCode: 'bus_101', status: 'scheduled' },
    });
    expect(b!.ticketToken).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(b!.passengers).toEqual([
      {
        id: expect.any(Number),
        name: 'Arun K',
        age: 40,
        gender: 'male',
        items: [{ seatLabel: 'S3', seatClass: 'seater', fromSeq: 0, toSeq: 3, fromCity: 'Chennai', toCity: 'Madurai', farePaise: 50_000, isExtra: false, isQuota: false }],
      },
    ]);
    expect(b!.events.map((e) => [e.kind, e.by])).toEqual([
      ['held', 'Asha'],
      ['confirmed', 'Asha'],
    ]);
    expect(b!.events[1].text).toBe('UPI reference 432109876543');
    expect(b!.requests).toEqual([]);
  });

  it('shows a conductor only bookings on the trips he works', async () => {
    const { w, priya, roadside } = await someBookings();
    expect(await getBooking(priya.bookingId, w.kumar, db)).toBeNull();
    expect((await getBooking(priya.bookingId, w.ravi, db))?.code).toBe('BR-7K4Q2M');
    expect((await getBooking(roadside.bookingId, w.kumar, db))?.channel).toBe('conductor');
    expect(await getBooking(priya.bookingId + 999, w.admin, db)).toBeNull();
  });

  it('lists seat requests with the cities they are free between', async () => {
    const w = await world(db);
    await holdSeats(hold(w.tripId, [one('L3')], { fromSeq: 0, toSeq: 1, paid: {} }), w.admin, NOW, db);
    const asked = await holdSeats(hold(w.tripId, [one('L3', 0, undefined, { fromSeq: 1, toSeq: 3 })], { passengers: [{ name: 'Priya S', age: 28, gender: 'female' }] }), w.team, NOW, db);
    const b = await getBooking(asked.bookingId, w.team, db);
    expect(b!.requests).toEqual([{ seatLabel: 'L3', status: 'pending', freeFromCity: 'Villupuram', freeToCity: 'Madurai' }]);
  });
});
