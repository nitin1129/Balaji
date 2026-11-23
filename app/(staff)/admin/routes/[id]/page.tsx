import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Badge from '@/components/staff/Badge';
import Button from '@/components/staff/Button';
import { IconTile, ProfileHeader } from '@/components/staff/FormLayout';
import RouteEditor from '@/components/staff/routes/RouteEditor';
import { FareIcon, RouteIcon } from '@/components/icons';
import { formatDuration } from '@/lib/domain/routes';
import { requireRole } from '@/lib/server/guard';
import { getRoute, listCities } from '@/lib/server/routes';

export const metadata: Metadata = { title: 'Route · Bus Radio admin' };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One route: where it runs, whether it is in use and how busy it is, then its stops to change. */
export default async function RoutePage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole('admin');
  const { id } = await params;
  const [route, cities] = await Promise.all([getRoute(/^\d{1,15}$/.test(id) ? Number(id) : 0), listCities()]);
  if (!route) notFound();

  const first = route.stops[0];
  const last = route.stops[route.stops.length - 1];
  const muted = (text: string) => <span className="is-muted">{text}</span>;

  return (
    <div className="sf-page rt-page">
      <ProfileHeader
        title={route.name}
        media={
          <IconTile>
            <RouteIcon />
          </IconTile>
        }
        badges={route.isActive ? <Badge tone="success">In use</Badge> : <Badge tone="neutral">Not in use</Badge>}
        facts={[
          { label: 'From', value: first ? first.city : muted('Not set') },
          { label: 'To', value: last && route.stops.length > 1 ? last.city : muted('Not set') },
          { label: 'Stops', value: String(route.stops.length) },
          { label: 'Journey', value: last && route.stops.length > 1 ? formatDuration(last.minutesFromStart) : muted('Not set') },
          { label: 'Coming up', value: route.upcomingTrips > 0 ? plural(route.upcomingTrips, 'trip') : muted('No trips') },
        ]}
        actions={
          <Button href={`/admin/fares?route=${route.id}`} icon={FareIcon}>
            Fares
          </Button>
        }
      />
      <RouteEditor
        cities={cities}
        existing={{ id: route.id, name: route.name, isActive: route.isActive, stops: route.stops, bookedUpTo: route.bookedUpTo }}
      />
    </div>
  );
}
