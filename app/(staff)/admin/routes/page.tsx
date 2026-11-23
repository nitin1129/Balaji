import type { Metadata } from 'next';
import { Suspense } from 'react';
import Badge from '@/components/staff/Badge';
import Button from '@/components/staff/Button';
import DataTable from '@/components/staff/DataTable';
import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import StaffSearch from '@/components/staff/StaffSearch';
import { PlusIcon, RouteIcon, SearchIcon } from '@/components/icons';
import { formatDuration } from '@/lib/domain/routes';
import { requireRole } from '@/lib/server/guard';
import { listRoutes, type RouteSummary } from '@/lib/server/routes';

export const metadata: Metadata = { title: 'Routes & stops · Bus Radio admin' };

type Show = 'on' | 'off' | undefined;

const FILTERS: { status: Show; label: string }[] = [
  { status: undefined, label: 'All' },
  { status: 'on', label: 'In use' },
  { status: 'off', label: 'Not in use' },
];

const href = (f: { status?: Show; q?: string }) => {
  const p = new URLSearchParams();
  if (f.status) p.set('status', f.status);
  if (f.q) p.set('q', f.q);
  const s = p.toString();
  return s ? `/admin/routes?${s}` : '/admin/routes';
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A search on a route's name or any of its cities, ignoring case. */
const matches = (r: RouteSummary, q: string) => {
  const needle = q.toLowerCase();
  return r.name.toLowerCase().includes(needle) || r.cities.some((c) => c.toLowerCase().includes(needle));
};

export default async function RoutesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string | string[]; q?: string | string[] }>;
}) {
  await requireRole('admin');
  const sp = await searchParams;
  const status: Show = sp.status === 'on' || sp.status === 'off' ? sp.status : undefined;
  const q = (typeof sp.q === 'string' ? sp.q : '').trim().slice(0, 100);

  const all = await listRoutes();
  const inStatus = (r: RouteSummary, s: Show) => (s === 'on' ? r.isActive : s === 'off' ? !r.isActive : true);
  const shown = all.filter((r) => inStatus(r, status) && (!q || matches(r, q)));

  const empty = q ? (
    <EmptyState icon={SearchIcon} title={`No route matches “${q}”`} action={<Button href={href({ status })}>Clear search</Button>}>
      Search by route name or by any city on it.
    </EmptyState>
  ) : status === 'off' ? (
    <EmptyState icon={RouteIcon} title="Every route is in use">
      When a route stops running, switch it off on its page. It then shows here.
    </EmptyState>
  ) : status === 'on' && all.length > 0 ? (
    <EmptyState icon={RouteIcon} title="No route is in use">
      Switch a route on from its page so it can be scheduled.
    </EmptyState>
  ) : (
    <EmptyState
      icon={RouteIcon}
      title="No routes yet"
      action={
        <Button href="/admin/routes/new" variant="primary" icon={PlusIcon}>
          Add a route
        </Button>
      }
    >
      A route is the stops a bus calls at, in order, with the time from the start to each. Fares and schedules are set per route.
    </EmptyState>
  );

  return (
    <div className="sf-page">
      <PageHeader
        title="Routes & stops"
        description="Where the buses go: each route’s cities and boarding points in order, with the time to each."
        actions={
          <Button href="/admin/routes/new" variant="primary" icon={PlusIcon}>
            Add a route
          </Button>
        }
      />

      <div className="sf-toolbar">
        <nav className="sf-chips" aria-label="Show">
          {FILTERS.map((f) => (
            <a key={f.label} className="sf-chip" href={href({ status: f.status, q })} aria-current={f.status === status ? 'page' : undefined}>
              {f.label}
              <span className="sf-chip__count">{all.filter((r) => inStatus(r, f.status)).length}</span>
            </a>
          ))}
        </nav>
        <Suspense fallback={<div className="sf-search" />}>
          <StaffSearch status={status} label="Search routes" placeholder="Route or city" />
        </Suspense>
      </div>

      <section className="st-panel sf-list" aria-label="Routes">
        <p className="sr-only" role="status">
          {`${plural(shown.length, 'route')} shown`}
        </p>
        <DataTable<RouteSummary>
          caption="Routes"
          className="sf-table rt-table"
          rows={shown}
          rowKey={(r) => r.id}
          rowHref={(r) => `/admin/routes/${r.id}`}
          empty={empty}
          columns={[
            {
              key: 'name',
              header: 'Route',
              primary: true,
              className: 'sf-c-name',
              cell: (r) => (
                <a className={`rt-name${r.isActive ? '' : ' is-off'}`} href={`/admin/routes/${r.id}`}>
                  {r.name}
                </a>
              ),
            },
            {
              key: 'ends',
              header: 'From → to',
              className: 'rt-c-ends',
              cell: (r) =>
                r.fromCity && r.toCity ? (
                  <span className="rt-ends">
                    {r.fromCity}
                    <span aria-hidden="true"> → </span>
                    <span className="sr-only"> to </span>
                    {r.toCity}
                  </span>
                ) : (
                  <span className="sf-none">Stops not set</span>
                ),
            },
            { key: 'stops', col: 'num', header: 'Stops', align: 'end', className: 'rt-c-stops', cell: (r) => <span className="rt-num">{plural(r.stops, 'stop')}</span> },
            {
              key: 'duration', col: 'num',
              header: 'Duration',
              align: 'end',
              className: 'rt-c-duration',
              cell: (r) => <span className="rt-num">{r.durationMin > 0 ? formatDuration(r.durationMin) : '–'}</span>,
            },
            {
              key: 'buses', col: 'num',
              header: 'Buses running',
              align: 'end',
              className: 'rt-c-buses',
              cell: (r) =>
                r.buses > 0 ? (
                  <span className="rt-num">
                    {plural(r.buses, 'bus', 'buses')}
                    <span className="rt-narrow"> running</span>
                  </span>
                ) : (
                  <span className="rt-num">No buses</span>
                ),
            },
            {
              key: 'status', col: 'status',
              header: 'Status',
              className: 'sf-c-status',
              cell: (r) => (r.isActive ? <Badge tone="success">In use</Badge> : <Badge tone="neutral">Not in use</Badge>),
            },
            {
              key: 'edit', col: 'action',
              header: 'Actions',
              align: 'end',
              className: 'sf-c-edit',
              cell: (r) => (
                <Button href={`/admin/routes/${r.id}`} size="sm" variant="ghost">
                  Edit<span className="sr-only"> {r.name}</span>
                </Button>
              ),
            },
          ]}
        />
      </section>
    </div>
  );
}
