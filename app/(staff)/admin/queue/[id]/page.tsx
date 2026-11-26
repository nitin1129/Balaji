import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import ChatPanel from '@/components/chat/ChatPanel';
import EnquiryPanel from '@/components/staff/queue/EnquiryPanel';
import { getEnquiryForDesk } from '@/lib/server/enquiry-desk';
import { getQueueItem } from '@/lib/server/enquiry-queue';
import { requireRole } from '@/lib/server/guard';
import { sweepFirst } from '@/lib/server/sweep';

export const metadata: Metadata = { title: 'Enquiry · Bus Radio admin' };

export default async function EnquiryPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireRole('admin');
  const { id } = await params;
  const enquiryId = /^\d{1,15}$/.test(id) ? Number(id) : 0;
  const now = new Date();
  await sweepFirst(now);
  // routing first: the team never sees an enquiry an agent has, or one still in the agents' window
  const [e, q] = enquiryId ? await Promise.all([getEnquiryForDesk(enquiryId, me, now), getQueueItem(enquiryId, me, now)]) : [null, null];
  if (!e || !q) notFound();
  return (
    <>
      <EnquiryPanel e={e} q={q} me={me} base="/admin" now={now} />
      <div className="ch-pair">
        <ChatPanel enquiryId={e.id} thread="customer" />
        <ChatPanel enquiryId={e.id} thread="conductor" />
      </div>
    </>
  );
}
