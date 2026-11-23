import type { Metadata } from 'next';
import { Suspense } from 'react';
import Badge from '@/components/staff/Badge';
import Button from '@/components/staff/Button';
import DataTable from '@/components/staff/DataTable';
import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import StaffSearch from '@/components/staff/StaffSearch';
import { CrewIcon, PlusIcon, SearchIcon } from '@/components/icons';
import { formatPhone, initials } from '@/lib/format';
import { crewRoleTitle, isCrewRole, listCrew, type CrewMember, type CrewRole } from '@/lib/server/crew';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Crew · Bus Radio admin' };

type Filter = { role?: CrewRole; disabled?: true; label: string };

const FILTERS: Filter[] = [
  { label: 'All' },
  { role: 'driver', label: 'Drivers' },
  { role: 'cleaner', label: 'Cleaners' },
  { disabled: true, label: 'Disabled' },
];

/** What an empty filter is for, and how to fill it. */
const EMPTY: Record<CrewRole, { title: string; text: string; action: string }> = {
  driver: {
    title: 'No drivers yet',
    text: 'Add each driver with their mobile number, so you can put them on a route and passengers’ calls reach the right person.',
    action: 'Add a driver',
  },
  cleaner: {
    title: 'No cleaners yet',
    text: 'Cleaners travel with the bus and keep it ready. Adding one to a route is optional.',
    action: 'Add a cleaner',
  },
};

const href = (f: { role?: string; disabled?: boolean; q?: string }) => {
  const p = new URLSearchParams();
  if (f.role) p.set('role', f.role);
  if (f.disabled) p.set('status', 'disabled');
  if (f.q) p.set('q', f.q);
  const s = p.toString();
  return s ? `/admin/crew?${s}` : '/admin/crew';
};

const none = (text: string) => <span className="sf-none">{text}</span>;

export default async function CrewPage({
  searchParams,
}: {
  searchParams: Promise<{ role?: string | string[]; status?: string | string[]; q?: string | string[] }>;
}) {
  await requireRole('admin');
  const sp = await searchParams;
  const role = isCrewRole(sp.role) ? sp.role : undefined;
  const disabled = !role && sp.status === 'disabled';
  const q = (typeof sp.q === 'string' ? sp.q : '').trim().slice(0, 100);

  const [everyone, rows] = await Promise.all([
    listCrew({}),
    role || disabled || q ? listCrew({ role, q, status: disabled ? 'disabled' : undefined }) : null,
  ]);
  const shown = rows ?? everyone;
  const count = (f: Filter) =>
    f.role ? everyone.filter((c) => c.role === f.role).length : f.disabled ? everyone.filter((c) => c.status === 'disabled').length : everyone.length;
  const addHref = role ? `/admin/crew/new?role=${role}` : '/admin/crew/new';

  const empty = q ? (
    <EmptyState icon={SearchIcon} title={`No one matches “${q}”`} action={<Button href={href({ role, disabled })}>Clear search</Button>}>
      Search by name or mobile number. Part of either is enough.
    </EmptyState>
  ) : role ? (
    <EmptyState
      icon={CrewIcon}
      title={EMPTY[role].title}
      action={
        <Button href={addHref} variant="primary" icon={PlusIcon}>
          {EMPTY[role].action}
        </Button>
      }
    >
      {EMPTY[role].text}
    </EmptyState>
  ) : disabled ? (
    <EmptyState icon={CrewIcon} title="No one is disabled">
      When a driver or cleaner leaves, disable them on their page. They stay on the trips they worked.
    </EmptyState>
  ) : (
    <EmptyState
      icon={CrewIcon}
      title="No crew yet"
      action={
        <Button href="/admin/crew/new" variant="primary" icon={PlusIcon}>
          Add a driver
        </Button>
      }
    >
      Drivers and cleaners don’t sign in. Add them here with their mobile number, then put them on routes when you allocate a bus.
    </EmptyState>
  );

  return (
    <div className="sf-page">
      <PageHeader
        title="Crew"
        description="The drivers and cleaners who work on the buses. They don’t sign in; conductors are under Staff."
        actions={
          <Button href={addHref} variant="primary" icon={PlusIcon}>
            Add crew
          </Button>
        }
      />

      <div className="sf-toolbar">
        <nav className="sf-chips" aria-label="Show">
          {FILTERS.map((f) => {
            const current = f.role === role && Boolean(f.disabled) === disabled;
            return (
              <a key={f.label} className="sf-chip" href={href({ role: f.role, disabled: f.disabled, q })} aria-current={current ? 'page' : undefined}>
                {f.label}
                <span className="sf-chip__count">{count(f)}</span>
              </a>
            );
          })}
        </nav>
        <Suspense fallback={<div className="sf-search" />}>
          <StaffSearch role={role} status={disabled ? 'disabled' : undefined} label="Search crew" placeholder="Name or phone" />
        </Suspense>
      </div>

      <section className="st-panel sf-list" aria-label="Crew">
        <p className="sr-only" role="status">
          {`${shown.length} ${shown.length === 1 ? 'person' : 'people'} shown`}
        </p>
        <DataTable<CrewMember>
          caption="Drivers and cleaners"
          className="sf-table cw-table"
          rows={shown}
          rowKey={(c) => c.id}
          empty={empty}
          columns={[
            {
              key: 'name',
              header: 'Name',
              primary: true,
              className: 'sf-c-name',
              cell: (c) => (
                <span className={`sf-person${c.status === 'disabled' ? ' is-off' : ''}`}>
                  <span className="sf-person__avatar" aria-hidden="true">
                    {initials(c.name)}
                  </span>
                  <a className="sf-person__name" href={`/admin/crew/${c.id}`}>
                    {c.name}
                  </a>
                </span>
              ),
            },
            { key: 'role', header: 'Role', className: 'sf-c-role', cell: (c) => <Badge tone="plain">{crewRoleTitle(c.role)}</Badge> },
            { key: 'phone', header: 'Mobile', className: 'sf-c-phone', cell: (c) => <span className="sf-nowrap">{formatPhone(c.phone)}</span> },
            {
              key: 'licence',
              header: 'Licence',
              className: 'cw-c-licence',
              cell: (c) =>
                c.role !== 'driver' ? none('') : c.licenceNo ? <span className="cw-licence">{c.licenceNo}</span> : none('Not added'),
            },
            {
              key: 'status',
              header: 'Status',
              className: 'sf-c-status',
              cell: (c) => (c.status === 'active' ? <Badge tone="success">Active</Badge> : <Badge tone="neutral">Disabled</Badge>),
            },
            {
              key: 'edit',
              header: 'Actions',
              align: 'end',
              className: 'sf-c-edit',
              cell: (c) => (
                <Button href={`/admin/crew/${c.id}`} size="sm" variant="ghost">
                  Edit<span className="sr-only"> {c.name}</span>
                </Button>
              ),
            },
          ]}
        />
      </section>
    </div>
  );
}
