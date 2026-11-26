import type { Metadata } from 'next';
import { Suspense } from 'react';
import Badge from '@/components/staff/Badge';
import Button from '@/components/staff/Button';
import DataTable from '@/components/staff/DataTable';
import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import StaffSearch from '@/components/staff/StaffSearch';
import { AgentIcon, SearchIcon } from '@/components/icons';
import { bpsWords } from '@/lib/domain/queue';
import { formatIstDate, formatPhone, initials } from '@/lib/format';
import { agentCounts, listAgents, type AgentRow, type AgentStatus } from '@/lib/server/agents';
import { requireRole } from '@/lib/server/guard';
import { getSettings } from '@/lib/server/settings';
import '@/styles/staff/agents.css';

export const metadata: Metadata = { title: 'Agents · Bus Radio admin' };

const TABS: { status: AgentStatus; label: string }[] = [
  { status: 'pending', label: 'Waiting' },
  { status: 'active', label: 'Active' },
  { status: 'disabled', label: 'Switched off' },
];

const isStatus = (v: unknown): v is AgentStatus => v === 'pending' || v === 'active' || v === 'disabled';
const telOf = (phone: string) => (/^\d{10}$/.test(phone) ? `tel:+91${phone}` : `tel:${phone}`);

const EMPTY: Record<AgentStatus, { title: string; text: string }> = {
  pending: {
    title: 'Nobody is waiting',
    text: 'Travel agents who join at /signup/agent wait here. Call each one, check the number, then approve them on their page.',
  },
  active: { title: 'No active agents yet', text: 'Approved agents show here. They get the enquiries for their city before the ticket team does.' },
  disabled: { title: 'Nobody is switched off', text: 'An agent you switch off is signed out and stops getting enquiries. Switch them back on from their page.' },
};

const STATUS_BADGE: Record<AgentStatus, React.ReactNode> = {
  pending: <Badge tone="warning">Waiting</Badge>,
  active: <Badge tone="success">Active</Badge>,
  disabled: <Badge tone="neutral">Switched off</Badge>,
};

/** Travel agents: the ones waiting for approval first (with tap-to-call), then active, then switched off. */
export default async function AgentsPage({ searchParams }: { searchParams: Promise<{ status?: string | string[]; q?: string | string[] }> }) {
  await requireRole('admin');
  const sp = await searchParams;
  const counts = await agentCounts();
  const status: AgentStatus = isStatus(sp.status) ? sp.status : counts.pending > 0 || counts.active === 0 ? 'pending' : 'active';
  const q = (typeof sp.q === 'string' ? sp.q : '').trim().slice(0, 100);
  const [rows, settings] = await Promise.all([listAgents({ status, q }), getSettings()]);
  const rate = settings.agentCommissionBps;

  const href = (s: AgentStatus) => {
    const p = new URLSearchParams({ status: s });
    if (q) p.set('q', q);
    return `/admin/agents?${p.toString()}`;
  };

  const empty = q ? (
    <EmptyState icon={SearchIcon} title={`No agent matches “${q}”`} action={<Button href={`/admin/agents?status=${status}`}>Clear search</Button>}>
      Search by name, phone, city or shop name.
    </EmptyState>
  ) : (
    <EmptyState icon={AgentIcon} title={EMPTY[status].title}>
      {EMPTY[status].text}
    </EmptyState>
  );

  return (
    <div className="sf-page">
      <PageHeader
        title="Agents"
        description={
          rate > 0
            ? `Travel agents who get enquiries for their city. Default commission ${bpsWords(rate)}.`
            : 'Travel agents who get enquiries for their city. Default commission not set: change it in Settings.'
        }
        actions={<Button href="/admin/settings#set-agents">Commission and routing</Button>}
      />

      <div className="sf-toolbar">
        <nav className="sf-chips" aria-label="Show">
          {TABS.map((t) => (
            <a key={t.status} className="sf-chip" href={href(t.status)} aria-current={t.status === status ? 'page' : undefined}>
              {t.label}
              <span className="sf-chip__count">{counts[t.status]}</span>
            </a>
          ))}
        </nav>
        <Suspense fallback={<div className="sf-search" />}>
          <StaffSearch status={status} label="Search agents" placeholder="Name, phone or city" />
        </Suspense>
      </div>

      <section className="st-panel sf-list" aria-label="Agents">
        <p className="sr-only" role="status">{`${rows.length} ${rows.length === 1 ? 'agent' : 'agents'} shown`}</p>
        <DataTable<AgentRow>
          caption="Travel agents"
          className="sf-table"
          rows={rows}
          rowKey={(a) => a.id}
          rowHref={(a) => `/admin/agents/${a.id}`}
          empty={empty}
          columns={[
            {
              key: 'name',
              header: 'Name',
              primary: true,
              className: 'sf-c-name',
              cell: (a) => (
                <span className={`sf-person${a.status === 'disabled' ? ' is-off' : ''}`}>
                  <span className="sf-person__avatar" aria-hidden="true">
                    {initials(a.name)}
                  </span>
                  <a className="sf-person__name" href={`/admin/agents/${a.id}`}>
                    {a.name}
                    {a.businessName ? <span className="sf-none">, {a.businessName}</span> : null}
                  </a>
                </span>
              ),
            },
            { key: 'city', col: 'tag', header: 'City', cell: (a) => a.city },
            {
              key: 'phone',
              col: 'phone',
              header: 'Mobile',
              className: 'sf-c-phone',
              cell: (a) => (
                <a className="sf-nowrap" href={telOf(a.phone)}>
                  {formatPhone(a.phone)}
                </a>
              ),
            },
            {
              key: 'rate',
              col: 'num',
              header: 'Commission',
              cell: (a) => (a.commissionBps === null ? <span className="sf-none">Default</span> : bpsWords(a.commissionBps)),
            },
            { key: 'referred', col: 'num', header: 'Referred', align: 'end', cell: (a) => a.referred },
            { key: 'joined', col: 'date', header: 'Joined', cell: (a) => <span className="sf-nowrap">{formatIstDate(a.createdAt)}</span> },
            { key: 'status', col: 'status', header: 'Status', className: 'sf-c-status', cell: (a) => STATUS_BADGE[a.status] },
            {
              key: 'open',
              col: 'action',
              header: 'Actions',
              align: 'end',
              className: 'sf-c-edit',
              cell: (a) => (
                <Button href={`/admin/agents/${a.id}`} size="sm" variant={a.status === 'pending' ? 'primary' : 'ghost'}>
                  {a.status === 'pending' ? 'Review' : 'Open'}
                  <span className="sr-only"> {a.name}</span>
                </Button>
              ),
            },
          ]}
        />
      </section>
    </div>
  );
}
