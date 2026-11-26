import type { Metadata } from 'next';
import CancellationsPage, { type CancellationsSearch } from '@/components/staff/cancellations/CancellationsPage';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Cancellations · Bus Radio ticket team' };

export default async function TeamCancellations({ searchParams }: { searchParams: Promise<Partial<CancellationsSearch>> }) {
  const me = await requireRole('team');
  return <CancellationsPage me={me} base="/team/cancellations" search={await searchParams} />;
}
