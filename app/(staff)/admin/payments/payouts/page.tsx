import type { Metadata } from 'next';
import { AgentIcon, PhoneIcon } from '@/components/icons';
import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import PayoutForm from '@/components/staff/commission/PayoutForm';
import MoneyTabs from '@/components/staff/pay/MoneyTabs';
import { formatPaise } from '@/lib/domain/upi';
import { formatIstDate, formatPhone } from '@/lib/format';
import { agentLedgers, unpaidEntries } from '@/lib/server/commission';
import { requireRole } from '@/lib/server/guard';
import '@/styles/staff/payments.css';

export const metadata: Metadata = { title: 'Agent commission · Bus Radio admin' };

/* Every agent with commission, most owed first: what is waiting and what was paid. Pay out records
   one payment for all their unpaid entries, net. */
export default async function PayoutsPage() {
  await requireRole('admin');
  const ledgers = await agentLedgers();
  const owed = ledgers.filter((l) => l.entries > 0);
  const entries = new Map(await Promise.all(owed.map(async (l) => [l.agentId, await unpaidEntries(l.agentId)] as const)));
  const total = ledgers.reduce((s, l) => s + Math.max(0, l.pendingPaise), 0);

  return (
    <div className="sf-page py-page">
      <PageHeader title="Agent commission" description={ledgers.length ? `${formatPaise(total)} waiting to be paid to agents.` : 'What agents earn on the bookings they send, and paying them.'} />
      <MoneyTabs current="/admin/payments/payouts" />
      {ledgers.length === 0 ? (
        <section className="st-panel" aria-label="Agents">
          <EmptyState icon={AgentIcon} title="No commission yet">
            When a booking an agent referred is paid for, their commission shows here, ready to pay out.
          </EmptyState>
        </section>
      ) : (
        <section className="st-panel" aria-labelledby="py-agents">
          <div className="st-panel__head">
            <h2 className="st-panel__title" id="py-agents">
              Agents
            </h2>
          </div>
          <ul className="py-agents">
            {ledgers.map((l) => (
              <li key={l.agentId} className="py-agent">
                <div className="py-agent__row">
                  <div>
                    <p className="py-agent__name">{l.name}</p>
                    <p className="py-muted">
                      {l.phone ? (
                        <a className="dk-tel" href={`tel:${l.phone}`}>
                          <PhoneIcon />
                          <span>{formatPhone(l.phone)}</span>
                        </a>
                      ) : null}
                      {' '}
                      {formatPaise(l.paidPaise)} paid so far{l.lastPayoutAt ? `, last on ${formatIstDate(l.lastPayoutAt)}` : ''}
                    </p>
                  </div>
                  <p className="py-agent__due" aria-label={`${formatPaise(l.pendingPaise)} waiting`}>
                    {formatPaise(l.pendingPaise)}
                  </p>
                </div>
                <PayoutForm
                  agentId={l.agentId}
                  name={l.name}
                  entries={(entries.get(l.agentId) ?? []).map((e) => ({ id: e.id, at: e.at.toISOString(), code: e.code, kind: e.kind, amountPaise: e.amountPaise }))}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
