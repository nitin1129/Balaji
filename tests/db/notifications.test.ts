import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { notifications, seatRequests, users } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { holdSeats } from '@/lib/server/holds';
import { listNotices, markNoticesRead, navBadges, notify, sweepNotices } from '@/lib/server/notifications';
import { NOW, addUser, hold, later, one, world } from './booking-world';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
});

afterAll(async () => {
  await closeTestDb();
});

const rowsFor = (userId: number) => db.select().from(notifications).where(eq(notifications.userId, userId));

describe('notify', () => {
  it('tells the people named, never the actor', async () => {
    const w = await world(db);
    await notify({ userIds: [w.team.id, w.admin.id] }, { kind: 'enquiry_new', text: 'New enquiry for Madurai', href: '/team/queue/1', actorId: w.admin.id }, db);
    expect(await rowsFor(w.team.id)).toHaveLength(1);
    expect(await rowsFor(w.admin.id)).toHaveLength(0);
  });

  it('a role fan-out skips switched-off and pending accounts', async () => {
    const w = await world(db);
    const off = await addUser(db, 'Old hand', 'team');
    await db.update(users).set({ status: 'disabled' }).where(eq(users.id, off.id));
    const waiting = await addUser(db, 'New hand', 'team');
    await db.update(users).set({ status: 'pending' }).where(eq(users.id, waiting.id));
    await notify({ roles: ['team'] }, { kind: 'enquiry_to_team', text: 'An enquiry moved to the team', href: '/team/queue/1' }, db);
    expect(await rowsFor(w.team.id)).toHaveLength(1);
    expect(await rowsFor(off.id)).toHaveLength(0);
    expect(await rowsFor(waiting.id)).toHaveLength(0);
  });

  it('with dedupe, does not repeat an unread notice with the same link', async () => {
    const w = await world(db);
    const n = { kind: 'chat_message' as const, text: 'Meena: hello', href: '/team/queue/1', dedupe: true };
    await notify({ userIds: [w.team.id] }, n, db);
    await notify({ userIds: [w.team.id] }, n, db);
    expect(await rowsFor(w.team.id)).toHaveLength(1);
  });

  it('keeps links on this site', async () => {
    const w = await world(db);
    await notify({ userIds: [w.team.id] }, { kind: 'enquiry_new', text: 'x', href: 'https://evil.example/' }, db);
    expect((await rowsFor(w.team.id))[0].href).toBe('/');
  });
});

describe('the bell', () => {
  it('lists only the viewer’s notices, newest first, and marks one or all read', async () => {
    const w = await world(db);
    await notify({ userIds: [w.team.id] }, { kind: 'enquiry_new', text: 'First', href: '/team/queue/1' }, db);
    await notify({ userIds: [w.team.id] }, { kind: 'enquiry_new', text: 'Second', href: '/team/queue/2' }, db);
    await notify({ userIds: [w.admin.id] }, { kind: 'agent_signup', text: 'Not yours', href: '/admin/agents' }, db);
    const mine = await listNotices(w.team, 20, db);
    expect(mine.unread).toBe(2);
    expect(mine.items.map((n) => n.text).sort()).toEqual(['First', 'Second']);

    // someone else's id is ignored
    const adminId = (await rowsFor(w.admin.id))[0].id;
    await markNoticesRead(w.team, [mine.items[0].id, adminId], db);
    expect((await listNotices(w.team, 20, db)).unread).toBe(1);
    expect((await listNotices(w.admin, 20, db)).unread).toBe(1);

    await markNoticesRead(w.team, 'all', db);
    expect((await listNotices(w.team, 20, db)).unread).toBe(0);
  });
});

describe('the sweep', () => {
  it('sends the escalation notice once across two runs', async () => {
    const w = await world(db);
    // L3 sold Chennai to Trichy, then asked for by the team for the whole way: a seat request
    await holdSeats(hold(w.tripId, [one('L3')], { fromSeq: 0, toSeq: 2, paid: {}, passengers: [{ name: 'Selvi', age: 50, gender: 'female' }] }), w.admin, NOW, db);
    await holdSeats(hold(w.tripId, [{ label: 'L3', passenger: 0, partly: { fromSeq: 2, toSeq: 3 } }]), w.team, NOW, db);
    const [r] = await db.select({ id: seatRequests.id, escalatesAt: seatRequests.escalatesAt }).from(seatRequests).limit(1);
    expect(r).toBeDefined();
    const after = later(1, r.escalatesAt);
    expect(await sweepNotices(after, db)).toBe(1);
    expect(await sweepNotices(later(5, after), db)).toBe(0);
    expect((await rowsFor(w.admin.id)).filter((n) => n.kind === 'request_escalated')).toHaveLength(1);
  });
});

describe('navBadges', () => {
  it('a customer and an agent with nothing waiting get no counts', async () => {
    const w = await world(db);
    const agent = await addUser(db, 'Arun', 'agent');
    expect(await navBadges(agent, NOW, db)).toEqual({});
    expect(await navBadges(w.ravi, NOW, db)).toEqual({});
  });
});
