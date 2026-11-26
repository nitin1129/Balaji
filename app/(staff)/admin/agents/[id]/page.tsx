import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Badge from '@/components/staff/Badge';
import { InfoCard, InfoRows, ProfileBody, ProfileHero, Timeline, type Stat } from '@/components/staff/Profile';
import { AgentAccessPanel, ApprovePanel, CommissionRatePanel } from '@/components/staff/agents/AgentPanels';
import { CalendarIcon, PhoneIcon, PinIcon, TicketIcon, WalletIcon } from '@/components/icons';
import { bpsWords } from '@/lib/domain/queue';
import { formatIstDate, formatIstDateTime, formatPhone, initials } from '@/lib/format';
import CommissionCard from '@/components/staff/agents/CommissionCard';
import { getAgent } from '@/lib/server/agents';
import { requireRole } from '@/lib/server/guard';
import { activityFor } from '@/lib/server/overview';
import { getSettings } from '@/lib/server/settings';
import '@/styles/staff/agents.css';

export const metadata: Metadata = { title: 'Agent · Bus Radio admin' };

const telOf = (phone: string) => (/^\d{10}$/.test(phone) ? `tel:+91${phone}` : `tel:${phone}`);

/**
 * One travel agent: who they are and how to reach them, then (waiting) the approval with its
 * "I called" tick, or (approved) switching them off or on; their commission rate; what has happened.
 */
export default async function AgentPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole('admin');
  const { id } = await params;
  const agentId = /^\d{1,15}$/.test(id) ? Number(id) : 0;
  const [agent, settings] = await Promise.all([getAgent(agentId), getSettings()]);
  if (!agent) notFound();
  const now = new Date();
  const activity = await activityFor('user', agent.id, 20, undefined, { exclude: ['sign_in'] });
  const rate = agent.commissionBps ?? settings.agentCommissionBps;
  const phone = formatPhone(agent.phone);

  const stats: Stat[] = [
    { label: 'City', icon: PinIcon, value: agent.city },
    { label: 'Tickets referred', icon: TicketIcon, value: String(agent.referred) },
    { label: 'Commission', icon: WalletIcon, value: agent.commissionBps === null ? `${bpsWords(rate)} (default)` : bpsWords(rate) },
    { label: 'Joined', icon: CalendarIcon, value: formatIstDate(agent.createdAt) },
  ];

  return (
    <div className="sf-page pf-page">
      <ProfileHero
        title={agent.name}
        media={
          <span className="pf-avatar" aria-hidden="true">
            {initials(agent.name)}
          </span>
        }
        badges={
          <>
            <Badge tone="plain">Agent</Badge>
            {agent.status === 'pending' ? <Badge tone="warning">Waiting for approval</Badge> : agent.status === 'active' ? <Badge tone="success">Active</Badge> : <Badge tone="neutral">Switched off</Badge>}
            {agent.verifiedByCall ? <Badge tone="info">Number checked by call</Badge> : null}
          </>
        }
        meta={agent.businessName ? `${agent.businessName}, ${agent.city}` : agent.city}
        actions={
          <a className="ag-tel" href={telOf(agent.phone)}>
            <PhoneIcon />
            Call {phone}
          </a>
        }
        stats={stats}
      />

      <ProfileBody
        main={
          <>
            <InfoCard id="ag-card-details" icon={PhoneIcon} title="Details" meta="As they gave them when they joined.">
              <InfoRows
                rows={[
                  { label: 'Name', value: agent.name },
                  { label: 'Mobile', value: <a href={telOf(agent.phone)}>{phone}</a> },
                  { label: 'Email', value: agent.email ?? 'Not given', blank: !agent.email },
                  { label: 'City', value: agent.city },
                  { label: 'Shop or business', value: agent.businessName ?? 'Not given', blank: !agent.businessName },
                  { label: 'Address', value: agent.address ?? 'Not given', blank: !agent.address, wide: true },
                  {
                    label: 'Approved',
                    value: agent.approvedAt ? `${formatIstDateTime(agent.approvedAt, now)}${agent.approvedBy ? ` by ${agent.approvedBy}` : ''}` : 'Not yet',
                    blank: !agent.approvedAt,
                  },
                ]}
              />
            </InfoCard>
            {agent.status === 'pending' ? (
              <ApprovePanel agent={{ id: agent.id, name: agent.name, phone }} />
            ) : (
              <AgentAccessPanel agent={{ id: agent.id, name: agent.name, status: agent.status }} />
            )}
            <CommissionRatePanel agent={{ id: agent.id, commissionBps: agent.commissionBps }} defaultBps={settings.agentCommissionBps} />
            <CommissionCard agentId={agent.id} name={agent.name} />
          </>
        }
        side={<Timeline entries={activity} now={now} />}
      />
    </div>
  );
}
