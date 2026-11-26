import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import ChatPanel from '@/components/chat/ChatPanel';
import DeskPage from '@/components/staff/desk/DeskPage';
import EnquiryWorkspace from '@/components/staff/workspace/EnquiryWorkspace';
import { enquiryThreadAccess } from '@/lib/server/chat';
import { getEnquiryForDesk } from '@/lib/server/enquiry-desk';
import { getQueueItem } from '@/lib/server/enquiry-queue';
import { requireRole } from '@/lib/server/guard';
import { sweepFirst } from '@/lib/server/sweep';
import { enquiryPayment } from '@/lib/server/team-workspace';

export const metadata: Metadata = { title: 'Enquiry · Bus Radio ticket team' };

/**
 * The team's workspace for one enquiry: the enquiry, the live seat map for the customer's part of
 * the route, and the chat. While it is this person's to hold, the desk starts from the enquiry
 * (?enquiry=); otherwise it is the plain desk for that part, to see who sits where.
 */
export default async function EnquiryPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireRole('team');
  const { id } = await params;
  const enquiryId = /^\d{1,15}$/.test(id) ? Number(id) : 0;
  const now = new Date();
  await sweepFirst(now);
  // routing first: the team never sees an enquiry an agent has, or one still in the agents' window
  const [e, q] = enquiryId ? await Promise.all([getEnquiryForDesk(enquiryId, me, now), getQueueItem(enquiryId, me, now)]) : [null, null];
  if (!e || !q) notFound();

  const mine = e.claimedBy?.id === me.id;
  const booking = e.booking && e.booking.status === 'held' ? e.booking : null;
  const [payment, chatAccess] = await Promise.all([booking ? enquiryPayment(booking.id, me, now) : Promise.resolve(null), enquiryThreadAccess(e.id, 'customer', me)]);

  const deskMode = e.status === 'claimed' && mine && !e.gone ? 'book' : 'view';
  const deskParams = deskMode === 'book' ? { enquiry: String(e.id) } : { from: String(e.fromSeq), to: String(e.toSeq) };

  return (
    <EnquiryWorkspace
      e={e}
      q={q}
      me={me}
      payment={payment}
      deskMode={deskMode}
      desk={<DeskPage me={me} area="team" tripId={String(e.tripId)} searchParams={deskParams} embedded holdOnly viewOnly={deskMode === 'view'} />}
      chat={
        chatAccess ? (
          <ChatPanel enquiryId={e.id} thread="customer" />
        ) : (
          <p className="tw-nochat">{e.claimedBy ? `${e.claimedBy.name} has this enquiry, so they answer the customer.` : 'The chat opens once the enquiry comes to the team.'}</p>
        )
      }
      now={now}
    />
  );
}
