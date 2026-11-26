// Server only. Import for its effect: it ties payments (step 7) to chat and notices (step 6).
import { and, eq } from 'drizzle-orm';
import type { DbOrTx } from '@/lib/db/client';
import { bookings, commissionEntries, enquiries, trips, users } from '@/lib/db/schema';
import { formatPaise } from '@/lib/domain/upi';
import { formatRupees } from '@/lib/format';
import { onScreenshot, postPay, postSystem } from '@/lib/server/chat';
import { notify } from '@/lib/server/notifications';
import { onConfirmed } from '@/lib/server/holds';
import { onPayRequest } from '@/lib/server/pay';
// commission registers its own onConfirmed hook; load it before ours so the entry exists when we read it
import '@/lib/server/commission';
import { onProofEvent, proofFromScreenshot } from '@/lib/server/payments';
import { ticketUrl } from '@/lib/server/tickets';

/* The hooks between payments and the chat, in one module with no importers of its own, so no import
   cycle can run a hook list before it exists. Imported by the payment and booking actions; the chat's
   actions import it too, so a screenshot sent in the chat always becomes a proof.

   - Pay: the pay card goes into the enquiry's customer thread.
   - A screenshot in a thread whose enquiry has an unpaid booking: a proof in "Payments to check".
   - A proof waiting: a notice to whoever picked the enquiry up (staff), else the team and admins, and
     to the trip's conductor for his own sales. Confirmed: "Payment received" with the ticket link.
     Sent back: the reason, in the customer's thread. */

async function payCard(r: { enquiryId: number; payRequestId: number; by: number }, tx: DbOrTx): Promise<void> {
  await postPay(r.enquiryId, r.payRequestId, r.by, tx);
}

type ProofEvent = Parameters<(typeof onProofEvent)[number]>[0];

async function proofNotice(e: ProofEvent, tx: DbOrTx): Promise<void> {
  if (e.kind === 'waiting') {
    const [b] = await tx
      .select({ totalPaise: bookings.totalPaise, channel: bookings.channel, conductorId: trips.conductorId, claimedBy: enquiries.claimedBy, claimerRole: users.role })
      .from(bookings)
      .innerJoin(trips, eq(trips.id, bookings.tripId))
      .leftJoin(enquiries, eq(enquiries.id, bookings.enquiryId))
      .leftJoin(users, eq(users.id, enquiries.claimedBy))
      .where(eq(bookings.id, e.bookingId))
      .limit(1);
    if (!b) return;
    const text = `Payment to check: ${e.bookingCode}, ${formatRupees(b.totalPaise)}`;
    const base = { kind: 'payment_to_check' as const, text, actorId: e.actorId ?? undefined, dedupe: true };
    if (b.claimedBy && b.claimerRole === 'team') await notify({ userIds: [b.claimedBy] }, { ...base, href: '/team/payments' }, tx);
    else if (b.claimedBy && b.claimerRole === 'admin') await notify({ userIds: [b.claimedBy] }, { ...base, href: '/admin/payments' }, tx);
    else {
      await notify({ roles: ['team'] }, { ...base, href: '/team/payments' }, tx);
      await notify({ roles: ['admin'] }, { ...base, href: '/admin/payments' }, tx);
    }
    if (b.channel === 'conductor' && b.conductorId) await notify({ userIds: [b.conductorId] }, { ...base, href: '/conductor/payments' }, tx);
    return;
  }
  if (!e.enquiryId) return;
  if (e.kind === 'confirmed') {
    const [b] = await tx.select({ token: bookings.ticketToken }).from(bookings).where(eq(bookings.id, e.bookingId)).limit(1);
    await postSystem(e.enquiryId, 'customer', `Payment received for ${e.bookingCode}. Your ticket: ${b ? ticketUrl(b.token) : ''}`.trim(), tx);
  } else if (e.kind === 'rejected') {
    await postSystem(e.enquiryId, 'customer', `We could not accept the payment screenshot for ${e.bookingCode}: ${e.reason ?? 'please send it again'}. Your seats are still held for now.`, tx);
  }
}

/** A booking an agent referred is confirmed: tell the agent, with the commission it earned. */
async function referredNotice(bookingId: number, tx: DbOrTx): Promise<void> {
  const [b] = await tx.select({ agentId: bookings.agentId, code: bookings.code }).from(bookings).where(eq(bookings.id, bookingId)).limit(1);
  if (!b?.agentId) return;
  const [c] = await tx
    .select({ amount: commissionEntries.amountPaise })
    .from(commissionEntries)
    .where(and(eq(commissionEntries.bookingId, bookingId), eq(commissionEntries.kind, 'earned')))
    .limit(1);
  const text = c ? `${b.code} is confirmed. Your commission: ${formatPaise(c.amount)}` : `${b.code} is confirmed.`;
  await notify({ userIds: [b.agentId] }, { kind: 'booking_referred', text, href: '/agent/commission' }, tx);
}

if (!onPayRequest.includes(payCard)) onPayRequest.push(payCard);
if (!onScreenshot.includes(proofFromScreenshot)) onScreenshot.push(proofFromScreenshot);
if (!onProofEvent.includes(proofNotice)) onProofEvent.push(proofNotice);
if (!onConfirmed.includes(referredNotice)) onConfirmed.push(referredNotice);
