import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/lib/db/client';
import { holdSeats, releaseHold } from '@/lib/server/holds';
import { passengerList } from '@/lib/server/passengers';
import { NIGHT_BUS, NOW, addUser, hold, later, nextDayTrip, one, world } from './booking-world';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
});

afterAll(async () => {
  await closeTestDb();
});

/** Wednesday's trip (Ravi's): two boarding at Chennai, one at Villupuram on two seats, one at Trichy, one only held, one let go. */
async function aBus() {
  const w = await world(db);
  const priya = await holdSeats(
    hold(w.tripId, [one('S2'), one('S1', 1)], {
      paid: {},
      passengers: [
        { name: 'Priya S', age: 28, gender: 'female' },
        { name: 'Arun S', age: 31, gender: 'male' },
      ],
    }),
    w.admin,
    NOW,
    db,
  );
  const lakshmi = await holdSeats(
    hold(w.tripId, [one('S5')], { fromSeq: 2, toSeq: 3, paid: {}, phone: '90000 11111', passengers: [{ name: 'Lakshmi', age: 60, gender: 'female' }] }),
    w.team,
    NOW,
    db,
  );
  const meena = await holdSeats(
    hold(w.tripId, [one('S6', 0, { fromSeq: 1, toSeq: 2 }), one('S7', 0, { fromSeq: 2, toSeq: 3 })], { fromSeq: 1, toSeq: 3, paid: {}, phone: '9111122222' }),
    w.ravi,
    NOW,
    db,
  );
  await holdSeats(hold(w.tripId, [one('S8')], { passengers: [{ name: 'Only Held', age: 50, gender: 'male' }] }), w.team, NOW, db);
  const gone = await holdSeats(hold(w.tripId, [one('S3')], { passengers: [{ name: 'Let Go', age: 50, gender: 'male' }] }), w.team, NOW, db);
  await releaseHold(gone.bookingId, w.team, NOW, db);
  return { w, priya, lakshmi, meena };
}

describe('passengerList', () => {
  it('lists the booked passengers in boarding order, holds left out, extra seats with their passenger', async () => {
    const { w, priya, lakshmi, meena } = await aBus();
    const list = await passengerList(w.tripId, w.ravi, db);
    expect(list).not.toBeNull();
    expect(list!.trip).toMatchObject({ id: w.tripId, routeName: 'Chennai to Madurai', busCode: 'bus_101' });
    expect(list!.trip.departAt.getTime()).toBe(NIGHT_BUS.getTime());
    expect(list!.savedAt).toBeInstanceOf(Date);
    expect(list!.lines.map((l) => [l.boardSeq, l.city, l.name, l.seatLabels])).toEqual([
      [0, 'Chennai', 'Arun S', ['S1']],
      [0, 'Chennai', 'Priya S', ['S2']],
      [1, 'Villupuram', 'Meena R', ['S6', 'S7']],
      [2, 'Trichy', 'Lakshmi', ['S5']],
    ]);
    const arun = list!.lines[0]!;
    expect(arun).toMatchObject({ point: 'Koyambedu', age: 31, gender: 'male', phone: '9840012345', code: priya.code, paid: true, dropCity: 'Madurai' });
    expect(arun.at.getTime()).toBe(NIGHT_BUS.getTime());
    const m = list!.lines[2]!;
    expect(m).toMatchObject({ point: 'New bus stand', code: meena.code, phone: '9111122222', dropCity: 'Madurai' });
    expect(m.at.getTime()).toBe(later(150, NIGHT_BUS).getTime());
    expect(list!.lines[3]).toMatchObject({ code: lakshmi.code, phone: '9000011111', dropCity: 'Madurai' });
    expect(list!.lines.some((l) => l.name === 'Only Held' || l.name === 'Let Go')).toBe(false);
  });

  it('is for the trip’s conductor, and admin and the team; nobody else', async () => {
    const { w } = await aBus();
    expect((await passengerList(w.tripId, w.admin, db))?.lines).toHaveLength(4);
    expect((await passengerList(w.tripId, w.team, db))?.lines).toHaveLength(4);
    expect(await passengerList(w.tripId, w.kumar, db)).toBeNull();
    const agent = await addUser(db, 'Agent A', 'agent');
    const customer = await addUser(db, 'Cust C', 'customer');
    expect(await passengerList(w.tripId, agent, db)).toBeNull();
    expect(await passengerList(w.tripId, customer, db)).toBeNull();
    // Ravi on Kumar's trip of the same bus
    const tripB = await nextDayTrip(db, w, w.kumar.id);
    expect(await passengerList(tripB, w.ravi, db)).toBeNull();
    expect((await passengerList(tripB, w.kumar, db))?.lines).toEqual([]);
  });

  it('is null for a trip that does not exist or a bad id', async () => {
    const { w } = await aBus();
    expect(await passengerList(999_999, w.admin, db)).toBeNull();
    expect(await passengerList(0, w.admin, db)).toBeNull();
    expect(await passengerList(Number.NaN, w.admin, db)).toBeNull();
  });
});
