import type { Metadata } from 'next';
import AgentAsks from '@/components/staff/queue/AgentAsks';
import RequestsPage from '@/components/staff/requests/RequestsPage';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Seat requests · Bus Radio conductor' };

export default async function ConductorRequests() {
  const me = await requireRole('conductor');
  return (
    <>
      <RequestsPage me={me} base="/conductor" />
      <AgentAsks me={me} />
    </>
  );
}
