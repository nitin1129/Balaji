import { and, asc, eq, inArray } from 'drizzle-orm';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { bookingItems, bookingPassengers, bookings, outbox, routes, stops, trips } from '@/lib/db/schema';
import { formatIstDate, formatIstTime } from '@/lib/format';
import { onConfirmed } from '@/lib/server/holds';
import { logError } from '@/lib/server/log';
import { getSettings } from '@/lib/server/settings';
import { ticketUrl } from '@/lib/server/tickets';

/* Tickets and notices go out through the outbox: a row per message, written in the same transaction
   as the change that causes it, so nothing is lost when a sender is down or switched off. Confirming
   a booking queues an SMS to the contact phone and, when one was given, an email. The senders come in
   step 8; until then every row stays `queued`.

   What a message says: the business name, the booking code, the route, when and where to board, the
   seats, the passengers' first names and the ticket link. Never a surname, an age, a phone number or
   an email address: messages pass through other companies' systems. */

const MIN = 60_000;

export type OutboxChannel = 'email' | 'sms';
/** A sender for one channel: resolves when the message is accepted, throws with a reason when not. */
export type Sender = (message: { toAddress: string; subject: string | null; body: string }) => Promise<void>;

/** The switched-on senders (step 8 fills these in). A channel without one keeps its rows queued. */
export const SENDERS: Partial<Record<OutboxChannel, Sender>> = {};

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? '';

/** "Priya", "Priya and Ravi", "Priya, Ravi and Anu"; past three, "Priya, Ravi and 4 more". */
function names(list: string[]): string {
  if (list.length <= 1) return list[0] ?? '';
  if (list.length > 3) return `${list.slice(0, 2).join(', ')} and ${list.length - 2} more`;
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

/**
 * Queue the ticket messages for a booking that has just been confirmed, inside the confirming
 * transaction (registered on onConfirmed). One SMS to the contact phone, one email when an email was
 * given.
 */
export async function queueTicketMessages(bookingId: number, tx: DbOrTx): Promise<void> {
  const [b] = await tx
    .select({
      code: bookings.code,
      token: bookings.ticketToken,
      phone: bookings.contactPhone,
      email: bookings.email,
      fromSeq: bookings.fromSeq,
      toSeq: bookings.toSeq,
      routeId: trips.routeId,
      departAt: trips.departAt,
      routeName: routes.name,
    })
    .from(bookings)
    .innerJoin(trips, eq(trips.id, bookings.tripId))
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .where(eq(bookings.id, bookingId))
    .limit(1);
  if (!b) return;
  const [stopRows, people, items, settings] = await Promise.all([
    tx
      .select({ seq: stops.seq, city: stops.city, point: stops.point, minutes: stops.minutesFromStart })
      .from(stops)
      .where(and(eq(stops.routeId, b.routeId), inArray(stops.seq, [b.fromSeq, b.toSeq]))),
    tx.select({ name: bookingPassengers.name }).from(bookingPassengers).where(eq(bookingPassengers.bookingId, bookingId)).orderBy(asc(bookingPassengers.sort), asc(bookingPassengers.id)),
    tx.select({ label: bookingItems.seatLabel }).from(bookingItems).where(eq(bookingItems.bookingId, bookingId)).orderBy(asc(bookingItems.fromSeq), asc(bookingItems.id)),
    getSettings(tx),
  ]);
  const board = stopRows.find((s) => s.seq === b.fromSeq);
  const drop = stopRows.find((s) => s.seq === b.toSeq);
  const boardAt = new Date(b.departAt.getTime() + (board?.minutes ?? 0) * MIN);
  const when = `${formatIstDate(boardAt)}, ${formatIstTime(boardAt)}`;
  const part = `${board?.city ?? b.routeName} to ${drop?.city ?? ''}`.trim();
  const seats = [...new Set(items.map((i) => i.label))].join(', ');
  const who = names(people.map((p) => firstName(p.name)).filter(Boolean));
  const link = ticketUrl(b.token);
  const brand = settings.businessName;

  const rows: (typeof outbox.$inferInsert)[] = [
    {
      channel: 'sms',
      toAddress: b.phone,
      subject: null,
      body: `${brand}: ${who ? `${who}, your` : 'Your'} ticket ${b.code}, ${part}, ${when}, seats ${seats}. Show it at boarding: ${link}`,
      bookingId,
    },
  ];
  if (b.email) {
    rows.push({
      channel: 'email',
      toAddress: b.email,
      subject: `Your ${brand} ticket ${b.code}`,
      body: [
        `Hello ${who},`,
        '',
        `Your seats are booked. Here is your ticket:`,
        link,
        '',
        `Booking ${b.code}`,
        `${part}`,
        `Board at ${board?.point ? `${board.point}, ` : ''}${board?.city ?? ''} on ${when}`,
        `Seats ${seats}`,
        '',
        'Show the ticket to the conductor when you board. It opens on your phone, or print it.',
        '',
        brand,
      ].join('\n'),
      bookingId,
    });
  }
  await tx.insert(outbox).values(rows);
}

if (!onConfirmed.includes(queueTicketMessages)) onConfirmed.push(queueTicketMessages);

/**
 * Send what is queued, oldest first, up to `limit` rows, through the switched-on senders. A channel
 * with no sender (all of them, until step 8) leaves its rows queued and untouched.
 */
export async function drainOutbox(limit = 50, database: DbOrTx = appDb): Promise<{ sent: number; off: number; failed: number }> {
  const out = { sent: 0, off: 0, failed: 0 };
  const channels = (Object.keys(SENDERS) as OutboxChannel[]).filter((c) => SENDERS[c]);
  if (channels.length === 0) return out;
  const due = await database
    .select()
    .from(outbox)
    .where(and(eq(outbox.status, 'queued'), inArray(outbox.channel, channels)))
    .orderBy(asc(outbox.createdAt), asc(outbox.id))
    .limit(Math.max(1, Math.min(500, Math.floor(limit) || 50)));
  for (const row of due) {
    const send = SENDERS[row.channel];
    if (!send) continue;
    try {
      await send({ toAddress: row.toAddress, subject: row.subject, body: row.body });
      await database.update(outbox).set({ status: 'sent', tries: row.tries + 1, sentAt: new Date(), lastError: null }).where(eq(outbox.id, row.id));
      out.sent++;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      await database
        .update(outbox)
        .set({ status: 'failed', tries: row.tries + 1, lastError: reason.slice(0, 500) })
        .where(eq(outbox.id, row.id));
      logError('outbox send', error);
      out.failed++;
    }
  }
  return out;
}
