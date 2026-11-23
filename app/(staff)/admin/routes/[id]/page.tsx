import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Badge from '@/components/staff/Badge';
import PageHeader from '@/components/staff/PageHeader';
import RouteEditor from '@/components/staff/routes/RouteEditor';
import { formatDuration } from '@/lib/domain/routes';
import { requireRole } from '@/lib/server/guard';
import { getRoute, listCities } from '@/lib/server/routes';

export const metadata: Metadata = { title: 'Route · Bus Radio admin' };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One route: its name, whether it is in use, and its stops. */
export default async function RoutePage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole('admin');
  const { id } = await params;
  const [route, cities] = await Promise.all([getRoute(/^\d{1,15}$/.test(id) ? Number(id) : 0), listCities()]);
  if (!route) notFound();

  const last = route.stops[route.stops.length - 1];
  const facts = [
    plural(route.stops.length, 'stop'),
    last && route.stops.length > 1 ? formatDuration(last.minutesFromStart) : null,
    route.upcomingTrips > 0 ? `${plural(route.upcomingTrips, 'trip')} coming up` : 'No trips coming up',
  ].filter(Boolean);

  return (
    <div className="sf-page rt-page">
      <PageHeader
        title={route.name}
        description={
          <span className="sf-facts">
            {route.isActive ? <Badge tone="success">In use</Badge> : <Badge tone="neutral">Not in use</Badge>}
            <span>{facts.join(', ')}</span>
          </span>
        }
      />
      <RouteEditor
        cities={cities}
        existing={{ id: route.id, name: route.name, isActive: route.isActive, stops: route.stops, bookedUpTo: route.bookedUpTo }}
      />
    </div>
  );
}
