import { and, asc, inArray } from 'drizzle-orm';
import type { DbOrTx } from '@/lib/db/client';
import { enquiries, enquiryEvents, type EnquiryStatus } from '@/lib/db/schema';

/* Bus Radio closing customers' enquiries when the bus will not run for them: a trip cancelled, or
   a bus taken out of service. Kept apart from enquiries.ts so trips.ts and buses.ts can use it
   without importing the seat map. */

/** An enquiry still being worked on: sent, picked up, seats held or payment being checked. */
export const OPEN_ENQUIRY: readonly EnquiryStatus[] = ['sent', 'claimed', 'seats_held', 'payment_check'];

/**
 * Cancel every open enquiry on these trips, each with a `cancelled` event by the staff member who
 * did it (so My trips says "Cancelled by Bus Radio") and this text. Call it inside the caller's
 * transaction, after the bus and trip locks: the enquiries come last in the lock order.
 * Returns how many were closed.
 */
export async function closeOpenEnquiries(tripIds: number[], text: string, actorId: number, tx: DbOrTx, now: Date = new Date()): Promise<number> {
  if (tripIds.length === 0) return 0;
  const open = await tx
    .select({ id: enquiries.id })
    .from(enquiries)
    .where(and(inArray(enquiries.tripId, tripIds), inArray(enquiries.status, [...OPEN_ENQUIRY])))
    .orderBy(asc(enquiries.id))
    .for('update');
  if (open.length === 0) return 0;
  const ids = open.map((r) => r.id);
  await tx.update(enquiries).set({ status: 'cancelled' }).where(inArray(enquiries.id, ids));
  await tx.insert(enquiryEvents).values(ids.map((enquiryId) => ({ enquiryId, kind: 'cancelled', text, byUser: actorId, createdAt: now })));
  return ids.length;
}
