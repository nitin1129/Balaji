import type { Metadata } from 'next';
import PageHeader from '@/components/staff/PageHeader';
import RouteEditor from '@/components/staff/routes/RouteEditor';
import { requireRole } from '@/lib/server/guard';
import { listCities } from '@/lib/server/routes';

export const metadata: Metadata = { title: 'Add a route · Bus Radio admin' };

/** A new route: its stops in order, from where it starts to where it ends. */
export default async function NewRoutePage() {
  await requireRole('admin');
  const cities = await listCities();

  return (
    <div className="sf-page rt-page">
      <PageHeader title="Add a route" description="The stops in order, from where the bus starts to where it ends, with the time to each." />
      <RouteEditor cities={cities} />
    </div>
  );
}
