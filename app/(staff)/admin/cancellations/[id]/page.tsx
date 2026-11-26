import type { Metadata } from 'next';
import CancellationPage from '@/components/staff/cancellations/CancellationPage';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Cancellation · Bus Radio admin' };

export default async function AdminCancellation({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ back?: string | string[] }> }) {
  const me = await requireRole('admin');
  const [{ id }, { back }] = await Promise.all([params, searchParams]);
  return <CancellationPage me={me} area="admin" id={id} back={typeof back === 'string' ? back : ''} />;
}
