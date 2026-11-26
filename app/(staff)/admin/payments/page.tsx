import type { Metadata } from 'next';
import PaymentsPage from '@/components/staff/payments/PaymentsPage';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Payments to check · Bus Radio admin' };

export default async function AdminPayments() {
  const me = await requireRole('admin');
  return <PaymentsPage me={me} area="admin" />;
}
