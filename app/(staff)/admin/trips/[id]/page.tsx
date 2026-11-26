import type { Metadata } from 'next';
import DeskPage from '@/components/staff/desk/DeskPage';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Trip desk · Bus Radio admin' };

export default async function AdminTripDeskPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string | string[]; to?: string | string[]; enquiry?: string | string[] }>;
}) {
  const me = await requireRole('admin');
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  return <DeskPage me={me} area="admin" tripId={id} searchParams={sp} />;
}
