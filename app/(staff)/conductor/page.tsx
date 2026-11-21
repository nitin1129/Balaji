import type { Metadata } from 'next';
import AreaPlaceholder from '@/components/auth/AreaPlaceholder';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Conductor · Bus Radio' };

// placeholder: the conductor's trip and passenger list replace this
export default async function ConductorPage() {
  const me = await requireRole('conductor');
  return <AreaPlaceholder me={me} title="Conductor" text="Your bus’s trips and passenger lists will show here." />;
}
