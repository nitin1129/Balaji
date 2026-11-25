import type { Metadata } from 'next';
import RequestsPage from '@/components/staff/requests/RequestsPage';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Seat requests · Bus Radio ticket team' };

export default async function TeamRequests() {
  const me = await requireRole('team');
  return <RequestsPage me={me} base="/team" />;
}
