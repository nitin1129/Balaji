import type { Metadata } from 'next';
import AreaPlaceholder from '@/components/auth/AreaPlaceholder';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Admin · Bus Radio' };

// placeholder: the staff shell and the admin overview replace this
export default async function AdminPage() {
  const me = await requireRole('admin');
  return <AreaPlaceholder me={me} title="Admin" text="The admin overview comes here: today’s trips, seats and recent activity." />;
}
