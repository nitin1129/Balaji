'use server';

import { eq } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { db } from '@/lib/db/client';
import { bookings } from '@/lib/db/schema';
import { requireRole } from '@/lib/server/guard';
import { BookingError, addSeatToHold, confirmBooking, holdSeats, releaseHold, type HoldInput } from '@/lib/server/holds';
import { logError } from '@/lib/server/log';
// registers the ticket messages on onConfirmed: every confirm from here queues the SMS and email
import '@/lib/server/outbox';
// and the enquiry's side: a booking made from an enquiry tickets it
import '@/lib/server/enquiry-desk';
// and step 7: proofs close, commission is earned, the referring agent is told
import '@/lib/server/payment-hooks';

/* The trip desk and a booking's page call these straight from the client. Each checks the person is
   admin, ticket team or a conductor before anything else (holds.ts then checks the conductor works
   this trip, and the quota and time rules), and answers with readable errors per field instead of
   throwing, so the desk keeps everything typed. Anything unexpected is logged and answered with a
   plain sentence. */

export type BookingErrors = Record<string, string>;
export type HoldActionResult =
  | {
      ok: true;
      bookingId: number;
      code: string;
      status: 'held' | 'confirmed';
      /** ISO time the hold runs out, or null once confirmed. */
      holdExpiresAt: string | null;
      ticketToken: string;
      /** The booking's total as the server worked it out. */
      totalPaise: number;
      requests: { label: string; freeFromCity: string; freeToCity: string }[];
    }
  | { ok: false; errors: BookingErrors };
export type ConfirmActionResult = { ok: true; code: string; ticketToken: string } | { ok: false; errors: BookingErrors };
export type PlainActionResult = { ok: true } | { ok: false; errors: BookingErrors };

const SERVER_TROUBLE = 'Not saved. Something went wrong on our side. Try again in a minute.';

type Fields = Record<string, unknown>;
const fields = (input: unknown): Fields => (input !== null && typeof input === 'object' ? (input as Fields) : {});
const text = (value: unknown, max = 200) => (typeof value === 'string' ? value.slice(0, max) : '');
const whole = (value: unknown): number | undefined => {
  const n = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof n === 'number' && Number.isSafeInteger(n) ? n : undefined;
};
const id = (value: unknown) => {
  const n = whole(value);
  return n !== undefined && n > 0 ? n : 0;
};
const list = (value: unknown, max = 20) => (Array.isArray(value) ? value.slice(0, max) : []);

function failed(label: string, error: unknown): { ok: false; errors: BookingErrors } {
  if (error instanceof BookingError) return { ok: false, errors: error.fields };
  logError(label, error);
  return { ok: false, errors: { form: SERVER_TROUBLE } };
}

/** The desks, the lists and every home page show seats and bookings. */
function refreshStaff() {
  revalidatePath('/admin', 'layout');
  revalidatePath('/team', 'layout');
  revalidatePath('/conductor', 'layout');
}

/** What the desk sent, as a HoldInput: only the fields it may send, each of the right kind. */
function readHoldInput(input: unknown): HoldInput {
  const f = fields(input);
  const paid = f.paid !== null && typeof f.paid === 'object' ? { utr: text(fields(f.paid).utr, 40) || null } : null;
  return {
    tripId: id(f.tripId),
    fromSeq: whole(f.fromSeq) ?? -1,
    toSeq: whole(f.toSeq) ?? -1,
    passengers: list(f.passengers).map((p) => {
      const o = fields(p);
      return { name: text(o.name, 120), age: typeof o.age === 'number' ? o.age : text(o.age, 6), gender: text(o.gender, 10) };
    }),
    seats: list(f.seats).map((s) => {
      const o = fields(s);
      const run = o.fromSeq !== undefined || o.toSeq !== undefined ? { fromSeq: whole(o.fromSeq) ?? -1, toSeq: whole(o.toSeq) ?? -1 } : {};
      const partly = o.partly !== null && typeof o.partly === 'object' ? { fromSeq: whole(fields(o.partly).fromSeq) ?? -1, toSeq: whole(fields(o.partly).toSeq) ?? -1 } : undefined;
      return { label: text(o.label, 16), passenger: whole(o.passenger) ?? -1, ...run, ...(partly ? { partly } : {}) };
    }),
    phone: text(f.phone, 40),
    email: text(f.email, 191) || null,
    agentId: f.agentId === null || f.agentId === undefined || f.agentId === '' ? null : (whole(f.agentId) ?? -1),
    enquiryId: f.enquiryId === null || f.enquiryId === undefined || f.enquiryId === '' ? null : (whole(f.enquiryId) ?? -1),
    paid,
  };
}

/** "Hold seats", or with `paid` "Book and issue ticket". */
export async function holdSeatsAction(input: unknown): Promise<HoldActionResult> {
  const me = await requireRole('admin', 'team', 'conductor');
  try {
    const result = await holdSeats(readHoldInput(input), me);
    const [row] = await db.select({ ticketToken: bookings.ticketToken, totalPaise: bookings.totalPaise }).from(bookings).where(eq(bookings.id, result.bookingId)).limit(1);
    refreshStaff();
    return {
      ok: true,
      bookingId: result.bookingId,
      code: result.code,
      status: result.status,
      holdExpiresAt: result.holdExpiresAt ? result.holdExpiresAt.toISOString() : null,
      ticketToken: row?.ticketToken ?? '',
      totalPaise: row?.totalPaise ?? 0,
      requests: result.requests,
    };
  } catch (error) {
    return failed('Holding seats failed', error);
  }
}

/** "Payment received" on a held booking, with the UPI reference when there is one. */
export async function confirmBookingAction(bookingId: unknown, input: unknown): Promise<ConfirmActionResult> {
  const me = await requireRole('admin', 'team', 'conductor');
  const bid = id(bookingId);
  if (!bid) return { ok: false, errors: { form: 'We could not find that booking.' } };
  try {
    const result = await confirmBooking(bid, { utr: text(fields(input).utr, 40) || null }, me);
    refreshStaff();
    return { ok: true, code: result.code, ticketToken: result.ticketToken };
  } catch (error) {
    return failed('Confirming a booking failed', error);
  }
}

/** "Let the hold go". */
export async function releaseHoldAction(bookingId: unknown): Promise<PlainActionResult> {
  const me = await requireRole('admin', 'team', 'conductor');
  const bid = id(bookingId);
  if (!bid) return { ok: false, errors: { form: 'We could not find that booking.' } };
  try {
    await releaseHold(bid, me);
    refreshStaff();
    return { ok: true };
  } catch (error) {
    return failed('Letting a hold go failed', error);
  }
}

/** "Add a seat" to a live hold, for one passenger and a run of stops. */
export async function addSeatAction(bookingId: unknown, passengerId: unknown, seat: unknown): Promise<PlainActionResult> {
  const me = await requireRole('admin', 'team', 'conductor');
  const bid = id(bookingId);
  const pid = id(passengerId);
  if (!bid) return { ok: false, errors: { form: 'We could not find that booking.' } };
  if (!pid) return { ok: false, errors: { passenger: 'Choose who the seat is for.' } };
  const s = fields(seat);
  try {
    await addSeatToHold(bid, pid, { label: text(s.label, 16), fromSeq: whole(s.fromSeq) ?? -1, toSeq: whole(s.toSeq) ?? -1 }, me);
    refreshStaff();
    return { ok: true };
  } catch (error) {
    return failed('Adding a seat failed', error);
  }
}
