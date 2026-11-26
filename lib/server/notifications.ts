// Server only: never import this module from a client component.
import { and, asc, count, desc, eq, inArray, isNull, lte, ne } from 'drizzle-orm';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { alias } from 'drizzle-orm/mysql-core';
import { agentProfiles, enquiries, notifications, routes, seatRequests, stops, trips, users } from '@/lib/db/schema';
import { formatIstDate } from '@/lib/format';
import type { SessionUser } from '@/lib/roles';
import type { NavKey } from '@/components/staff/nav';
import { pendingAgentCount } from '@/lib/server/agents';
import { cancellationsWaitingCount } from '@/lib/server/cancellations';
import { unreadTotal } from '@/lib/server/chat';
import { queueCounts, sweepToTeam } from '@/lib/server/enquiry-queue';
import { proofsWaitingCount } from '@/lib/server/payments';
import { requestCount } from '@/lib/server/requests';

/* In-site notices (step 6 Task 4). One row per recipient, written when something happens (the team
   is small, so fanning out at write time is cheap). The bell shows the latest 20; nav badges are live
   counts, never read from here. Other areas call `notify` inside their own transaction, after the row
   the notice is about (lock order: chat and notification rows come last). */

export type NoticeKind =
  | 'enquiry_new'
  | 'enquiry_claimed'
  | 'enquiry_to_team'
  | 'request_new'
  | 'request_escalated'
  | 'agent_signup'
  | 'chat_message'
  | 'booking_referred'
  | 'payment_to_check'
  | 'cancellation_request';

export type Notice = { id: number; kind: NoticeKind; text: string; href: string; at: Date; read: boolean };

const isId = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
const MAX_TEXT = 200;
const MAX_HREF = 255;

/** A same-site path only ("/team/queue/12"); anything else becomes the person's home. */
function safeHref(href: string): string {
  return typeof href === 'string' && href.startsWith('/') && !href.startsWith('//') && !href.includes('\\') && href.length <= MAX_HREF ? href : '/';
}

const clip = (text: string) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text);

/**
 * Tell people something. `userIds`: those people; `roles`: everyone with that role. Only active
 * accounts are told (never a pending or switched-off one), and never the person who did it.
 * With `dedupe`, someone who already has the same unread notice (same kind and link) is not told again.
 */
export async function notify(
  to: { userIds: number[] } | { roles: ('team' | 'admin')[] },
  n: { kind: NoticeKind; text: string; href: string; actorId?: number; dedupe?: boolean },
  tx: DbOrTx = appDb,
): Promise<void> {
  const who =
    'userIds' in to
      ? (() => {
          const ids = [...new Set(to.userIds.filter(isId))];
          return ids.length ? inArray(users.id, ids) : null;
        })()
      : to.roles.length
        ? inArray(users.role, to.roles)
        : null;
  if (!who) return;
  const rows = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(who, eq(users.status, 'active'), isId(n.actorId) ? ne(users.id, n.actorId) : undefined));
  let ids = rows.map((r) => r.id);
  if (ids.length === 0) return;
  const href = safeHref(n.href);
  if (n.dedupe) {
    const have = await tx
      .select({ userId: notifications.userId })
      .from(notifications)
      .where(and(inArray(notifications.userId, ids), eq(notifications.kind, n.kind), eq(notifications.href, href), isNull(notifications.readAt)));
    const skip = new Set(have.map((h) => h.userId));
    ids = ids.filter((id) => !skip.has(id));
    if (ids.length === 0) return;
  }
  const text = clip(n.text.trim());
  await tx.insert(notifications).values(ids.map((userId) => ({ userId, kind: n.kind, text, href })));
}

/** The viewer's latest notices (20 by default), newest first, and how many are unread. Only their own. */
export async function listNotices(viewer: SessionUser, limit = 20, database: DbOrTx = appDb): Promise<{ items: Notice[]; unread: number }> {
  if (!isId(viewer?.id)) return { items: [], unread: 0 };
  const take = Math.min(Math.max(Math.trunc(limit) || 20, 1), 50);
  const [rows, [u]] = await Promise.all([
    database
      .select({ id: notifications.id, kind: notifications.kind, text: notifications.text, href: notifications.href, at: notifications.createdAt, readAt: notifications.readAt })
      .from(notifications)
      .where(eq(notifications.userId, viewer.id))
      .orderBy(desc(notifications.createdAt), desc(notifications.id))
      .limit(take),
    database
      .select({ n: count() })
      .from(notifications)
      .where(and(eq(notifications.userId, viewer.id), isNull(notifications.readAt))),
  ]);
  return {
    items: rows.map((r) => ({ id: r.id, kind: r.kind as NoticeKind, text: r.text, href: r.href, at: r.at, read: r.readAt !== null })),
    unread: Number(u?.n ?? 0),
  };
}

/** How many notices the viewer has not read. */
export async function unreadNotices(viewer: SessionUser, database: DbOrTx = appDb): Promise<number> {
  if (!isId(viewer?.id)) return 0;
  const [u] = await database
    .select({ n: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, viewer.id), isNull(notifications.readAt)));
  return Number(u?.n ?? 0);
}

/** Mark some of the viewer's notices (or all of them) read. Someone else's ids are ignored. */
export async function markNoticesRead(viewer: SessionUser, ids: number[] | 'all', database: DbOrTx = appDb, now: Date = new Date()): Promise<void> {
  if (!isId(viewer?.id)) return;
  if (ids !== 'all') {
    const list = [...new Set(ids.filter(isId))].slice(0, 200);
    if (list.length === 0) return;
    await database
      .update(notifications)
      .set({ readAt: now })
      .where(and(eq(notifications.userId, viewer.id), inArray(notifications.id, list), isNull(notifications.readAt)));
    return;
  }
  await database
    .update(notifications)
    .set({ readAt: now })
    .where(and(eq(notifications.userId, viewer.id), isNull(notifications.readAt)));
}

/**
 * The counts on the sidebar items, live (not from notices). Seat requests for everyone who decides
 * them; unread chat messages on the conductor's Chats, the agent's Home and the team's Enquiries.
 * The queue and agents waiting come from area A, payments to check from C, cancellations from D.
 */
export async function navBadges(viewer: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<Partial<Record<NavKey, number>>> {
  const out: Partial<Record<NavKey, number>> = {};
  const add = (key: NavKey, n: number) => {
    if (n > 0) out[key] = (out[key] ?? 0) + n;
  };
  switch (viewer?.role) {
    case 'admin': {
      const [requests, cancellations, queue, agents, proofs] = await Promise.all([
        requestCount(viewer, now, database),
        cancellationsWaitingCount(viewer, database),
        queueCounts(viewer, now, database),
        pendingAgentCount(database),
        proofsWaitingCount(viewer, database),
      ]);
      // admin checks payments on UPI & payments (/admin/payments is that item's own page)
      add('upi', proofs);
      add('requests', requests);
      add('cancellations', cancellations);
      add('queue', queue.queue);
      add('agents', agents);
      break;
    }
    case 'team': {
      const [requests, chats, cancellations, queue, proofs] = await Promise.all([
        requestCount(viewer, now, database),
        unreadTotal(viewer, database),
        cancellationsWaitingCount(viewer, database),
        queueCounts(viewer, now, database),
        proofsWaitingCount(viewer, database),
      ]);
      add('payments', proofs);
      // escalated ones only: the conductor answers the rest
      add('requests', requests);
      add('queue', queue.queue);
      add('chats', chats);
      add('cancellations', cancellations);
      break;
    }
    case 'conductor': {
      const [requests, chats, proofs] = await Promise.all([requestCount(viewer, now, database), unreadTotal(viewer, database), proofsWaitingCount(viewer, database)]);
      add('requests', requests);
      add('chats', chats);
      add('payments', proofs);
      break;
    }
    case 'agent': {
      // every chat the agent is in counts on Chats (its list holds them all); new enquiries on Home
      const [chats, queue] = await Promise.all([unreadTotal(viewer, database), queueCounts(viewer, now, database)]);
      add('home', queue.agentNew);
      add('chats', chats);
      break;
    }
    default:
      break;
  }
  return out;
}

/**
 * Notices the clock sends, each once: enquiries whose agents' window ran out move to the team queue
 * (A's sweepToTeam stamps notified_team_at under a row lock), and a seat request that has escalated
 * to admin and the team (stamped in seat_requests.notified_at with a guarded update, so two sweeps at
 * once send it once). Called by the page sweep and the cron sweep.
 */
export async function sweepNotices(now: Date, tx: DbOrTx = appDb): Promise<number> {
  const moved = await tx.transaction(async (inner) => {
    const due = await sweepToTeam(now, inner);
    if (due.length > 3) {
      const text = `${due.length} enquiries had no agent in time and are now in the team queue.`;
      await notify({ roles: ['team'] }, { kind: 'enquiry_to_team', text, href: '/team/queue' }, inner);
      await notify({ roles: ['admin'] }, { kind: 'enquiry_to_team', text, href: '/admin/queue' }, inner);
    } else {
      for (const d of due) {
        const text = `No agent picked up ${await enquiryLine(d.enquiryId, inner)}. It is in the team queue now.`;
        await notify({ roles: ['team'] }, { kind: 'enquiry_to_team', text, href: `/team/queue/${d.enquiryId}` }, inner);
        await notify({ roles: ['admin'] }, { kind: 'enquiry_to_team', text, href: `/admin/queue/${d.enquiryId}` }, inner);
      }
    }
    return due.length;
  });
  return moved + (await escalations(now, tx));
}

async function escalations(now: Date, tx: DbOrTx): Promise<number> {
  const due = await tx
    .select({ id: seatRequests.id, routeName: routes.name })
    .from(seatRequests)
    .innerJoin(trips, eq(trips.id, seatRequests.tripId))
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .where(and(eq(seatRequests.status, 'pending'), lte(seatRequests.escalatesAt, now), isNull(seatRequests.notifiedAt)))
    .orderBy(asc(seatRequests.escalatesAt))
    .limit(50);
  let sent = 0;
  for (const r of due) {
    const [res] = await tx
      .update(seatRequests)
      .set({ notifiedAt: now })
      .where(and(eq(seatRequests.id, r.id), isNull(seatRequests.notifiedAt), eq(seatRequests.status, 'pending')));
    if (!res || (res as { affectedRows?: number }).affectedRows !== 1) continue;
    const text = `The conductor has not answered a seat request on ${r.routeName}. You can decide it now.`;
    await notify({ roles: ['team'] }, { kind: 'request_escalated', text, href: '/team/requests' }, tx);
    await notify({ roles: ['admin'] }, { kind: 'request_escalated', text, href: '/admin/requests' }, tx);
    sent += 1;
  }
  return sent;
}

/** A same-site path for a person of this role to open an enquiry's chat. */
export function chatHref(role: SessionUser['role'], enquiryId: number, threadId: number): string {
  switch (role) {
    case 'customer':
      return `/account/enquiries/${enquiryId}`;
    case 'agent':
      return `/agent/enquiries/${enquiryId}`;
    case 'conductor':
      return `/conductor/chats/${threadId}`;
    case 'team':
      return `/team/queue/${enquiryId}`;
    case 'admin':
      return `/admin/queue/${enquiryId}`;
    default:
      return '/';
  }
}

/* ---------- notices other areas send, one line at each call site ---------- */

const fromStop = alias(stops, 'notice_from_stop');
const toStop = alias(stops, 'notice_to_stop');

/** "Chennai to Madurai on Wed, 10 Mar": how a notice names an enquiry. */
async function enquiryLine(enquiryId: number, tx: DbOrTx): Promise<string> {
  const [e] = await tx
    .select({ from: fromStop.city, to: toStop.city, departAt: trips.departAt, minutes: fromStop.minutesFromStart })
    .from(enquiries)
    .innerJoin(trips, eq(trips.id, enquiries.tripId))
    .innerJoin(fromStop, and(eq(fromStop.routeId, trips.routeId), eq(fromStop.seq, enquiries.fromSeq)))
    .innerJoin(toStop, and(eq(toStop.routeId, trips.routeId), eq(toStop.seq, enquiries.toSeq)))
    .where(eq(enquiries.id, enquiryId))
    .limit(1);
  if (!e) return 'an enquiry';
  return `${e.from} to ${e.to} on ${formatIstDate(new Date(e.departAt.getTime() + e.minutes * 60_000))}`;
}

/** A new enquiry (createEnquiry): the agents of its cities, or the team and admin when it went straight to them. */
export async function noticeNewEnquiry(enquiryId: number, routing: { route: 'agents' | 'team'; agentIds: number[] }, tx: DbOrTx): Promise<void> {
  const text = `New enquiry: ${await enquiryLine(enquiryId, tx)}.`;
  if (routing.route === 'agents' && routing.agentIds.length > 0) {
    await notify({ userIds: routing.agentIds }, { kind: 'enquiry_new', text, href: `/agent/enquiries/${enquiryId}` }, tx);
    return;
  }
  await notify({ roles: ['team'] }, { kind: 'enquiry_new', text, href: `/team/queue/${enquiryId}` }, tx);
  await notify({ roles: ['admin'] }, { kind: 'enquiry_new', text, href: `/admin/queue/${enquiryId}` }, tx);
}

/** Someone picked up an enquiry (claimEnquiry): its customer is told who. */
export async function noticeClaimed(enquiryId: number, actor: SessionUser, tx: DbOrTx): Promise<void> {
  const [e] = await tx.select({ customerId: enquiries.customerId }).from(enquiries).where(eq(enquiries.id, enquiryId)).limit(1);
  if (!e) return;
  const who = actor.role === 'agent' ? `${actor.name}, a travel agent,` : 'Our ticket team';
  await notify(
    { userIds: [e.customerId] },
    { kind: 'enquiry_claimed', text: `${who} picked up your enquiry for ${await enquiryLine(enquiryId, tx)}.`, href: `/account/enquiries/${enquiryId}`, actorId: actor.id },
    tx,
  );
}

/** A travel agent signed up (signUpAgent): the admins, to call and approve them. */
export async function noticeAgentSignup(agentId: number, tx: DbOrTx): Promise<void> {
  const [a] = await tx
    .select({ name: users.name, city: agentProfiles.city })
    .from(users)
    .leftJoin(agentProfiles, eq(agentProfiles.userId, users.id))
    .where(eq(users.id, agentId))
    .limit(1);
  if (!a) return;
  const text = `${a.name}${a.city ? ` from ${a.city}` : ''} signed up as an agent. Call to check, then approve.`;
  await notify({ roles: ['admin'] }, { kind: 'agent_signup', text, href: `/admin/agents/${agentId}`, actorId: agentId }, tx);
}
