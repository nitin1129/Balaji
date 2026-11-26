import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { agentProfiles, chatMessages, chatThreads, enquiries, users } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import type { SessionUser } from '@/lib/roles';
import { busesOnDate, customerThreads, routeEnds, routingPreview, trackEnquiries, trackEnquiry } from '@/lib/server/customer';
import { NIGHT_BUS, NOW, later, world, type World } from './booking-world';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
});

afterAll(async () => {
  await closeTestDb();
});

async function customer(name = 'Meena R', phone = '9840012345'): Promise<SessionUser> {
  const [c] = await db.insert(users).values({ role: 'customer', name, phone, status: 'active' });
  return { id: Number(c.insertId), role: 'customer', name, busId: null };
}

async function anAgent(name: string, city: string, phone: string): Promise<SessionUser> {
  const [u] = await db.insert(users).values({ role: 'agent', name, phone, status: 'active' });
  const id = Number(u.insertId);
  await db.insert(agentProfiles).values({ userId: id, city, approvedAt: NOW, verifiedByCall: true });
  return { id, role: 'agent', name, busId: null };
}

async function anEnquiry(w: World, me: SessionUser, over: Partial<typeof enquiries.$inferInsert> = {}) {
  const [e] = await db.insert(enquiries).values({
    customerId: me.id,
    tripId: w.tripId,
    fromSeq: 0,
    toSeq: 3,
    seats: [{ label: 'S1', seatClass: 'seater' as const, farePaise: 50_000, partly: false, fareProvisional: false }],
    seaterCount: 1,
    passengers: [{ name: 'Meena R', age: 30, gender: 'female' as const }],
    contactPhone: '9840012345',
    totalPaise: 50_000,
    status: 'sent',
    createdAt: NOW,
    route: 'agents',
    teamAt: later(5),
    ...over,
  });
  return Number(e.insertId);
}

describe('routingPreview', () => {
  it('names the boarding city when it has an agent, with the short window for travel tomorrow', async () => {
    const w = await world(db);
    await anAgent('Selvam', 'Chennai', '9840022222');
    expect(await routingPreview(w.tripId, 0, 3, NOW, db)).toEqual({ kind: 'agent', city: 'Chennai', minutes: 5 });
  });

  it('falls back to the drop city, then to the team', async () => {
    const w = await world(db);
    expect(await routingPreview(w.tripId, 0, 3, NOW, db)).toEqual({ kind: 'team' });
    await anAgent('Babu', 'Madurai', '9840033333');
    expect(await routingPreview(w.tripId, 0, 3, NOW, db)).toMatchObject({ kind: 'agent', city: 'Madurai' });
    expect(await routingPreview(999_999, 0, 3, NOW, db)).toEqual({ kind: 'team' });
  });
});

describe('busesOnDate', () => {
  it('lists the route end to end on the day it leaves, with seats left and the lowest fare', async () => {
    const w = await world(db);
    expect(await routeEnds(db)).toEqual([{ routeId: w.routeId, name: 'Chennai to Madurai', fromCity: 'Chennai', toCity: 'Madurai' }]);
    const day = await busesOnDate('2027-03-10', NOW, db);
    expect(day).toHaveLength(1);
    expect(day[0]).toMatchObject({ tripId: w.tripId, fromCity: 'Chennai', toCity: 'Madurai', fromSeq: 0, toSeq: 3, fareFromPaise: 50_000 });
    expect(day[0].departAt).toEqual(NIGHT_BUS);
    // S4 is the conductor's quota: never counted
    expect(day[0].seatsLeft).toBe(11);
    expect(await busesOnDate('2027-03-09', NOW, db)).toEqual([]);
  });
});

describe('trackEnquiries', () => {
  it('says who has it and where it stands, the customer’s own only', async () => {
    const w = await world(db);
    const me = await customer();
    const other = await customer('Someone Else', '9840099999');
    const selvam = await anAgent('Selvam Kumar', 'Chennai', '9840022222');
    const waiting = await anEnquiry(w, me);
    const claimed = await anEnquiry(w, me, { status: 'claimed', claimedBy: selvam.id, claimedAt: later(1) });
    await anEnquiry(w, other);

    const list = await trackEnquiries(me, NOW, db);
    expect(list.map((e) => e.id).sort()).toEqual([waiting, claimed].sort());
    const a = list.find((e) => e.id === waiting)!;
    expect(a).toMatchObject({ stage: 'received', handler: null, agentCity: 'Chennai', pay: null, unread: 0 });
    const b = list.find((e) => e.id === claimed)!;
    expect(b).toMatchObject({ stage: 'processing', handler: { kind: 'agent', firstName: 'Selvam' } });

    // the agent writes: Contacting you, and one unread for the customer
    const [t] = await db.insert(chatThreads).values({ enquiryId: claimed, kind: 'customer' });
    await db.insert(chatMessages).values({ threadId: Number(t.insertId), authorId: selvam.id, kind: 'text', body: 'I am checking seats now', createdAt: later(3) });
    const again = await trackEnquiry(claimed, me, NOW, db);
    expect(again).toMatchObject({ stage: 'contacting', unread: 1, contactedAt: later(3) });
    expect(await trackEnquiry(claimed, other, NOW, db)).toBeNull();
  });
});

describe('customerThreads', () => {
  it('one per enquiry, with the last message first', async () => {
    const w = await world(db);
    const me = await customer();
    const quiet = await anEnquiry(w, me);
    const talked = await anEnquiry(w, me, { route: 'team', teamAt: NOW });
    const [t] = await db.insert(chatThreads).values({ enquiryId: talked, kind: 'customer' });
    await db.insert(chatMessages).values({ threadId: Number(t.insertId), authorId: me.id, kind: 'text', body: 'Is a lower berth free?', createdAt: later(2) });

    const threads = await customerThreads(me, NOW, db);
    expect(threads.map((x) => x.enquiryId)).toEqual([talked, quiet]);
    expect(threads[0]).toMatchObject({ route: 'team', last: { text: 'Is a lower berth free?', mine: true }, unread: 0 });
    expect(threads[1]).toMatchObject({ threadId: null, last: null });
  });
});
