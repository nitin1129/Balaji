import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { seatRequests } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { getTripDesk } from '@/lib/server/desk';
import { BookingError, addSeatToHold, confirmBooking, holdSeats } from '@/lib/server/holds';
import { saveSettings } from '@/lib/server/settings';
import { bookingPassengers } from '@/lib/db/schema';
import { NIGHT_BUS, NOW, hold, later, one, world } from './booking-world';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

/* The booking rules from Settings reach the engine and the desk: the staff seat limit, the sale
   cutoff before boarding (admin and team only), and when a seat request goes to the team. */

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
});

afterAll(async () => {
  await closeTestDb();
});

async function refused(p: Promise<unknown>): Promise<BookingError> {
  try {
    await p;
  } catch (error) {
    if (error instanceof BookingError) return error;
    throw error;
  }
  throw new Error('expected a refusal');
}

describe('staffMaxSeats', () => {
  it('limits one staff booking to the seats set, and adding a seat to it too', async () => {
    const w = await world(db);
    await saveSettings({ staffMaxSeats: 2 }, w.admin.id, db);
    const e = await refused(holdSeats(hold(w.tripId, [one('S1', 0), one('S2', 1), one('S3', 2)]), w.team, NOW, db));
    expect(e.fields.seats).toBe('One booking can have at most 2 seats.');

    const two = await holdSeats(hold(w.tripId, [one('S1', 0), one('S2', 1)]), w.team, NOW, db);
    const [p] = await db.select({ id: bookingPassengers.id }).from(bookingPassengers).where(eq(bookingPassengers.bookingId, two.bookingId)).limit(1);
    const more = await refused(addSeatToHold(two.bookingId, p.id, { label: 'S3', fromSeq: 0, toSeq: 3 }, w.team, later(1), db));
    expect(more.fields.seats).toBe('One booking can have at most 2 seats.');
  });
});

describe('saleCutoffMinutes', () => {
  it('stops admin and team that many minutes before boarding, never the trip’s conductor', async () => {
    const w = await world(db);
    await saveSettings({ saleCutoffMinutes: 30 }, w.admin.id, db);
    const inside = later(-20, NIGHT_BUS);
    const team = await refused(holdSeats(hold(w.tripId, [one('S1')]), w.team, inside, db));
    expect(team.fields.form).toBe('Sales close 30 minutes before boarding. This bus boards at Chennai at 9:30 PM.');
    const admin = await refused(holdSeats(hold(w.tripId, [one('S1')]), w.admin, inside, db));
    expect(admin.fields.form).toContain('Sales close 30 minutes before boarding');

    // the conductor sells on, and the team still can before the cutoff
    expect((await holdSeats(hold(w.tripId, [one('S1')]), w.ravi, inside, db)).status).toBe('held');
    expect((await holdSeats(hold(w.tripId, [one('S2')]), w.team, later(-31, NIGHT_BUS), db)).status).toBe('held');
  });

  it('takes payment for a live hold inside the cutoff, but not for a hold that ran out (that is a new sale)', async () => {
    const w = await world(db);
    await saveSettings({ saleCutoffMinutes: 30 }, w.admin.id, db);
    // held 45 minutes before boarding, 20 minutes' hold: live until 25 minutes before
    const live = await holdSeats(hold(w.tripId, [one('S1')]), w.team, later(-45, NIGHT_BUS), db);
    expect((await confirmBooking(live.bookingId, {}, w.team, later(-28, NIGHT_BUS), db)).code).toBe(live.code);

    const ran = await holdSeats(hold(w.tripId, [one('S2')]), w.team, later(-60, NIGHT_BUS), db);
    // ran out 40 minutes before boarding; payment 20 minutes before is refused
    const late = await refused(confirmBooking(ran.bookingId, {}, w.team, later(-20, NIGHT_BUS), db));
    expect(late.fields.form).toContain('Sales close 30 minutes before boarding');
    // before the cutoff it is still taken
    expect((await confirmBooking(ran.bookingId, {}, w.team, later(-35, NIGHT_BUS), db)).code).toBe(ran.code);
  });

  it('shows the cutoff on the desk as the reason sales are closed', async () => {
    const w = await world(db);
    await saveSettings({ saleCutoffMinutes: 30 }, w.admin.id, db);
    const desk = await getTripDesk(w.tripId, 0, 3, w.team, later(-20, NIGHT_BUS), db);
    expect(desk!.viewer).toMatchObject({ windowOpen: false, why: 'Sales close 30 minutes before boarding' });
    const ravi = await getTripDesk(w.tripId, 0, 3, w.ravi, later(-20, NIGHT_BUS), db);
    expect(ravi!.viewer.windowOpen).toBe(true);
    // once the bus has left, that is the reason
    const gone = await getTripDesk(w.tripId, 0, 3, w.team, later(5, NIGHT_BUS), db);
    expect(gone!.viewer.why).toBe('The bus has left Chennai');
  });
});

describe('request escalation', () => {
  it('stores escalates_at from the settings', async () => {
    const w = await world(db);
    await saveSettings({ requestEscalateMinutes: 25, requestEscalateUrgentMinutes: 7, requestUrgentHours: 2 }, w.admin.id, db);
    // L3 sold Chennai to Villupuram; the team asks for Villupuram to Madurai, 34 hours before boarding
    await holdSeats(hold(w.tripId, [one('L3')], { fromSeq: 0, toSeq: 1, paid: {} }), w.admin, NOW, db);
    await holdSeats(hold(w.tripId, [one('L3', 0, undefined, { fromSeq: 1, toSeq: 3 })]), w.team, NOW, db);
    const [r] = await db.select({ escalatesAt: seatRequests.escalatesAt }).from(seatRequests);
    expect(r.escalatesAt.getTime()).toBe(later(25).getTime());
  });
});
