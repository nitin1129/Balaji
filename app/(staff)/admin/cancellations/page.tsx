import type { Metadata } from 'next';
import CancellationsPage from '@/components/staff/bookings/CancellationsPage';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Cancellations · Bus Radio admin' };

export default async function AdminCancellations() {
  const me = await requireRole('admin');
  return <CancellationsPage me={me} base="/admin" />;
}
