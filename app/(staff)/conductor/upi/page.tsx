import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import UpiPage from '@/components/staff/upi/UpiPage';
import { requireRole } from '@/lib/server/guard';
import { mayEditUpi } from '@/lib/server/upi';

export const metadata: Metadata = { title: 'UPI IDs · Bus Radio conductor' };

/** Only with the admin's "may edit UPI IDs" permission; without it the page does not exist. */
export default async function ConductorUpi() {
  const me = await requireRole('conductor');
  if (!(await mayEditUpi(me))) notFound();
  return <UpiPage me={me} />;
}
