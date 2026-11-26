import { formatIstTime, formatRupees, formatTimeAgo } from '@/lib/format';
import type { AgentRank, CancellationsSummary, ChatsWaiting, PaymentsToCheck } from '@/lib/server/dashboards';
import DashCard, { PendingCard } from './DashCard';

/* Cards for figures from tables still being built (payments, cancellations, agents, chats). Each
   takes its data as a prop from its own loader in lib/server/dashboards.ts (TODO(step6-8)); while
   that loader returns null the card says what will show, never a made-up number. */

export function PaymentsCard({ data, href }: { data: PaymentsToCheck | null; href?: string }) {
  if (!data) {
    return (
      <PendingCard id="dsh-pay" title="Payments to check">
        UPI payments that customers mark as paid wait here for a check, oldest first, once payments are switched on.
      </PendingCard>
    );
  }
  return (
    <DashCard id="dsh-pay" title="Payments to check" meta={`${data.count} waiting`} link={href ? { href, label: 'Check payments' } : null}>
      {data.items.length === 0 ? (
        <p className="dsh-pending">Nothing to check.</p>
      ) : (
        <ul className="dsh-rows">
          {data.items.map((p) => (
            <li key={p.id} className="dsh-row dsh-row--pay">
              <span className="dsh-row__what">
                <span className="dsh-row__title dsh-row__code">{p.code}</span>
                <span className="dsh-row__sub">Marked paid at {formatIstTime(p.at)}</span>
              </span>
              <span className="dsh-row__amount">{formatRupees(p.amountPaise)}</span>
            </li>
          ))}
        </ul>
      )}
    </DashCard>
  );
}

export function CancellationsCard({ data }: { data: CancellationsSummary | null }) {
  if (!data) {
    return (
      <PendingCard id="dsh-cancel" title="Cancellations">
        Cancelled tickets and refunds of the last 7 days show here once cancellations are switched on.
      </PendingCard>
    );
  }
  return (
    <DashCard id="dsh-cancel" title="Cancellations" meta="Last 7 days">
      <dl className="dsh-pair">
        <div>
          <dt>Tickets cancelled</dt>
          <dd>{data.week.toLocaleString('en-IN')}</dd>
        </div>
        <div>
          <dt>Refunded</dt>
          <dd>{formatRupees(data.refundsPaise)}</dd>
        </div>
      </dl>
    </DashCard>
  );
}

export function AgentRankCard({ data }: { data: AgentRank[] | null }) {
  if (!data) {
    return (
      <PendingCard id="dsh-agents" title="Agent ranking">
        Agents ranked by seats sold this month, with the commission owed, once agents start booking.
      </PendingCard>
    );
  }
  return (
    <DashCard id="dsh-agents" title="Agent ranking" meta="This month">
      {data.length === 0 ? (
        <p className="dsh-pending">No agent sales this month yet.</p>
      ) : (
        <ol className="dsh-rows">
          {data.slice(0, 5).map((a, i) => (
            <li key={a.agentId} className="dsh-row">
              <span className="dsh-row__when">
                <span className="dsh-row__time">{i + 1}</span>
              </span>
              <span className="dsh-row__what">
                <span className="dsh-row__title">{a.name}</span>
                <span className="dsh-row__sub">
                  {a.bookings} bookings, {formatRupees(a.takingsPaise)}, commission {formatRupees(a.commissionPaise)}
                </span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </DashCard>
  );
}

/** `base` ("/team"): the card links to that area's Chats list, and each row to its enquiry. */
export function ChatsCard({ data, now, base }: { data: ChatsWaiting | null; now: Date; base?: string }) {
  if (!data) {
    return (
      <PendingCard id="dsh-chats" title="Chats waiting">
        Customers’ messages waiting for a reply show here, oldest first, once chat is switched on.
      </PendingCard>
    );
  }
  return (
    <DashCard id="dsh-chats" title="Chats waiting" meta={`${data.count} waiting`} link={base ? { href: `${base}/chats`, label: 'All chats' } : null}>
      {data.items.length === 0 ? (
        <p className="dsh-pending">Every chat has a reply.</p>
      ) : (
        <ul className="dsh-rows">
          {data.items.map((c) => {
            const what = (
              <span className="dsh-row__what">
                <span className="dsh-row__title">{c.customer}</span>
                <span className="dsh-row__sub">
                  {c.preview} ({formatTimeAgo(c.lastAt, now)})
                </span>
              </span>
            );
            return (
              <li key={c.id}>
                {base ? (
                  <a className="dsh-row" href={`${base}/queue/${c.id}#chat`}>
                    {what}
                  </a>
                ) : (
                  <div className="dsh-row">{what}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </DashCard>
  );
}
