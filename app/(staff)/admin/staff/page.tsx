import type { Metadata } from 'next';
import { Suspense } from 'react';
import Badge from '@/components/staff/Badge';
import Button from '@/components/staff/Button';
import DataTable from '@/components/staff/DataTable';
import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import StaffSearch from '@/components/staff/StaffSearch';
import { PlusIcon, SearchIcon, StaffIcon } from '@/components/icons';
import { formatIstDateTime, formatPhone, initials } from '@/lib/format';
import { isStaffRole, roleTitle, type StaffRole } from '@/lib/roles';
import { requireRole } from '@/lib/server/guard';
import { listStaff, type StaffMember } from '@/lib/server/staff';

export const metadata: Metadata = { title: 'Staff · Bus Radio admin' };

const FILTERS: { role?: StaffRole; label: string }[] = [
  { label: 'All' },
  { role: 'conductor', label: 'Conductors' },
  { role: 'team', label: 'Ticket team' },
  { role: 'admin', label: 'Admins' },
];

/** What an empty filter is for, and how to fill it. */
const EMPTY: Record<StaffRole, { title: string; text: string; action: string }> = {
  conductor: {
    title: 'No conductors yet',
    text: 'Conductors sell and check tickets on board. Add one with their mobile number and, if they have one, their usual bus.',
    action: 'Add a conductor',
  },
  team: {
    title: 'No ticket team yet',
    text: 'The ticket team handles bookings and questions from website customers. Add them with a phone or email.',
    action: 'Add to ticket team',
  },
  admin: { title: 'No admins match', text: 'Admins can change everything here, including staff accounts.', action: 'Add an admin' },
};

const href = (role?: string, q?: string) => {
  const p = new URLSearchParams();
  if (role) p.set('role', role);
  if (q) p.set('q', q);
  const s = p.toString();
  return s ? `/admin/staff?${s}` : '/admin/staff';
};

const none = (text: string) => <span className="sf-none">{text}</span>;

export default async function StaffPage({ searchParams }: { searchParams: Promise<{ role?: string | string[]; q?: string | string[] }> }) {
  const me = await requireRole('admin');
  const sp = await searchParams;
  const roleParam = typeof sp.role === 'string' ? sp.role : undefined;
  const role = isStaffRole(roleParam) ? roleParam : undefined;
  const q = (typeof sp.q === 'string' ? sp.q : '').trim().slice(0, 100);

  const [everyone, rows] = await Promise.all([listStaff({}), role || q ? listStaff({ role, q }) : null]);
  const shown = rows ?? everyone;
  const count = (r?: StaffRole) => (r ? everyone.filter((s) => s.role === r).length : everyone.length);
  const now = new Date();

  const empty = q ? (
    <EmptyState icon={SearchIcon} title={`No one matches “${q}”`} action={<Button href={href(role)}>Clear search</Button>}>
      Search by name, mobile number or email. Part of any of them is enough.
    </EmptyState>
  ) : role ? (
    <EmptyState
      icon={StaffIcon}
      title={EMPTY[role].title}
      action={
        <Button href={`/admin/staff/new?role=${role}`} variant="primary" icon={PlusIcon}>
          {EMPTY[role].action}
        </Button>
      }
    >
      {EMPTY[role].text}
    </EmptyState>
  ) : null;

  return (
    <div className="sf-page">
      <PageHeader
        title="Staff"
        description="Everyone who signs in to run the buses: conductors, the ticket team and admins."
        actions={
          <Button href={role ? `/admin/staff/new?role=${role}` : '/admin/staff/new'} variant="primary" icon={PlusIcon}>
            Add staff
          </Button>
        }
      />

      <div className="sf-toolbar">
        <nav className="sf-chips" aria-label="Show">
          {FILTERS.map((f) => {
            const current = f.role === role;
            return (
              <a key={f.label} className="sf-chip" href={href(f.role, q)} aria-current={current ? 'page' : undefined}>
                {f.label}
                <span className="sf-chip__count">{count(f.role)}</span>
              </a>
            );
          })}
        </nav>
        <Suspense fallback={<div className="sf-search" />}>
          <StaffSearch role={role} />
        </Suspense>
      </div>

      <section className="st-panel sf-list" aria-label="Staff accounts">
        <p className="sr-only" role="status">
          {`${shown.length} ${shown.length === 1 ? 'person' : 'people'} shown`}
        </p>
        <DataTable<StaffMember>
          caption="Staff accounts"
          className="sf-table"
          rows={shown}
          rowKey={(s) => s.id}
          rowHref={(s) => `/admin/staff/${s.id}`}
          empty={empty}
          columns={[
            {
              key: 'name',
              header: 'Name',
              primary: true,
              className: 'sf-c-name',
              cell: (s) => (
                <span className={`sf-person${s.status === 'disabled' ? ' is-off' : ''}`}>
                  <span className="sf-person__avatar" aria-hidden="true">
                    {initials(s.name)}
                  </span>
                  <a className="sf-person__name" href={`/admin/staff/${s.id}`}>
                    {s.name}
                  </a>
                  {s.id === me.id ? <span className="sf-you">You</span> : null}
                </span>
              ),
            },
            { key: 'role', col: 'tag', header: 'Role', className: 'sf-c-role', cell: (s) => <Badge tone="plain">{roleTitle(s.role)}</Badge> },
            {
              key: 'phone', col: 'phone',
              header: 'Phone',
              className: 'sf-c-phone',
              cell: (s) => (s.phone ? <span className="sf-nowrap">{formatPhone(s.phone)}</span> : none('No phone')),
            },
            {
              key: 'email',
              header: 'Email',
              className: 'sf-c-email',
              cell: (s) =>
                s.email ? (
                  <span className="sf-email" title={s.email}>
                    {s.email}
                  </span>
                ) : (
                  none('No email')
                ),
            },
            {
              key: 'bus', col: 'tag',
              header: 'Usual bus',
              className: 'sf-c-bus',
              cell: (s) => (s.role === 'conductor' ? (s.busCode ?? none('No usual bus')) : none('')),
            },
            {
              key: 'status', col: 'status',
              header: 'Status',
              className: 'sf-c-status',
              cell: (s) => (s.status === 'active' ? <Badge tone="success">Active</Badge> : <Badge tone="neutral">Disabled</Badge>),
            },
            {
              key: 'seen', col: 'date',
              header: 'Last sign-in',
              className: 'sf-c-seen',
              cell: (s) =>
                s.lastSignInAt ? (
                  <time className="sf-nowrap" dateTime={s.lastSignInAt.toISOString()}>
                    {formatIstDateTime(s.lastSignInAt, now)}
                  </time>
                ) : (
                  <span className="sf-muted">Never</span>
                ),
            },
            {
              key: 'edit', col: 'action',
              header: 'Actions',
              align: 'end',
              className: 'sf-c-edit',
              cell: (s) => (
                <Button href={`/admin/staff/${s.id}`} size="sm" variant="ghost">
                  Edit<span className="sr-only"> {s.name}</span>
                </Button>
              ),
            },
          ]}
        />
      </section>
    </div>
  );
}
