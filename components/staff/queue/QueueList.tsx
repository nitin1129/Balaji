import { InboxIcon } from '@/components/icons';
import { formatIstDate, formatIstTime } from '@/lib/format';
import type { SessionUser } from '@/lib/roles';
import type { QueueItem } from '@/lib/server/enquiry-queue';
import Badge from '../Badge';
import Button from '../Button';
import EmptyState from '../EmptyState';
import ClaimButton from './ClaimButton';

/* The Enquiries queue: every open enquiry, the ones boarding today or tomorrow first and flagged.
   Each row: when the customer boards, from where to where, the seats asked for, who asked and how
   long they have waited, where it stands and who has it, and the one thing to do next (pick it up,
   or open it). */

const STAGE: Record<string, { label: string; tone: 'neutral' | 'info' | 'warning' | 'success' }> = {
  sent: { label: 'New', tone: 'warning' },
  claimed: { label: 'Picked up', tone: 'info' },
  seats_held: { label: 'Seats held', tone: 'info' },
  payment_check: { label: 'Payment check', tone: 'info' },
  ticketed: { label: 'Ticketed', tone: 'success' },
};

/** "Waiting 18 min", "Waiting 3 h", "Waiting 2 days". */
export function waitingWords(since: Date, now: Date): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - since.getTime()) / 60_000));
  if (minutes < 1) return 'Just sent';
  if (minutes < 60) return `Waiting ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `Waiting ${hours} h`;
  return `Waiting ${Math.floor(hours / 24)} days`;
}

export default function QueueList({ items, me, base, now }: { items: QueueItem[]; me: SessionUser; base: string; now: Date }) {
  if (items.length === 0) {
    return (
      <EmptyState icon={InboxIcon} title="No enquiries waiting">
        Customers’ enquiries show here as they come in, the ones boarding soonest first.
      </EmptyState>
    );
  }
  return (
    <ul className="qu-list">
      {items.map((q) => {
        const stage = STAGE[q.status] ?? { label: q.status, tone: 'neutral' as const };
        const mine = q.claimedBy?.id === me.id;
        // still in the agents' window (admin sees these; nobody on the team can pick them up yet)
        const withAgents = !q.claimedBy && q.side === 'agents';
        const label = `${q.customerName}, ${q.fromCity} to ${q.toCity}`;
        return (
          <li key={q.id} className="qu-row" data-urgent={q.urgent || undefined}>
            <div className="qu-when">
              <span className="qu-when__time">{formatIstTime(q.boardAt)}</span>
              <span className="qu-when__date">{formatIstDate(q.boardAt)}</span>
              {q.urgent ? <Badge tone="danger">Soon</Badge> : null}
            </div>
            <div className="qu-what">
              <a className="qu-what__route" href={`${base}/queue/${q.id}`}>
                {q.fromCity} to {q.toCity}
              </a>
              <span className="qu-what__who">
                {q.customerName}, {q.passengers === 1 ? '1 passenger' : `${q.passengers} passengers`}
              </span>
              <span className="qu-seats" aria-label={`Seats ${q.seats.join(', ')}`}>
                {q.seats.map((s) => (
                  <span key={s} className="qu-seat" aria-hidden="true">
                    {s}
                  </span>
                ))}
              </span>
            </div>
            <div className="qu-state">
              <Badge tone={stage.tone}>{stage.label}</Badge>
              {q.handler?.role === 'agent' ? <Badge tone="plain">Agent</Badge> : null}
              <span className="qu-state__by">
                {q.claimedBy
                  ? mine
                    ? 'You have it'
                    : `${q.handler?.role === 'agent' ? 'Agent ' : ''}${q.claimedBy.name} has it`
                  : withAgents
                    ? `With agents until ${formatIstTime(q.teamAt)}`
                    : waitingWords(q.createdAt, now)}
              </span>
            </div>
            <div className="qu-go">
              {q.claimedBy || (withAgents && me.role !== 'admin') ? (
                <Button size="sm" variant={mine ? 'secondary' : 'ghost'} href={`${base}/queue/${q.id}`}>
                  Open<span className="sr-only">, {label}</span>
                </Button>
              ) : (
                <ClaimButton id={q.id} label={label} />
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
