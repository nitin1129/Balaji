import '@/styles/chat.css';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ChatIcon } from '@/components/chat/icons';
import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import { formatIstDate, formatIstDateTime, formatIstTime } from '@/lib/format';
import { conductorThreads } from '@/lib/server/chat';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Chats · Bus Radio conductor' };

/** /conductor/chats: the agents' chats about seats on this conductor's trips (per enquiry, or about the whole trip), latest first. */
export default async function ConductorChats() {
  const me = await requireRole('conductor');
  const threads = await conductorThreads(me);
  const now = new Date();
  return (
    <>
      <PageHeader title="Chats" description="Agents ask here about seats on your trips, and forward their customers’ payment screenshots." />
      {threads.length === 0 ? (
        <EmptyState icon={ChatIcon} title="No chats yet">
          When an agent writes to you about one of your trips, the chat shows here.
        </EmptyState>
      ) : (
        <ul className="ch-threads">
          {threads.map((t) => (
            <li key={t.threadId}>
              <Link className="ch-thread" href={`/conductor/chats/${t.threadId}`}>
                <span className="ch-thread__what">
                  <span className="ch-thread__title">
                    {t.agent}, {t.fromCity} to {t.toCity}
                  </span>
                  <span className="ch-thread__sub">
                    {t.kind === 'trip' ? 'About your trip: ' : ''}
                    {t.routeName}, {formatIstDate(t.departAt)} {formatIstTime(t.departAt)}
                    {t.lastAt ? `. Last message ${formatIstDateTime(t.lastAt, now)}` : ''}
                  </span>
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
    </>
  );
}
