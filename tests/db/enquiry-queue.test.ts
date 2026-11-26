import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { agentProfiles, enquiries, enquiryEvents, users } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import type { SessionUser } from '@/lib/roles';
import { agentAsks, agentInbox, claimEnquiry, listQueue, QueueError, releaseEnquiry, routingFor, sweepToTeam, takeBack, TEAM_HAS_IT } from '@/lib/server/enquiry-queue';
import { NOW, later, world, type World } from './booking-world';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
});

afterAll(async () => {
  await closeTestDb();
});

async function anAgent(name: string, city: string, phone: string): Promise<SessionUser> {
  const [u] = await db.insert(users).values({ role: 'agent', name, phone, status: 'active' });
  const id = Number(u.insertId);
  await db.insert(agentProfiles).values({ userId: id, city, approvedAt: NOW, verifiedByCall: true });
  return { id, role: 'agent', name, busId: null };
}

/** Meena, the customer behind every enquiry here: one account per phone, made the first time. */
async function meena(): Promise<number> {
  const [had] = await db.select({ id: users.id }).from(users).where(eq(users.phone, '9840012345'));
  if (had) return had.id;
  const [c] = await db.insert(users).values({ role: 'customer', name: 'Meena R', phone: '9840012345', status: 'active' });
  return Number(c.insertId);
}

/** An enquiry routed the way createEnquiry routes it (Chennai to Madurai on the night bus, which is tomorrow). */
async function anEnquiry(w: World, asked: 'agents' | 'team' = 'agents', fromSeq = 0, toSeq = 3) {
  const customerId = await meena();
  const routing = await routingFor(w.tripId, fromSeq, toSeq, asked, NOW, db);
  const [e] = await db.insert(enquiries).values({
    customerId,
    tripId: w.tripId,
    fromSeq,
    toSeq,
    seats: [{ label: 'S1', seatClass: 'seater' as const, farePaise: 50_000, partly: false, fareProvisional: false }],
    seaterCount: 1,
    passengers: [{ name: 'Meena R', age: 30, gender: 'female' as const }],
    contactPhone: '9840012345',
    totalPaise: 50_000,
    status: 'sent',
    createdAt: NOW,
    route: routing.route,
    teamAt: routing.teamAt,
  });
  return { id: Number(e.insertId), routing };
}

describe('routing', () => {
  it('goes to agents of the boarding or drop city, with the short window for travel tomorrow', async () => {
    const w = await world(db);
    const madurai = await anAgent('Selvam', 'Madurai', '9840022222');
    const { routing } = await anEnquiry(w);
    expect(routing).toEqual({ route: 'agents', teamAt: later(5), agentIds: [madurai.id] });
  });

  it('goes to the team when no agent works either city, or the customer asked for the team', async () => {
    const w = await world(db);
    expect((await anEnquiry(w)).routing.route).toBe('team');
    await anAgent('Selvam', 'Madurai', '9840022222');
    expect((await anEnquiry(w, 'team')).routing).toMatchObject({ route: 'team', teamAt: NOW });
  });
});

describe('claiming', () => {
  it('the agent inbox shows only his city and empties after team_at', async () => {
    const w = await world(db);
    const madurai = await anAgent('Selvam', 'Madurai', '9840022222');
    const salem = await anAgent('Babu', 'Salem', '9840033333');
    const e = await anEnquiry(w);
    expect((await agentInbox(madurai, NOW, db)).open.map((q) => q.id)).toEqual([e.id]);
    expect((await agentInbox(salem, NOW, db)).open).toEqual([]);
    expect((await agentInbox(madurai, later(6), db)).open).toEqual([]);
  });

  it('the team queue hides the agent window, then shows it', async () => {
    const w = await world(db);
    await anAgent('Selvam', 'Madurai', '9840022222');
    const e = await anEnquiry(w);
    expect(await listQueue(w.team, NOW, db)).toEqual([]);
    expect((await listQueue(w.team, later(6), db)).map((q) => q.id)).toEqual([e.id]);
    expect((await listQueue(w.admin, NOW, db)).map((q) => q.id)).toEqual([e.id]);
    await expect(claimEnquiry(e.id, w.team, NOW, db)).rejects.toBeInstanceOf(QueueError);
  });

  it('two agents at once: one wins; an agent after team_at is told the team has it', async () => {
    const w = await world(db);
    const a = await anAgent('Selvam', 'Madurai', '9840022222');
    const b = await anAgent('Ravi T', 'Chennai', '9840033333');
    const e = await anEnquiry(w);
    const results = await Promise.allSettled([claimEnquiry(e.id, a, NOW, db), claimEnquiry(e.id, b, NOW, db)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const late = await anEnquiry(w);
    await expect(claimEnquiry(late.id, a, later(5), db)).rejects.toThrow(TEAM_HAS_IT);
  });

  it('admin claims anything; take back sends an agent claim to the team queue', async () => {
    const w = await world(db);
    const a = await anAgent('Selvam', 'Madurai', '9840022222');
    const e = await anEnquiry(w);
    await claimEnquiry(e.id, a, NOW, db);
    await takeBack(e.id, w.admin, later(1), db);
    const [row] = await db.select().from(enquiries).where(eq(enquiries.id, e.id));
    expect(row).toMatchObject({ route: 'team', claimedBy: null, status: 'sent' });
    const kinds = (await db.select({ k: enquiryEvents.kind }).from(enquiryEvents).where(eq(enquiryEvents.enquiryId, e.id))).map((x) => x.k);
    expect(kinds).toContain('taken_back');
    await claimEnquiry(e.id, w.admin, later(2), db);
    await releaseEnquiry(e.id, w.admin, later(3), db);
  });

  it('the trip conductor sees agent asks for his trips only', async () => {
    const w = await world(db);
    const a = await anAgent('Selvam', 'Madurai', '9840022222');
    const e = await anEnquiry(w);
    await claimEnquiry(e.id, a, NOW, db);
    expect((await agentAsks(w.ravi, NOW, db)).map((q) => q.id)).toEqual([e.id]);
    expect(await agentAsks(w.kumar, NOW, db)).toEqual([]);
  });
});

describe('the sweep', () => {
  it('moves unclaimed agent enquiries to the team once', async () => {
    const w = await world(db);
    await anAgent('Selvam', 'Madurai', '9840022222');
    const e = await anEnquiry(w);
    expect(await db.transaction((tx) => sweepToTeam(later(6), tx))).toEqual([{ enquiryId: e.id }]);
    expect(await db.transaction((tx) => sweepToTeam(later(7), tx))).toEqual([]);
  });
});
