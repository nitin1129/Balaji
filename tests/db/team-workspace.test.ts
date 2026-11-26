import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { enquiries } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import type { SessionUser } from '@/lib/roles';
import { markRead, messagesAfter, openThread, postSystem, postText } from '@/lib/server/chat';
import { holdSeats } from '@/lib/server/holds';
import { createPayRequest } from '@/lib/server/pay';
import { addProof } from '@/lib/server/payments';
import { saveUpiId } from '@/lib/server/upi';
import { enquiryPayment, teamThreads } from '@/lib/server/team-workspace';
import { NOW, addUser, hold, later, one, world, type World } from './booking-world';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

/* The ticket team's workspace reads: the Chats list and where an enquiry's payment stands.
   Written to run alone: npx vitest run tests/db/team-workspace.test.ts */

let db: Db;
let w: World;
let meena: SessionUser;
let priya: SessionUser;
let arun: SessionUser;
let bala: SessionUser;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
  w = await world(db);
  meena = await addUser(db, 'Meena', 'customer');
  priya = await addUser(db, 'Priya', 'customer');
  arun = await addUser(db, 'Arun', 'agent');
  bala = await addUser(db, 'Bala', 'team');
});

afterAll(async () => {
  await closeTestDb();
});

/** An enquiry on the night bus, Chennai to Madurai; `over` sets the customer, routing and the claim. */
async function anEnquiry(over: Partial<typeof enquiries.$inferInsert> = {}): Promise<number> {
  const [e] = await db.insert(enquiries).values({
    customerId: meena.id,
    tripId: w.tripId,
    fromSeq: 0,
    toSeq: 3,
    seats: [{ label: 'S1', seatClass: 'seater' as const, farePaise: 50_000, partly: false, fareProvisional: false }],
    seaterCount: 1,
    passengers: [{ name: 'Meena', age: 30, gender: 'female' as const }],
    contactPhone: '9840012345',
    totalPaise: 50_000,
    status: 'sent',
    createdAt: NOW,
    route: 'team',
    teamAt: NOW,
    ...over,
  });
  return Number(e.insertId);
}

/** The customer writes in their enquiry's chat. */
async function customerSays(enquiryId: number, who: SessionUser, body: string, at = later(1)) {
  const t = await openThread(enquiryId, 'customer', who, db);
  await postText(t!.threadId, body, who, at, db);
  return t!.threadId;
}

describe('teamThreads', () => {
  it('lists the chats on enquiries this person picked up and on the team’s unclaimed ones, with unread counts', async () => {
    const mine = await anEnquiry({ claimedBy: w.team.id, status: 'claimed' });
    const open = await anEnquiry({ customerId: priya.id });
    const mineThread = await customerSays(mine, meena, 'Is there a lower berth?');
    const openTid = await customerSays(open, priya, 'Any window seat?', later(2));

    const list = await teamThreads(w.team, later(3), db);
    expect(list.map((t) => t.threadId).sort()).toEqual([mineThread, openTid].sort());
    const a = list.find((t) => t.threadId === mineThread)!;
    expect(a).toMatchObject({ enquiryId: mine, customer: 'Meena', fromCity: 'Chennai', toCity: 'Madurai', preview: 'Is there a lower berth?', waiting: true, unread: 1, mine: true });
    expect(list.find((t) => t.threadId === openTid)).toMatchObject({ mine: false, waiting: true, unread: 1 });
  });

  it('leaves out another team member’s enquiry, an agent’s, one still with the agents, and closed ones', async () => {
    const others = await anEnquiry({ claimedBy: bala.id, status: 'claimed' });
    const agents = await anEnquiry({ claimedBy: arun.id, status: 'claimed', route: 'agents', teamAt: later(60 * 24 * 365) });
    const window = await anEnquiry({ route: 'agents', teamAt: later(60 * 24 * 365) });
    const closed = await anEnquiry({ claimedBy: w.team.id, status: 'cancelled' });
    await customerSays(others, meena, 'Hello?');
    await customerSays(agents, meena, 'Hello?');
    await customerSays(window, meena, 'Hello?');
    // a closed enquiry's thread opened earlier still has its messages; it is not on the list
    await postSystem(closed, 'customer', 'Closed', db);
    expect(await teamThreads(w.team, later(3), db)).toEqual([]);
    expect((await teamThreads(bala, later(3), db)).map((t) => t.enquiryId)).toEqual([others]);
  });

  it('a thread with only update lines, or never written in, is not listed; one answered is no longer waiting', async () => {
    const quiet = await anEnquiry({ claimedBy: w.team.id, status: 'claimed' });
    await openThread(quiet, 'customer', w.team, db);
    const answered = await anEnquiry({ claimedBy: w.team.id, status: 'claimed' });
    const threadId = await customerSays(answered, meena, 'Window please');
    await postText(threadId, 'Yes, S1 is a window seat.', w.team, later(2), db);
    const [m] = (await messagesAfter(threadId, 0, w.team, db))!.slice(-1);
    await markRead(threadId, w.team, m.id, db);

    const list = await teamThreads(w.team, later(3), db);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ enquiryId: answered, waiting: false, unread: 0, preview: 'Yes, S1 is a window seat.' });
  });

  it('puts unread first, then the customer waiting, then the latest', async () => {
    const read = await anEnquiry({ claimedBy: w.team.id, status: 'claimed' });
    const unread = await anEnquiry({ claimedBy: w.team.id, status: 'claimed' });
    const readThread = await customerSays(read, meena, 'First', later(1));
    await customerSays(unread, meena, 'Second', later(2));
    // the read one is newer, but the unread one comes first
    await customerSays(read, meena, 'Third', later(3));
    const seen = (await messagesAfter(readThread, 0, w.team, db))!;
    await markRead(readThread, w.team, seen[seen.length - 1].id, db);
    const list = await teamThreads(w.team, later(4), db);
    expect(list.map((t) => t.enquiryId)).toEqual([unread, read]);
  });

  it('customers, agents and conductors get nothing', async () => {
    const id = await anEnquiry({ claimedBy: w.team.id, status: 'claimed' });
    await customerSays(id, meena, 'Paid just now');
    expect(await teamThreads(w.team, later(2), db)).toHaveLength(1);
    expect(await teamThreads(meena, later(2), db)).toEqual([]);
    expect(await teamThreads(arun, later(2), db)).toEqual([]);
    expect(await teamThreads(w.ravi, later(2), db)).toEqual([]);
  });
});

describe('enquiryPayment', () => {
  it('says no pay link and no screenshot for a fresh hold, then the link, then the screenshot waiting', async () => {
    await saveUpiId({ vpa: 'busradio.a@ybl', payee: 'Bus Radio' }, w.admin, db);
    const { bookingId } = await holdSeats(hold(w.tripId, [one('S1')]), w.team, NOW, db);

    expect(await enquiryPayment(bookingId, w.team, later(1), db)).toEqual({ payLink: null, proofs: [], withConductor: [] });

    await createPayRequest(bookingId, w.team, later(1), db);
    const linked = await enquiryPayment(bookingId, w.team, later(2), db);
    expect(linked?.payLink).toMatchObject({ status: 'open' });

    await db.transaction((tx) => addProof({ bookingId, path: 'private/proofs/x.png', sha256: 'a'.repeat(64), uploadedBy: w.team.id, messageId: null }, later(3), tx));
    const waiting = await enquiryPayment(bookingId, w.team, later(4), db);
    expect(waiting?.proofs).toHaveLength(1);
    expect(waiting?.proofs[0]).toMatchObject({ bookingId, amountPaise: 50_000 });
  });

  it('only shows this booking’s screenshots', async () => {
    const a = (await holdSeats(hold(w.tripId, [one('S1')]), w.team, NOW, db)).bookingId;
    const b = (await holdSeats(hold(w.tripId, [one('S2')]), w.team, NOW, db)).bookingId;
    await db.transaction((tx) => addProof({ bookingId: b, path: 'private/proofs/y.png', sha256: 'b'.repeat(64), uploadedBy: w.team.id, messageId: null }, later(1), tx));
    expect((await enquiryPayment(a, w.team, later(2), db))?.proofs).toEqual([]);
    expect((await enquiryPayment(b, w.team, later(2), db))?.proofs).toHaveLength(1);
  });

  it('is null for anyone but admin and the team, and for a bad id', async () => {
    const { bookingId } = await holdSeats(hold(w.tripId, [one('S1')]), w.team, NOW, db);
    expect(await enquiryPayment(bookingId, w.ravi, later(1), db)).toBeNull();
    expect(await enquiryPayment(bookingId, arun, later(1), db)).toBeNull();
    expect(await enquiryPayment(bookingId, meena, later(1), db)).toBeNull();
    expect(await enquiryPayment(0, w.team, later(1), db)).toBeNull();
    expect(await enquiryPayment(bookingId, w.admin, later(1), db)).not.toBeNull();
  });
});
