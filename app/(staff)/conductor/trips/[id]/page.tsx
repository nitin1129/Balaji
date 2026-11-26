import type { Metadata } from 'next';
import DeskPage from '@/components/staff/desk/DeskPage';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Trip desk · Bus Radio conductor' };

export default async function ConductorTripDeskPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string | string[]; to?: string | string[]; enquiry?: string | string[] }>;
}) {
  const me = await requireRole('conductor');
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  return <DeskPage me={me} area="conductor" tripId={id} searchParams={sp} />;
}
