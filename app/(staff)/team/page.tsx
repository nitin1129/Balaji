import type { Metadata } from 'next';
import AreaPlaceholder from '@/components/auth/AreaPlaceholder';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Ticket team · Bus Radio' };

// placeholder: the ticket team's queue replaces this
export default async function TeamPage() {
  const me = await requireRole('team');
  return <AreaPlaceholder me={me} title="Ticket team" text="Seat requests and enquiries will be waiting for you here." />;
}
