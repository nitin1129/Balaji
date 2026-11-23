import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Badge from '@/components/staff/Badge';
import Button from '@/components/staff/Button';
import { IconTile, ProfileHeader } from '@/components/staff/FormLayout';
import RouteEditor from '@/components/staff/routes/RouteEditor';
import { FaresNote, RouteMakeButtons } from '@/components/staff/routes/RouteTools';
import { FareIcon, InfoIcon, RouteIcon } from '@/components/icons';
import { formatDuration } from '@/lib/domain/routes';
import { requireRole } from '@/lib/server/guard';
import { faresHelp, getRoute, listCities } from '@/lib/server/routes';

export const metadata: Metadata = { title: 'Route · Bus Radio admin' };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : '');

/** One route: where it runs, whether it is in use and how busy it is, then its stops to change. */
export default async function RoutePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ made?: string | string[]; from?: string | string[] }>;
}) {
  await requireRole('admin');
  const { id } = await params;
  const sp = await searchParams;
  const routeId = /^\d{1,15}$/.test(id) ? Number(id) : 0;
  const [route, cities, help] = await Promise.all([getRoute(routeId), listCities(), faresHelp(routeId)]);
  if (!route) notFound();

  const first = route.stops[0];
  const last = route.stops[route.stops.length - 1];
  const muted = (text: string) => <span className="is-muted">{text}</span>;
  const made = one(sp.made);
  const fromId = /^\d{1,15}$/.test(one(sp.from)) ? Number(one(sp.from)) : 0;
  const madeFrom = made && fromId ? await getRoute(fromId) : null;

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
          <>
            <RouteMakeButtons routeId={route.id} canReverse={route.stops.length >= 2} />
            <Button href={`/admin/fares?route=${route.id}`} icon={FareIcon}>
              Fares
            </Button>
          </>
        }
      />
      {madeFrom ? (
        <div className="st-callout st-callout--info rt-made" role="status">
          <InfoIcon />
          <p>
            {made === 'return'
              ? `The way back of ${madeFrom.name}: the same points, last stop first, with the times mirrored. Check the times and rename it if you like.`
              : `A copy of ${madeFrom.name}. Change the destination and drop points, then save. It has no fares or trips of its own yet.`}
          </p>
        </div>
      ) : null}
      {help.fares === 0 && route.stops.length >= 2 ? <FaresNote routeId={route.id} routeName={route.name} reverse={help.reverse} /> : null}
      <RouteEditor
        key={route.id}
        cities={cities}
        existing={{ id: route.id, name: route.name, isActive: route.isActive, stops: route.stops, bookedUpTo: route.bookedUpTo }}
      />
    </div>
  );
}
