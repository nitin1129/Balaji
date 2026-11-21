import type { Metadata } from 'next';
import AreaPlaceholder from '@/components/auth/AreaPlaceholder';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Agent · Bus Radio' };

// placeholder: the agent's bookings replace this
export default async function AgentPage() {
  const me = await requireRole('agent');
  return <AreaPlaceholder me={me} title="Agent" text="The seats you book for your customers will show here." />;
}
