// Server only: never import this module from a client component.
import { and, asc, desc, eq, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { chatMessages, chatThreads, enquiries, payRequests, seatRequests, seats, stops, trips, users, type EnquiryStatus } from '@/lib/db/schema';
import type { SessionUser } from '@/lib/roles';
import { unreadByThread } from '@/lib/server/chat';
import { OPEN_ENQUIRY } from '@/lib/server/enquiry-close';
import { paymentsToCheck, type ProofRow } from '@/lib/server/payments';

/* The ticket team's workspace reads: the Chats list (/team/chats) and, on one enquiry, where its
   payment stands (the pay link, screenshots waiting to be checked, seats still with the conductor).
   Writes stay where they are: claiming, holding and confirming go through the existing actions. */

const MIN = 60_000;
const isId = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
const isDesk = (viewer: SessionUser | null | undefined) => viewer?.role === 'team' || viewer?.role === 'admin';

const customer = alias(users, 'tw_customer');
const author = alias(users, 'tw_author');
const fromStop = alias(stops, 'tw_from_stop');
const toStop = alias(stops, 'tw_to_stop');

const previewOf = (body: string) => {
  const one = body.replace(/\s+/g, ' ').trim();
  return one.length > 80 ? `${one.slice(0, 79)}…` : one;
};

export type TeamThread = {
  threadId: number;
  enquiryId: number;
  status: EnquiryStatus;
  customer: string;
  fromCity: string;
  toCity: string;
  /** When the bus is at the customer's boarding stop. */
  boardAt: Date;
  lastAt: Date;
  /** The latest message from a person, shortened ("Sent a payment screenshot" for a picture). */
  preview: string;
  /** The customer wrote last: they are waiting for an answer. */
  waiting: boolean;
  unread: number;
  /** This person picked the enquiry up (the rest are not picked up yet). */
  mine: boolean;
};

/**
 * The customer chats this person answers, for /team/chats: open enquiries they picked up, and the
 * ones on the team's side nobody has picked up yet (the same threads as the unread count). Only
 * threads with a message in them. Unread first, then the customer waiting longest, then the latest.
 */
export async function teamThreads(viewer: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<TeamThread[]> {
  if (!isDesk(viewer) || !isId(viewer.id)) return [];
  const rows = await database
    .select({
      threadId: chatThreads.id,
      enquiryId: enquiries.id,
      status: enquiries.status,
      claimedBy: enquiries.claimedBy,
      lastAt: chatThreads.lastMessageAt,
      customer: customer.name,
      fromCity: fromStop.city,
      fromMinutes: fromStop.minutesFromStart,
      toCity: toStop.city,
      departAt: trips.departAt,
    })
    .from(chatThreads)
    .innerJoin(enquiries, eq(enquiries.id, chatThreads.enquiryId))
    .innerJoin(trips, eq(trips.id, enquiries.tripId))
    .innerJoin(fromStop, and(eq(fromStop.routeId, trips.routeId), eq(fromStop.seq, enquiries.fromSeq)))
    .innerJoin(toStop, and(eq(toStop.routeId, trips.routeId), eq(toStop.seq, enquiries.toSeq)))
    .innerJoin(customer, eq(customer.id, enquiries.customerId))
    .where(
      and(
        eq(chatThreads.kind, 'customer'),
        isNotNull(chatThreads.lastMessageAt),
        inArray(enquiries.status, [...OPEN_ENQUIRY]),
        or(eq(enquiries.claimedBy, viewer.id), and(isNull(enquiries.claimedBy), or(eq(enquiries.route, 'team'), lte(enquiries.teamAt, now)))),
      ),
    )
    .orderBy(desc(chatThreads.lastMessageAt), desc(chatThreads.id))
    .limit(200);
  if (rows.length === 0) return [];

  const ids = rows.map((r) => r.threadId);
  const lastIds = await database
    .select({ threadId: chatMessages.threadId, last: sql<number>`max(${chatMessages.id})` })
    .from(chatMessages)
    .where(and(inArray(chatMessages.threadId, ids), isNotNull(chatMessages.authorId)))
    .groupBy(chatMessages.threadId);
  const [lasts, unread] = await Promise.all([
    lastIds.length
      ? database
          .select({ threadId: chatMessages.threadId, kind: chatMessages.kind, body: chatMessages.body, role: author.role })
          .from(chatMessages)
          .innerJoin(author, eq(author.id, chatMessages.authorId))
          .where(
            inArray(
              chatMessages.id,
              lastIds.map((l) => Number(l.last)),
            ),
          )
      : Promise.resolve([]),
    unreadByThread(viewer, database, now),
  ]);
  const lastOf = new Map(lasts.map((m) => [m.threadId, m]));

  const out: TeamThread[] = rows.map((r) => {
    const m = lastOf.get(r.threadId);
    return {
      threadId: r.threadId,
      enquiryId: r.enquiryId,
      status: r.status,
      customer: r.customer,
      fromCity: r.fromCity,
      toCity: r.toCity,
      boardAt: new Date(r.departAt.getTime() + r.fromMinutes * MIN),
      lastAt: r.lastAt!,
      preview: !m ? 'Only updates so far' : m.kind === 'image' ? 'Sent a payment screenshot' : m.kind === 'pay' ? 'Pay link sent' : previewOf(m.body ?? ''),
      waiting: m?.role === 'customer',
      unread: unread.get(r.threadId) ?? 0,
      mine: r.claimedBy === viewer.id,
    };
  });
  return out.sort((a, b) => Number(b.unread > 0) - Number(a.unread > 0) || Number(b.waiting) - Number(a.waiting) || b.lastAt.getTime() - a.lastAt.getTime() || b.threadId - a.threadId);
}

export type EnquiryPayment = {
  /** The latest pay link made for the booking, if any. */
  payLink: { at: Date; expiresAt: Date; status: 'open' | 'replaced' | 'paid' | 'expired' } | null;
  /** Payment screenshots waiting to be checked, as Payments to check shows them. */
  proofs: ProofRow[];
  /** Seats still with the trip's conductor: the payment waits until they decide. */
  withConductor: string[];
};

/** Where an enquiry's held booking stands on payment, for admin and the team; null for anyone else. */
export async function enquiryPayment(bookingId: number, viewer: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<EnquiryPayment | null> {
  if (!isDesk(viewer) || !isId(bookingId)) return null;
  const [link, asks, waiting] = await Promise.all([
    database
      .select({ at: payRequests.createdAt, expiresAt: payRequests.expiresAt, status: payRequests.status })
      .from(payRequests)
      .where(eq(payRequests.bookingId, bookingId))
      .orderBy(desc(payRequests.id))
      .limit(1),
    database
      .select({ label: seats.label })
      .from(seatRequests)
      .innerJoin(seats, eq(seats.id, seatRequests.seatId))
      .where(and(eq(seatRequests.bookingId, bookingId), eq(seatRequests.status, 'pending')))
      .orderBy(asc(seatRequests.id)),
    paymentsToCheck(viewer, now, database),
  ]);
  return {
    payLink: link[0] ?? null,
    proofs: waiting.filter((p) => p.bookingId === bookingId),
    withConductor: asks.map((a) => a.label),
  };
}
