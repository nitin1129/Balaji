import type { Metadata } from 'next';
import CancellationPage from '@/components/staff/cancellations/CancellationPage';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Cancellation · Bus Radio ticket team' };

export default async function TeamCancellation({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ back?: string | string[] }> }) {
  const me = await requireRole('team');
  const [{ id }, { back }] = await Promise.all([params, searchParams]);
  return <CancellationPage me={me} area="team" id={id} back={typeof back === 'string' ? back : ''} />;
}
