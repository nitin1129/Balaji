import { and, desc, eq, lte } from 'drizzle-orm';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { bookings, enquiries, payRequests, seatRequests, trips } from '@/lib/db/schema';
import { isPayCode, payCode, upiUri } from '@/lib/domain/upi';
import { env } from '@/lib/env';
import type { SessionUser } from '@/lib/roles';
import { logActivity } from '@/lib/server/activity';
import { qrSvg } from '@/lib/server/qr';
import { nextUpiId } from '@/lib/server/upi';
import { duplicateKey } from '@/lib/server/users';

/* Pay requests (step 7): staff press Pay on a held booking and get the next UPI ID in rotation, a
   UPI QR and a short pay link /p/<code> for the booking's total, with the booking code as the note.
   Amount, ID and note always come from the server's rows. Pressing Pay again makes a new request on
   the next ID and marks the older one `replaced`; a request expires with its hold.

   Lock order: the booking row (FOR UPDATE), then upi_ids (nextUpiId), then pay_requests. The trip is
   only read (no seat legs are touched here), so a confirm that holds the trip and waits for the
   booking never waits on us in turn. This module must not import holds.ts: holds.ts imports it. */

export class PayError extends Error {
  constructor(public fields: Record<string, string>) {
    super(Object.values(fields)[0] ?? 'Not done');
    this.name = 'PayError';
  }
}
const fail = (field: string, message: string): never => {
  throw new PayError({ [field]: message });
};

export const NO_UPI_ID = 'Add a UPI ID first: there is no active UPI ID to take payments.';
const NOT_STAFF = 'Only the admin, the ticket team and the trip’s conductor ask for payment.';
const NOT_YOUR_TRIP = 'You are not the conductor of this trip.';
const NO_BOOKING = 'We could not find that booking.';

/**
 * Runs inside the Pay transaction after a request for a booking of an enquiry is made: the chat
 * posts its pay card here (`postPay`, step 6 chat). Chat rows come after the row they belong to.
 */
export const onPayRequest: ((r: { enquiryId: number; payRequestId: number; by: number }, tx: DbOrTx) => Promise<void>)[] = [];

const appUrl = () => env.APP_URL.replace(/\/+$/, '');
export const payUrl = (code: string) => `${appUrl()}/p/${code}`;

export type PayRequestResult = { id: number; code: string; url: string; uri: string; amountPaise: number; vpa: string; payee: string; expiresAt: Date };

/** Who may press Pay on this trip's bookings: admin, team, or the trip's own conductor. */
function mayAskForPay(actor: SessionUser | null | undefined, conductorId: number | null): void {
  if (actor?.role === 'admin' || actor?.role === 'team') return;
  if (actor?.role === 'conductor') {
    if (conductorId !== actor.id) fail('form', NOT_YOUR_TRIP);
    return;
  }
  fail('form', NOT_STAFF);
}

/** Pay on a held booking: a new request on the next UPI ID, older open ones replaced. */
export async function createPayRequest(bookingId: number, actor: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<PayRequestResult> {
  if (!actor || !['admin', 'team', 'conductor'].includes(actor.role)) fail('form', NOT_STAFF);
  if (!Number.isSafeInteger(bookingId) || bookingId <= 0) fail('form', NO_BOOKING);
  const [peek] = await database.select({ conductorId: trips.conductorId }).from(bookings).innerJoin(trips, eq(trips.id, bookings.tripId)).where(eq(bookings.id, bookingId)).limit(1);
  if (!peek) fail('form', NO_BOOKING);
  // who may act comes first: someone who may not learns nothing about the booking
  mayAskForPay(actor, peek!.conductorId);

  return database.transaction(async (tx) => {
    const [b] = await tx.select().from(bookings).where(eq(bookings.id, bookingId)).for('update');
    if (!b) fail('form', NO_BOOKING);
    if (b!.status === 'confirmed') fail('form', 'This booking is already paid for.');
    if (b!.status !== 'held' || !b!.holdExpiresAt || b!.holdExpiresAt.getTime() <= now.getTime()) {
      fail('form', 'The hold has run out. Hold the seats again, then ask for payment.');
    }
    const [waiting] = await tx
      .select({ id: seatRequests.id })
      .from(seatRequests)
      .where(and(eq(seatRequests.bookingId, b!.id), eq(seatRequests.status, 'pending')))
      .limit(1);
    if (waiting) fail('form', 'A seat is with the conductor. Ask for payment once they decide.');

    const upi = await nextUpiId(tx, now);
    if (!upi) fail('upi', NO_UPI_ID);
    await tx.update(payRequests).set({ status: 'replaced' }).where(and(eq(payRequests.bookingId, b!.id), eq(payRequests.status, 'open')));

    let id = 0;
    let code = '';
    for (let attempt = 0; ; attempt++) {
      code = payCode();
      try {
        const [res] = await tx.insert(payRequests).values({
          bookingId: b!.id,
          upiId: upi!.id,
          vpa: upi!.vpa,
          payee: upi!.payee,
          amountPaise: b!.totalPaise,
          code,
          status: 'open',
          createdBy: actor.id,
          createdAt: now,
          expiresAt: b!.holdExpiresAt!,
        });
        id = Number(res.insertId);
        break;
      } catch (error) {
        const dup = duplicateKey(error);
        if (dup === null || !dup.includes('pay_requests_code_unique') || attempt >= 4) throw error;
      }
    }
    await logActivity(actor.id, 'pay_request', 'booking', b!.id, { code: b!.code, upiId: upi!.id, amountPaise: b!.totalPaise }, tx);
    if (b!.enquiryId) for (const hook of onPayRequest) await hook({ enquiryId: b!.enquiryId, payRequestId: id, by: actor.id }, tx);
    return {
      id,
      code,
      url: payUrl(code),
      uri: upiUri({ vpa: upi!.vpa, payee: upi!.payee, amountPaise: b!.totalPaise, note: b!.code }),
      amountPaise: b!.totalPaise,
      vpa: upi!.vpa,
      payee: upi!.payee,
      expiresAt: b!.holdExpiresAt!,
    };
  });
}

export type PayState = 'open' | 'paid' | 'expired' | 'replaced';
export type PayView = {
  code: string;
  bookingCode: string;
  amountPaise: number;
  vpa: string;
  payee: string;
  uri: string;
  qr: string;
  expiresAt: Date;
  state: PayState;
};

function stateOf(r: { status: PayState; expiresAt: Date }, b: { status: string; holdExpiresAt: Date | null }, now: Date): PayState {
  if (r.status === 'paid' || b.status === 'confirmed') return 'paid';
  if (r.status === 'replaced') return 'replaced';
  if (r.status === 'expired' || b.status !== 'held') return 'expired';
  const end = b.holdExpiresAt ?? r.expiresAt;
  return end.getTime() <= now.getTime() ? 'expired' : 'open';
}

/** The public pay page's view of a code, or null for a code that does not exist. */
export async function getPayRequest(code: string, now: Date = new Date(), database: DbOrTx = appDb): Promise<PayView | null> {
  if (!isPayCode(code)) return null;
  const [row] = await database
    .select({ r: payRequests, b: { code: bookings.code, status: bookings.status, holdExpiresAt: bookings.holdExpiresAt } })
    .from(payRequests)
    .innerJoin(bookings, eq(bookings.id, payRequests.bookingId))
    .where(eq(payRequests.code, code))
    .limit(1);
  if (!row) return null;
  const { r, b } = row;
  const uri = upiUri({ vpa: r.vpa, payee: r.payee, amountPaise: r.amountPaise, note: b.code });
  const state = stateOf(r, b, now);
  // the hold may have been stretched for a screenshot: the page counts down to the booking's own end
  const expiresAt = state === 'open' && b.holdExpiresAt ? b.holdExpiresAt : r.expiresAt;
  return {
    code: r.code,
    bookingCode: b.code,
    amountPaise: r.amountPaise,
    vpa: r.vpa,
    payee: r.payee,
    uri,
    qr: state === 'open' ? qrSvg(uri, { title: `UPI QR code to pay ${b.code}` }) : '',
    expiresAt,
    state,
  };
}

export type CurrentPay = PayRequestResult & { qr: string; state: PayState };

/** The booking's latest pay request while it can still be paid, for the Pay panel. Staff only (the caller checks who). */
export async function currentPayRequest(bookingId: number, now: Date = new Date(), database: DbOrTx = appDb): Promise<CurrentPay | null> {
  const [row] = await database
    .select({ r: payRequests, b: { code: bookings.code, status: bookings.status, holdExpiresAt: bookings.holdExpiresAt } })
    .from(payRequests)
    .innerJoin(bookings, eq(bookings.id, payRequests.bookingId))
    .where(eq(payRequests.bookingId, bookingId))
    .orderBy(desc(payRequests.id))
    .limit(1);
  if (!row) return null;
  const state = stateOf(row.r, row.b, now);
  if (state !== 'open') return null;
  const uri = upiUri({ vpa: row.r.vpa, payee: row.r.payee, amountPaise: row.r.amountPaise, note: row.b.code });
  return {
    id: row.r.id,
    code: row.r.code,
    url: payUrl(row.r.code),
    uri,
    amountPaise: row.r.amountPaise,
    vpa: row.r.vpa,
    payee: row.r.payee,
    expiresAt: row.b.holdExpiresAt ?? row.r.expiresAt,
    qr: qrSvg(uri, { title: `UPI QR code to pay ${row.b.code}` }),
    state,
  };
}

/** Open requests past their time become `expired` (sweepExpired calls this). Returns how many. */
export async function expirePayRequests(now: Date, tx: DbOrTx): Promise<number> {
  const [res] = await tx.update(payRequests).set({ status: 'expired' }).where(and(eq(payRequests.status, 'open'), lte(payRequests.expiresAt, now)));
  return Number((res as { affectedRows?: number }).affectedRows ?? 0);
}

/**
 * Inside confirmBooking, after the booking row: the booking's latest pay request is marked `paid`
 * and its UPI ID returned (the ID the money went to). Null when staff took payment without one.
 */
export async function settlePayRequest(bookingId: number, tx: DbOrTx): Promise<number | null> {
  const [r] = await tx
    .select({ id: payRequests.id, upiId: payRequests.upiId, status: payRequests.status })
    .from(payRequests)
    .where(eq(payRequests.bookingId, bookingId))
    .orderBy(desc(payRequests.id))
    .limit(1)
    .for('update');
  if (!r) return null;
  if (r.status !== 'paid') await tx.update(payRequests).set({ status: 'paid' }).where(eq(payRequests.id, r.id));
  return r.upiId;
}

/** A hold stretched for a screenshot: its open pay requests last as long. */
export async function stretchPayRequests(bookingId: number, until: Date, tx: DbOrTx): Promise<void> {
  await tx.update(payRequests).set({ expiresAt: until }).where(and(eq(payRequests.bookingId, bookingId), eq(payRequests.status, 'open')));
}

/** Who may see and use a booking's Pay panel (for the actions). */
export async function checkPayViewer(bookingId: number, actor: SessionUser, database: DbOrTx = appDb): Promise<void> {
  const [peek] = await database.select({ conductorId: trips.conductorId }).from(bookings).innerJoin(trips, eq(trips.id, bookings.tripId)).where(eq(bookings.id, bookingId)).limit(1);
  if (!peek) fail('form', NO_BOOKING);
  mayAskForPay(actor, peek!.conductorId);
}

/**
 * A pay card in the chat, by its request id, for those who may see it: admin, the team, the trip's
 * conductor, the booking's customer and the agent who has the enquiry. Anyone else: null.
 */
export async function payViewForChat(payRequestId: number, viewer: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<(PayView & { url: string }) | null> {
  if (!viewer || !Number.isSafeInteger(payRequestId) || payRequestId <= 0) return null;
  const [row] = await database
    .select({ code: payRequests.code, customerId: bookings.customerId, conductorId: trips.conductorId, claimedBy: enquiries.claimedBy })
    .from(payRequests)
    .innerJoin(bookings, eq(bookings.id, payRequests.bookingId))
    .innerJoin(trips, eq(trips.id, bookings.tripId))
    .leftJoin(enquiries, eq(enquiries.id, bookings.enquiryId))
    .where(eq(payRequests.id, payRequestId))
    .limit(1);
  if (!row) return null;
  const allowed =
    viewer.role === 'admin' ||
    viewer.role === 'team' ||
    (viewer.role === 'conductor' && row.conductorId === viewer.id) ||
    (viewer.role === 'customer' && row.customerId === viewer.id) ||
    (viewer.role === 'agent' && row.claimedBy === viewer.id);
  if (!allowed) return null;
  const view = await getPayRequest(row.code, now, database);
  return view ? { ...view, url: payUrl(view.code) } : null;
}
