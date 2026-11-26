import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import EnquiryPanel from '@/components/staff/queue/EnquiryPanel';
import { getEnquiryForDesk } from '@/lib/server/enquiry-desk';
import { requireRole } from '@/lib/server/guard';
import { sweepFirst } from '@/lib/server/sweep';

export const metadata: Metadata = { title: 'Enquiry · Bus Radio ticket team' };

export default async function EnquiryPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireRole('team');
  const { id } = await params;
  const enquiryId = /^\d{1,15}$/.test(id) ? Number(id) : 0;
  const now = new Date();
  await sweepFirst(now);
  const e = enquiryId ? await getEnquiryForDesk(enquiryId, me, now) : null;
  if (!e) notFound();
  return <EnquiryPanel e={e} me={me} base="/team" now={now} />;
}
