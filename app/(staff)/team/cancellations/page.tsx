import type { Metadata } from 'next';
import CancellationsPage from '@/components/staff/bookings/CancellationsPage';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Cancellations · Bus Radio ticket team' };

export default async function TeamCancellations() {
  const me = await requireRole('team');
  return <CancellationsPage me={me} base="/team" />;
}
