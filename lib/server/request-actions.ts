'use server';

import { asc, eq } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { db } from '@/lib/db/client';
import { bookings, seatRequests, seats, trips } from '@/lib/db/schema';
import { requireRole } from '@/lib/server/guard';
import { BookingError } from '@/lib/server/holds';
import { logError } from '@/lib/server/log';
import { approveChoices, decideRequest, type ApproveChoices } from '@/lib/server/requests';

/* The Seat requests board, the desk and the booking panel call these. Each checks the person is the
   admin, the ticket team or a conductor first (requests.ts then checks he conducts that trip, or that
   the request has gone to the team), rebuilds the input field by field, and answers with readable
   errors instead of throwing. */

export type RequestErrors = Record<string, string>;
/** `holdExpiresAt`: when the booking's hold now runs out (ISO), moved on by an approval. */
export type DecideResult = { ok: true; holdExpiresAt: string | null } | { ok: false; errors: RequestErrors };
export type ChoicesResult = { ok: true; choices: ApproveChoices } | { ok: false; errors: RequestErrors };
export type HeldRequests =
  | { ok: true; requests: { label: string; status: 'pending' | 'approved' | 'declined' | 'lapsed' }[]; totalPaise: number; holdExpiresAt: string | null }
  | { ok: false; errors: RequestErrors };

const SERVER_TROUBLE = 'Not saved. Something went wrong on our side. Try again in a minute.';
const GONE = 'This request is no longer waiting for you. It may have been decided, or its hold ran out.';

const fields = (input: unknown): Record<string, unknown> => (input !== null && typeof input === 'object' ? (input as Record<string, unknown>) : {});
const id = (value: unknown) => (typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0);
const whole = (value: unknown) => (typeof value === 'number' && Number.isSafeInteger(value) ? value : -1);

function refreshStaff() {
  revalidatePath('/admin', 'layout');
  revalidatePath('/team', 'layout');
  revalidatePath('/conductor', 'layout');
}

/** "Approve" (with the seats for the rest of the way) or "Decline" (with an optional reason). */
export async function decideRequestAction(requestId: unknown, input: unknown): Promise<DecideResult> {
  const me = await requireRole('admin', 'team', 'conductor');
  const rid = id(requestId);
  if (!rid) return { ok: false, errors: { form: 'We could not find that request.' } };
  const f = fields(input);
  const decision =
    f.approve === true
      ? {
          approve: true as const,
          extra: (Array.isArray(f.extra) ? f.extra.slice(0, 6) : []).map((x) => {
            const o = fields(x);
            return { label: typeof o.label === 'string' ? o.label.slice(0, 16) : '', fromSeq: whole(o.fromSeq), toSeq: whole(o.toSeq) };
          }),
        }
      : { approve: false as const, reason: typeof f.reason === 'string' ? f.reason.slice(0, 600) : undefined };
  try {
    const out = await decideRequest(rid, decision, me);
    refreshStaff();
    return { ok: true, holdExpiresAt: out.holdExpiresAt ? out.holdExpiresAt.toISOString() : null };
  } catch (error) {
    if (error instanceof BookingError) return { ok: false, errors: error.fields };
    logError('Deciding a seat request failed', error);
    return { ok: false, errors: { form: SERVER_TROUBLE } };
  }
}

/** The approve sheet's seats for the rest of the way, read when it opens. */
export async function approveChoicesAction(requestId: unknown): Promise<ChoicesResult> {
  const me = await requireRole('admin', 'team', 'conductor');
  try {
    const choices = await approveChoices(id(requestId), me);
    return choices ? { ok: true, choices } : { ok: false, errors: { form: GONE } };
  } catch (error) {
    logError('Reading the seats for a request failed', error);
    return { ok: false, errors: { form: 'Could not load the seats. Try again in a minute.' } };
  }
}

/**
 * Where a held booking's seat requests stand, for the desk's panel while it waits on the conductor.
 * Admin and team see any booking; a conductor only one on a trip he conducts.
 */
export async function heldRequestsAction(bookingId: unknown): Promise<HeldRequests> {
  const me = await requireRole('admin', 'team', 'conductor');
  const bid = id(bookingId);
  if (!bid) return { ok: false, errors: { form: 'We could not find that booking.' } };
  try {
    const [b] = await db.select({ tripId: bookings.tripId, totalPaise: bookings.totalPaise, holdExpiresAt: bookings.holdExpiresAt }).from(bookings).where(eq(bookings.id, bid)).limit(1);
    if (!b) return { ok: false, errors: { form: 'We could not find that booking.' } };
    if (me.role === 'conductor') {
      const [t] = await db.select({ conductorId: trips.conductorId }).from(trips).where(eq(trips.id, b.tripId)).limit(1);
      if (t?.conductorId !== me.id) return { ok: false, errors: { form: 'We could not find that booking.' } };
    }
    const rows = await db
      .select({ label: seats.label, status: seatRequests.status })
      .from(seatRequests)
      .innerJoin(seats, eq(seats.id, seatRequests.seatId))
      .where(eq(seatRequests.bookingId, bid))
      .orderBy(asc(seatRequests.id));
    return { ok: true, requests: rows, totalPaise: b.totalPaise, holdExpiresAt: b.holdExpiresAt ? b.holdExpiresAt.toISOString() : null };
  } catch (error) {
    logError('Reading a booking’s seat requests failed', error);
    return { ok: false, errors: { form: 'Could not check the conductor’s answer.' } };
  }
}
