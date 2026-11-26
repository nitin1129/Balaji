import '@/styles/chat.css';
import '@/styles/staff/workspace.css';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ChatIcon } from '@/components/chat/icons';
import Badge from '@/components/staff/Badge';
import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import { formatIstDate, formatIstTime, formatTimeAgo } from '@/lib/format';
import { requireRole } from '@/lib/server/guard';
import { sweepFirst } from '@/lib/server/sweep';
import { teamThreads } from '@/lib/server/team-workspace';

export const metadata: Metadata = { title: 'Chats · Bus Radio ticket team' };

/** /team/chats: the customer chats on open enquiries the team answers, unread and waiting first. Each opens its enquiry. */
export default async function TeamChats() {
  const me = await requireRole('team');
  const now = new Date();
  await sweepFirst(now);
  const threads = await teamThreads(me, now);
  const waiting = threads.filter((t) => t.waiting).length;
  return (
    <div className="sf-page tw-chats">
      <PageHeader
        title="Chats"
        description={
          threads.length === 0
            ? 'Customers write here from their enquiry page. Open a chat to answer it beside the seat map.'
            : `${threads.length} open, ${waiting} waiting for a reply. Open one to answer it beside the seat map.`
        }
      />
      {threads.length === 0 ? (
        <section className="st-panel">
          <EmptyState icon={ChatIcon} title="No open chats">
            When a customer writes about an enquiry you picked up, or one nobody has picked up yet, the chat shows here.
          </EmptyState>
        </section>
      ) : (
        <ul className="ch-threads">
          {threads.map((t) => (
            <li key={t.threadId}>
              <Link className="ch-thread" href={`/team/queue/${t.enquiryId}#chat`}>
                <span className="ch-thread__what">
                  <span className="ch-thread__title">
                    {t.customer}, {t.fromCity} to {t.toCity}
                  </span>
                  <span className="tw-thread__preview">{t.preview}</span>
                  <span className="ch-thread__sub">
                    Boards {formatIstDate(t.boardAt)} at {formatIstTime(t.boardAt)}. Last message {formatTimeAgo(t.lastAt, now)}.
                  </span>
                </span>
                <span className="tw-thread__tags">
                  {t.waiting ? <Badge tone="warning">Waiting for you</Badge> : null}
                  {!t.mine ? <Badge tone="neutral">Not picked up</Badge> : null}
                </span>
                {t.unread > 0 ? (
                  <span className="ch-thread__count">
                    {t.unread > 9 ? '9+' : t.unread}
                    <span className="sr-only"> unread</span>
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
