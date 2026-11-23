import type { Metadata } from 'next';
import Button from '@/components/staff/Button';
import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import FareGridEditor from '@/components/staff/fares/FareGridEditor';
import FaresTabs from '@/components/staff/fares/FaresTabs';
import RoutePicker from '@/components/staff/fares/RoutePicker';
import { PlusIcon, RouteIcon } from '@/components/icons';
import { requireRole } from '@/lib/server/guard';
import { getFareGrid, listSurcharges } from '@/lib/server/fares';
import { listRoutes } from '@/lib/server/routes';

export const metadata: Metadata = { title: 'Fares · Bus Radio admin' };

/** Fares per route: pick a route, then its grid of stop pairs by seat class. */
export default async function FaresPage({ searchParams }: { searchParams: Promise<{ route?: string | string[] }> }) {
  await requireRole('admin');
  const sp = await searchParams;
  const asked = typeof sp.route === 'string' && /^\d{1,15}$/.test(sp.route) ? Number(sp.route) : null;

  const [all, rules] = await Promise.all([listRoutes(), listSurcharges()]);
  // routes in use first, then the rest; each still A to Z
  const routes = [...all.filter((r) => r.isActive), ...all.filter((r) => !r.isActive)];
  const chosen = routes.find((r) => r.id === asked) ?? routes.find((r) => r.stops >= 2) ?? routes[0];
  const grid = chosen ? await getFareGrid(chosen.id) : null;

  const header = (
    <>
      <PageHeader title="Fares & surcharges" description="What each part of a route costs, per seat class, and the extra percent on busy days." />
      <FaresTabs current="fares" surcharges={rules.length} />
    </>
  );

  if (!chosen || !grid) {
    return (
      <div className="sf-page fr-page">
        {header}
        <section className="st-panel">
          <EmptyState
            icon={RouteIcon}
            title="Add a route first"
            action={
              <Button href="/admin/routes/new" variant="primary" icon={PlusIcon}>
                Add a route
              </Button>
            }
          >
            Fares are set per route, for each part between two stops.
          </EmptyState>
        </section>
      </div>
    );
  }

  const label = (r: (typeof routes)[number]) => `${r.name}${r.isActive ? '' : ' (not in use)'}`;

  return (
    <div className="sf-page fr-page">
      {header}
      {routes.length > 1 ? <RoutePicker routes={routes.map((r) => ({ id: r.id, label: label(r) }))} current={chosen.id} /> : null}
      {grid.pairs.length === 0 ? (
        <section className="st-panel">
          <EmptyState
            icon={RouteIcon}
            title={`${grid.routeName} needs two stops`}
            action={<Button href={`/admin/routes/${grid.routeId}`}>Edit the route</Button>}
          >
            A fare is for a part of the route between two stops. Add where it starts and ends first.
          </EmptyState>
        </section>
      ) : (
        <FareGridEditor key={grid.routeId} grid={grid} />
      )}
    </div>
  );
}
