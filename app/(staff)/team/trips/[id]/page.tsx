import type { Metadata } from 'next';
import DeskPage from '@/components/staff/desk/DeskPage';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Trip desk · Bus Radio ticket team' };

export default async function TeamTripDeskPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string | string[]; to?: string | string[]; enquiry?: string | string[] }>;
}) {
  const me = await requireRole('team');
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  return <DeskPage me={me} area="team" tripId={id} searchParams={sp} />;
}
