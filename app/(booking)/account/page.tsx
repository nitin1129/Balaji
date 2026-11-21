import type { Metadata } from 'next';
import AreaPlaceholder from '@/components/auth/AreaPlaceholder';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Your account · Bus Radio', robots: { index: false } };

// placeholder: the customer's bookings and seat requests replace this
export default async function AccountPage() {
  const me = await requireRole('customer');
  return <AreaPlaceholder me={me} title="Your account" text="Your seat requests and bookings will show here." />;
}
