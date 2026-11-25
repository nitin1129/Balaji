import type { Metadata } from 'next';
import RequestsPage from '@/components/staff/requests/RequestsPage';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Seat requests · Bus Radio admin' };

export default async function AdminRequests() {
  const me = await requireRole('admin');
  return <RequestsPage me={me} base="/admin" />;
}
