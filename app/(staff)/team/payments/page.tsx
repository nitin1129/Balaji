import type { Metadata } from 'next';
import PaymentsPage from '@/components/staff/payments/PaymentsPage';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Payments to check · Bus Radio ticket team' };

export default async function TeamPayments() {
  const me = await requireRole('team');
  return <PaymentsPage me={me} area="team" />;
}
