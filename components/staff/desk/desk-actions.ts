'use server';

import { and, desc, eq, isNull } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { bookingEvents, bookings } from '@/lib/db/schema';
import { cleanUtr } from '@/lib/domain/booking';
import { confirmBookingAction, type BookingErrors } from '@/lib/server/booking-actions';
import { requireRole } from '@/lib/server/guard';
import { logError } from '@/lib/server/log';
import { qrSvg } from '@/lib/server/qr';
import { ticketUrl } from '@/lib/server/tickets';

/* The desk's last step, "Confirm booking", once the payment is recorded: a UPI payment by its
   12-digit reference, or (the trip's own conductor, on board) cash in hand. It confirms through the
   same action as everywhere else (so the ticket SMS, the enquiry and the commission all follow),
   notes cash on the booking's timeline, and answers with the ticket's link and its QR code, so the
   desk can show the ticket to the passenger at once. */

export type DeskPayment = { method: 'upi'; utr: string } | { method: 'cash' };
export type DeskConfirmResult =
  | { ok: true; code: string; ticketToken: string; ticketUrl: string; qr: string }
  | { ok: false; errors: BookingErrors };

const CASH_NOTE = 'Cash received on board';

export async function deskConfirmAction(bookingId: unknown, payment: unknown): Promise<DeskConfirmResult> {
  const me = await requireRole('admin', 'team', 'conductor');
  const p = payment !== null && typeof payment === 'object' ? (payment as Record<string, unknown>) : {};
  const cash = p.method === 'cash';
  if (cash && me.role !== 'conductor') return { ok: false, errors: { form: 'Only the trip’s conductor takes cash, on board. Record the UPI reference.' } };
  let utr: string | null = null;
  if (!cash) {
    const u = cleanUtr(typeof p.utr === 'string' ? p.utr : '');
    if (!u.ok) return { ok: false, errors: { utr: u.error } };
    if (!u.utr) return { ok: false, errors: { utr: 'Type the 12-digit UPI reference from the payment screen.' } };
    utr = u.utr;
  }

  // the conductor's trip and every other rule are checked by confirmBooking itself
  const result = await confirmBookingAction(bookingId, { utr });
  if (!result.ok) return result;

  const id = Number(bookingId);
  if (cash && Number.isSafeInteger(id)) {
    try {
      // the confirmation just written has no note: it says the money came as cash
      const [event] = await db
        .select({ id: bookingEvents.id })
        .from(bookingEvents)
        .innerJoin(bookings, eq(bookings.id, bookingEvents.bookingId))
        .where(and(eq(bookingEvents.bookingId, id), eq(bookingEvents.kind, 'confirmed'), isNull(bookingEvents.text), isNull(bookings.utr)))
        .orderBy(desc(bookingEvents.id))
        .limit(1);
      if (event) await db.update(bookingEvents).set({ text: CASH_NOTE }).where(eq(bookingEvents.id, event.id));
    } catch (error) {
      // the ticket is issued either way; only the note is missing
      logError('Noting a cash payment failed', error);
    }
  }

  const url = ticketUrl(result.ticketToken);
  return { ok: true, code: result.code, ticketToken: result.ticketToken, ticketUrl: url, qr: qrSvg(url, { title: `QR code for ticket ${result.code}`, margin: 2 }) };
}
