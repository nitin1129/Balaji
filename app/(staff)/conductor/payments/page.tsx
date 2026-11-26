import type { Metadata } from 'next';
import PaymentsPage from '@/components/staff/payments/PaymentsPage';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Payments to check · Bus Radio conductor' };

export default async function ConductorPayments() {
  const me = await requireRole('conductor');
  return <PaymentsPage me={me} area="conductor" />;
}
