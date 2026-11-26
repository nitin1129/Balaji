import type { Metadata } from 'next';
import CancellationsPage, { type CancellationsSearch } from '@/components/staff/cancellations/CancellationsPage';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Cancellations · Bus Radio admin' };

export default async function AdminCancellations({ searchParams }: { searchParams: Promise<Partial<CancellationsSearch>> }) {
  const me = await requireRole('admin');
  return <CancellationsPage me={me} base="/admin/cancellations" search={await searchParams} />;
}
