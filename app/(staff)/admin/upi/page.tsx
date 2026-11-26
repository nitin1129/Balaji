import type { Metadata } from 'next';
import UpiPage from '@/components/staff/upi/UpiPage';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'UPI IDs · Bus Radio admin' };

export default async function AdminUpi() {
  const me = await requireRole('admin');
  return <UpiPage me={me} />;
}
