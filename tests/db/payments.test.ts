import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { bookings, chatMessages, chatThreads, commissionEntries, enquiries, payRequests, paymentProofs, users } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { BookingError, holdSeats, sweepExpired } from '@/lib/server/holds';
import { PayError, createPayRequest, getPayRequest } from '@/lib/server/pay';
import { PaymentError, addProof, confirmPayment, paymentsToCheck, proofFromScreenshot, rejectPayment } from '@/lib/server/payments';
import { agentLedgers, commissionSummary, payOut, reverseCommission, unpaidEntries } from '@/lib/server/commission';
import { saveSettings } from '@/lib/server/settings';
import { saveUpiId } from '@/lib/server/upi';
import { NOW, addUser, hold, later, one, world, type World } from './booking-world';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

/* Step 7 end to end on the test database: Pay, screenshots, confirming, commission. Written to run
   alone: npx vitest run tests/db/payments.test.ts */

let db: Db;
let w: World;
let upiA: number;
let upiB: number;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
  w = await world(db);
  upiA = await saveUpiId({ vpa: 'busradio.a@ybl', payee: 'Bus Radio' }, w.admin, db);
  upiB = await saveUpiId({ vpa: 'busradio.b@ybl', payee: 'Bus Radio' }, w.admin, db);
});

afterAll(async () => {
  await closeTestDb();
});

const held = async (label = 'S1', over = {}) => (await holdSeats(hold(w.tripId, [one(label)], over), w.team, NOW, db)).bookingId;
const proof = (bookingId: number, sha = 'a'.repeat(64), at = later(2)) =>
  db.transaction((tx) => addProof({ bookingId, path: 'private/proofs/x.png', sha256: sha, uploadedBy: w.team.id, messageId: null }, at, tx));

describe('Pay', () => {
  it('makes a request for the booking total on the next ID; Pay again replaces it on the other', async () => {
    const id = await held();
    const first = await createPayRequest(id, w.team, later(1), db);
    expect(first.amountPaise).toBe(50_000);
    expect(first.uri).toContain('am=500.00');
    expect(first.url).toMatch(new RegExp(`/p/${first.code}$`));
    const second = await createPayRequest(id, w.team, later(2), db);
    expect(second.vpa).not.toBe(first.vpa);
    const [old] = await db.select().from(payRequests).where(eq(payRequests.id, first.id));
    expect(old.status).toBe('replaced');
    expect((await getPayRequest(first.code, later(3), db))!.state).toBe('replaced');
    expect((await getPayRequest(second.code, later(3), db))!.state).toBe('open');
    expect(await getPayRequest('ZZZZZZZZ', later(3), db)).toBeNull();
  });

  it('refuses an agent, another trip’s conductor, and a hold that ran out', async () => {
    const id = await held();
    const agent = await addUser(db, 'Agent', 'agent');
    await expect(createPayRequest(id, agent, later(1), db)).rejects.toBeInstanceOf(PayError);
    await expect(createPayRequest(id, w.kumar, later(1), db)).rejects.toThrow('not the conductor');
    await expect(createPayRequest(id, w.team, later(60 * 5), db)).rejects.toThrow('run out');
  });

  it('two presses on two bookings at once get different IDs', async () => {
    const a = await held('S1');
    const b = await held('S2');
    const [x, y] = await Promise.all([createPayRequest(a, w.team, later(1), db), createPayRequest(b, w.team, later(1), db)]);
    expect(new Set([x.vpa, y.vpa]).size).toBe(2);
    expect([upiA, upiB]).toBeTruthy();
  });

  it('an expired hold shows no link', async () => {
    const id = await held();
    const r = await createPayRequest(id, w.team, later(1), db);
    await sweepExpired(later(60 * 5), db);
    const v = await getPayRequest(r.code, later(60 * 5), db);
    expect(v!.state).toBe('expired');
    expect(v!.qr).toBe('');
  });
});

describe('payments to check', () => {
  it('a screenshot stretches the hold once and waits; confirm with a UTR issues the ticket', async () => {
    await saveSettings({ proofHoldMinutes: 30 }, w.admin.id, db);
    const id = await held();
    await createPayRequest(id, w.team, later(1), db);
    const p = await proof(id);
    const [b] = await db.select().from(bookings).where(eq(bookings.id, id));
    expect(b.holdExpiresAt!.getTime()).toBe(later(32).getTime());
    const queue = await paymentsToCheck(w.team, later(3), db);
    expect(queue.map((q) => q.id)).toEqual([p]);
    expect(queue[0].upi?.vpa).toBe('busradio.a@ybl');
    // a conductor sees only his trips' proofs
    expect(await paymentsToCheck(w.kumar, later(3), db)).toEqual([]);
    expect((await paymentsToCheck(w.ravi, later(3), db)).length).toBe(1);

    const done = await confirmPayment(p!, { utr: '4123-4567-8901' }, w.team, later(4), db);
    expect(done.code).toBe(b.code);
    const [after] = await db.select().from(bookings).where(eq(bookings.id, id));
    expect(after.status).toBe('confirmed');
    expect(after.utr).toBe('412345678901');
    expect(after.paidUpiId).toBe(upiA);
    const [pr] = await db.select().from(paymentProofs).where(eq(paymentProofs.id, p!));
    expect(pr.status).toBe('confirmed');
    expect(pr.utr).toBe('412345678901');
  });

  it('a reused UTR is refused naming the booking', async () => {
    const a = await held('S1');
    const b = await held('S2');
    const pa = await proof(a, '1'.repeat(64));
    const pb = await proof(b, '2'.repeat(64));
    const first = await confirmPayment(pa!, { utr: '412345678901' }, w.team, later(4), db);
    await expect(confirmPayment(pb!, { utr: '4123 4567 8901' }, w.team, later(5), db)).rejects.toThrow(first.code);
  });

  it('the same screenshot twice needs the tick', async () => {
    const a = await held('S1');
    const b = await held('S2');
    await proof(a);
    const twin = await proof(b);
    await expect(confirmPayment(twin!, { utr: '412345678901' }, w.team, later(4), db)).rejects.toBeInstanceOf(PaymentError);
    await confirmPayment(twin!, { utr: '412345678901', duplicateChecked: true }, w.team, later(4), db);
  });

  it('seats taken after the hold ran out: refused, the proof stays waiting with seats lost', async () => {
    await saveSettings({ proofHoldMinutes: 0 }, w.admin.id, db);
    const id = await held('S1');
    const p = await proof(id);
    await sweepExpired(later(60 * 5), db);
    await holdSeats(hold(w.tripId, [one('S1')]), w.team, later(60 * 5), db);
    const q = await paymentsToCheck(w.team, later(60 * 5 + 1), db);
    expect(q[0].seatsLost).toEqual(['S1']);
    await expect(confirmPayment(p!, { utr: '412345678901' }, w.team, later(60 * 5 + 1), db)).rejects.toBeInstanceOf(BookingError);
    const [pr] = await db.select().from(paymentProofs).where(eq(paymentProofs.id, p!));
    expect(pr.status).toBe('waiting');
  });

  it('a chat screenshot stretches the hold from the message time, not the clock', async () => {
    const [c] = await db.insert(users).values({ role: 'customer', name: 'Meena R', phone: '9840012345', status: 'active' });
    const [e] = await db.insert(enquiries).values({
      customerId: Number(c.insertId),
      tripId: w.tripId,
      fromSeq: 0,
      toSeq: 3,
      seats: [{ label: 'S1', seatClass: 'seater' as const, farePaise: 50_000, partly: false, fareProvisional: false }],
      seaterCount: 1,
      passengers: [{ name: 'Meena R', age: 30, gender: 'female' as const }],
      contactPhone: '9840012345',
      totalPaise: 50_000,
      status: 'seats_held',
      createdAt: NOW,
    });
    const enquiryId = Number(e.insertId);
    const id = await held();
    await db.update(bookings).set({ enquiryId }).where(eq(bookings.id, id));
    const [t] = await db.insert(chatThreads).values({ enquiryId, kind: 'customer' });
    const threadId = Number(t.insertId);
    const [m] = await db.insert(chatMessages).values({ threadId, authorId: Number(c.insertId), kind: 'image', createdAt: later(2) });
    await db.transaction((tx) => proofFromScreenshot({ id: Number(m.insertId), threadId, enquiryId, path: 'private/payments/x.png', sha256: 'c'.repeat(64), by: Number(c.insertId), at: later(2) }, tx));
    const [b] = await db.select({ until: bookings.holdExpiresAt, at: bookings.holdExtendedAt }).from(bookings).where(eq(bookings.id, id));
    expect(b.until!.getTime()).toBe(later(32).getTime());
    expect(b.at!.getTime()).toBe(later(2).getTime());
  });

  it('sending back needs a reason', async () => {
    const id = await held();
    const p = await proof(id);
    await expect(rejectPayment(p!, '', w.team, later(3), db)).rejects.toThrow('Say why');
    await rejectPayment(p!, 'Amount does not match', w.team, later(3), db);
    const [pr] = await db.select().from(paymentProofs).where(eq(paymentProofs.id, p!));
    expect(pr.status).toBe('rejected');
    expect(pr.reason).toBe('Amount does not match');
  });
});

describe('commission', () => {
  it('earned on confirm at the agent rate, reversed once, netted on the next payout', async () => {
    const agent = await addUser(db, 'Agent', 'agent');
    await saveSettings({ agentCommissionBps: 500 }, w.admin.id, db);
    const id = await held('S1', { agentId: agent.id, paid: { utr: '412345678901' } });
    const [earned] = await db.select().from(commissionEntries).where(eq(commissionEntries.bookingId, id));
    expect(earned.amountPaise).toBe(2500);
    const paid = await payOut(agent.id, {}, w.admin.id, later(10), db);
    expect(paid.amountPaise).toBe(2500);
    await db.transaction(async (tx) => {
      expect(await reverseCommission(id, w.admin.id, later(20), tx)).toBe(-2500);
      expect(await reverseCommission(id, w.admin.id, later(21), tx)).toBe(0);
    });
    const s = await commissionSummary(agent.id, db);
    expect(s.pendingPaise).toBe(-2500);
    await expect(payOut(agent.id, {}, w.admin.id, later(30), db)).rejects.toThrow('Nothing to pay');
  });

  it('what is waiting is the same everywhere and is what Pay out pays: earned less reversed less paid', async () => {
    const agent = await addUser(db, 'Kavitha', 'agent');
    await saveSettings({ agentCommissionBps: 500 }, w.admin.id, db);
    const a = await held('S1', { agentId: agent.id, paid: { utr: '412345678901' } });
    await payOut(agent.id, {}, w.admin.id, later(5), db); // 2500 paid
    await held('S2', { agentId: agent.id, paid: { utr: '412345678902' } });
    await held('S3', { agentId: agent.id, paid: { utr: '412345678903' } });
    await db.transaction((tx) => reverseCommission(a, w.admin.id, later(6), tx)); // -2500, after it was paid
    const waiting = async () => {
      const ledger = (await agentLedgers(db)).find((l) => l.agentId === agent.id)!;
      const entries = (await unpaidEntries(agent.id, db)).reduce((s, x) => s + x.amountPaise, 0);
      const summary = (await commissionSummary(agent.id, db)).pendingPaise;
      return { ledger: ledger.pendingPaise, entries, summary };
    };
    expect(await waiting()).toEqual({ ledger: 2500, entries: 2500, summary: 2500 });
    // a stale figure is refused, the shown one is paid
    await expect(payOut(agent.id, { expectPaise: 5000 }, w.admin.id, later(7), db)).rejects.toThrow('changed to ₹25');
    expect((await payOut(agent.id, { expectPaise: 2500 }, w.admin.id, later(7), db)).amountPaise).toBe(2500);
    expect(await waiting()).toEqual({ ledger: 0, entries: 0, summary: 0 });
  });

  it('no agent, no commission', async () => {
    await saveSettings({ agentCommissionBps: 500 }, w.admin.id, db);
    const id = await held('S1', { paid: { utr: '412345678901' } });
    expect(await db.select().from(commissionEntries).where(eq(commissionEntries.bookingId, id))).toEqual([]);
  });
});
