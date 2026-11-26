import type { Metadata } from 'next';
import RequestsPage from '@/components/staff/requests/RequestsPage';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Conductor requests · Bus Radio ticket team' };

export default async function TeamRequests() {
  const me = await requireRole('team');
  return (
    <RequestsPage
      me={me}
      base="/team"
      title="Conductor requests"
      hint="Part-way seat requests the bus’s conductor didn’t answer in time. Approve or decline them here."
    />
  );
}
