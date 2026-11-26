import type { Metadata } from 'next';
import AccountShell from '@/components/booking/AccountShell';
import { BackIcon } from '@/components/auth/icons';
import { ArrowIcon, ChatIcon, UserIcon } from '@/components/booking/icons';
import { StageChip } from '@/components/booking/StageChip';
import ChatPanel from '@/components/chat/ChatPanel';
import { formatIstDate, formatIstTime, istDateKey } from '@/lib/format';
import { customerThreads, type CustomerThread } from '@/lib/server/customer';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = {
  title: 'Chats · Bus Radio',
  robots: { index: false },
};

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const TEAM_CHAT = '/book?chat=team';

/** "Ravi, travel agent", "Ticket team", or who will pick it up. */
function whoOf(t: CustomerThread): string {
  if (t.handler?.kind === 'agent') return `${t.handler.firstName}, travel agent`;
  if (t.handler?.kind === 'team') return t.handler.firstName ? `${t.handler.firstName}, ticket team` : 'Ticket team';
  if (t.stage === 'cancelled' || t.stage === 'expired') return 'Closed';
  return t.route === 'team' ? 'Ticket team' : 'Waiting for an agent or our team';
}

/** A message time: "9:41 PM" today, else "Wed, 26 Nov". */
function when(at: Date, now: Date): string {
  return istDateKey(at) === istDateKey(now) ? formatIstTime(at) : formatIstDate(at);
}

/**
 * /account/chats: the customer's conversations like a messaging app. The list (latest first, with
 * the last message, its time and the unread count) beside the open conversation on wide screens;
 * on phones the list first, then one conversation full screen with a way back to the list.
 */
export default async function ChatsPage({ searchParams }: Props) {
  const me = await requireRole('customer');
  const sp = await searchParams;
  const now = new Date();
  const threads = await customerThreads(me, now);
  const asked = typeof sp.e === 'string' && /^\d{1,15}$/.test(sp.e) ? Number(sp.e) : null;
  const chosen = threads.find((t) => t.enquiryId === asked) ?? null;
  // a conversation opens only when picked, so a chat is never marked read unseen
  const shown = chosen;
  const unread = threads.reduce((n, t) => n + t.unread, 0);

  return (
    <AccountShell
      me={me}
      here="/account/chats"
      title="Chats"
      sub={
        unread
          ? `${unread} unread ${unread === 1 ? 'message' : 'messages'}. Our ticket team and your agent answer here.`
          : 'Our ticket team and your agent answer here, one chat for each enquiry.'
      }
      actions={
        <a className="bk-btn bk-btn--cream" href={TEAM_CHAT}>
          <ChatIcon />
          Chat with our ticket team
        </a>
      }
      wide
      className="bk--chats"
    >
      {threads.length === 0 ? (
        <div className="bk-emptyp">
          <span className="bk-emptyp__icon" aria-hidden="true">
            <ChatIcon />
          </span>
          <h2 className="bk-emptyp__title">No chats yet</h2>
          <p className="bk-emptyp__text">
            Every enquiry comes with its own chat with the person handling it. To talk to our ticket team, pick your bus and seats, then press Chat with our ticket team on the last
            step.
          </p>
          <a className="bk-btn" href={TEAM_CHAT}>
            Chat with our ticket team
          </a>
        </div>
      ) : (
        <>
          {chosen && sp.sent === '1' ? (
            <p className="bk-chats__sent" role="status">
              <strong>Sent to our ticket team.</strong> They reply here and call you on your number. Your seat choice is a preference: final seat numbers are confirmed by our team
              or the conductor.
            </p>
          ) : null}
          <div className="bk-chats" data-open={chosen ? 'thread' : 'list'}>
            <nav className="bk-chats__list" aria-label="Your chats">
              <ul>
                {threads.map((t) => (
                  <li key={t.enquiryId}>
                    <a
                      className="bk-thr"
                      href={`/account/chats?e=${t.enquiryId}`}
                      aria-current={shown?.enquiryId === t.enquiryId ? 'true' : undefined}
                      data-unread={t.unread > 0 || undefined}
                    >
                      <span className="bk-thr__avatar" data-kind={t.handler?.kind ?? (t.route === 'team' ? 'team' : 'none')} aria-hidden="true">
                        {t.handler?.kind === 'agent' ? t.handler.firstName.charAt(0).toUpperCase() : t.handler || t.route === 'team' ? 'BR' : <UserIcon />}
                      </span>
                      <span className="bk-thr__main">
                        <span className="bk-thr__top">
                          <span className="bk-thr__route">
                            {t.fromCity} to {t.toCity}
                          </span>
                          {t.last ? (
                            <time className="bk-thr__time" dateTime={t.last.at.toISOString()}>
                              {when(t.last.at, now)}
                            </time>
                          ) : null}
                        </span>
                        <span className="bk-thr__who">
                          {whoOf(t)}, {formatIstDate(t.boardAt)}
                        </span>
                        <span className="bk-thr__bottom">
                          <span className="bk-thr__last">{t.last ? `${t.last.mine ? 'You: ' : ''}${t.last.text}` : 'No messages yet. Say hello.'}</span>
                          {t.unread > 0 ? (
                            <span className="bk-badge">
                              {t.unread}
                              <span className="bk-visually-hidden"> unread</span>
                            </span>
                          ) : null}
                        </span>
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </nav>

            {shown ? (
              <section className="bk-chats__pane" aria-labelledby="bk-conv-title">
                <header className="bk-conv">
                  <a className="bk-conv__back" href="/account/chats">
                    <BackIcon />
                    <span className="bk-visually-hidden">Back to </span>All chats
                  </a>
                  <div className="bk-conv__text">
                    <h2 className="bk-conv__title" id="bk-conv-title">
                      {shown.fromCity} to {shown.toCity}
                    </h2>
                    <p className="bk-conv__sub">
                      {whoOf(shown)}. Boards {formatIstDate(shown.boardAt)}, {formatIstTime(shown.boardAt)}.
                    </p>
                  </div>
                  <div className="bk-conv__acts">
                    <StageChip stage={shown.stage} />
                    <a className="bk-conv__track" href={`/account/enquiries/${shown.enquiryId}`}>
                      Track enquiry
                      <ArrowIcon />
                    </a>
                  </div>
                </header>
                <div className="bk-conv__chat">
                  <ChatPanel key={shown.enquiryId} enquiryId={shown.enquiryId} thread="customer" />
                </div>
              </section>
            ) : (
              <div className="bk-chats__pane bk-chats__pick">
                <span className="bk-emptyp__icon" aria-hidden="true">
                  <ChatIcon />
                </span>
                <p className="bk-chats__pick-t">Pick a chat to open it</p>
                <p className="bk-chats__pick-x">Each enquiry has its own chat with the person handling it.</p>
              </div>
            )}
          </div>
        </>
      )}
    </AccountShell>
  );
}
