// Server only: never import this module from a client component.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { and, asc, count, desc, eq, gt, inArray, isNotNull, isNull, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { buses, chatMessages, chatReads, chatThreads, enquiries, routes, stops, trips, users } from '@/lib/db/schema';
import { cleanMessage, maySendScreenshot, threadAccess, tripChatHref, tripThreadAccess, type AnyThreadKind, type ThreadAccess, type ThreadContext, type ThreadKind } from '@/lib/domain/chat';
import type { SessionUser } from '@/lib/roles';
import { OPEN_ENQUIRY } from '@/lib/server/enquiry-close';
import { formatIstDate, formatIstTime } from '@/lib/format';
import { logError } from '@/lib/server/log';
import { chatHref, notify } from '@/lib/server/notifications';
import { deleteUpload, PRIVATE_PAYMENTS_FOLDER, savePaymentScreenshot, uploadTarget } from '@/lib/server/uploads';

/* Chat (step 6 Task 3): one thread per enquiry and kind, opened on first use. `customer`: the
   customer and whoever owns the enquiry; `conductor`: the claiming agent and the trip's conductor.
   Who may read or write is threadAccess (lib/domain/chat.ts), worked out fresh on every call from
   the enquiry row, so a claim, a take-back or the agents' window running out counts at once.
   No sockets: an open chat polls GET /api/chat/[threadId]?after=<last id>.
   Payment screenshots go to UPLOAD_DIR/private/payments (never /uploads) with their SHA-256, and are
   served by /files/payments only to the people who may see the thread, and to admin and the team.
   Trip threads (kind `trip`, no enquiry): one agent and a trip's conductor, keyed by (trip, agent),
   opened by the agent from their Trips page. tripThreadAccess decides, from the trip's conductor now. */

export type ChatSide = 'customer' | 'agent' | 'team' | 'conductor' | 'admin' | 'system';

export type ChatMessage = {
  id: number;
  at: Date;
  author: { id: number | null; name: string; side: ChatSide };
  kind: 'text' | 'image' | 'pay' | 'system';
  body: string | null;
  imageUrl: string | null;
  /** The same screenshot (by its SHA-256) was sent before. Staff only: always false for a customer. */
  duplicate: boolean;
  payRequestId: number | null;
};

/** A refusal the sender can be shown as it is. */
export class ChatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ChatError';
  }
}

const isId = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
const PAGE = 200;
const NO_THREAD = 'This chat is not open to you.';

/** The hook step 7 adds: a screenshot landed in a thread (inside the transaction that stored it). */
/** `at` is the message's time (the caller's `now`). */
export const onScreenshot: ((m: { id: number; threadId: number; enquiryId: number; path: string; sha256: string; by: number; at: Date }, tx: DbOrTx) => Promise<void>)[] = [];

const claimer = alias(users, 'chat_claimer');
const author = alias(users, 'chat_author');
const agentUser = alias(users, 'chat_agent');
const fromStop = alias(stops, 'chat_from_stop');
const toStop = alias(stops, 'chat_to_stop');

/** What decides access to an enquiry's threads, or null if there is no such enquiry. */
async function contextFor(enquiryId: number, database: DbOrTx): Promise<ThreadContext | null> {
  if (!isId(enquiryId)) return null;
  const [row] = await database
    .select({
      customerId: enquiries.customerId,
      claimedBy: enquiries.claimedBy,
      claimerRole: claimer.role,
      route: enquiries.route,
      teamAt: enquiries.teamAt,
      conductorId: trips.conductorId,
    })
    .from(enquiries)
    .innerJoin(trips, eq(trips.id, enquiries.tripId))
    .leftJoin(claimer, eq(claimer.id, enquiries.claimedBy))
    .where(eq(enquiries.id, enquiryId))
    .limit(1);
  return row ? { ...row, claimerRole: row.claimerRole ?? null, conductorId: row.conductorId ?? null } : null;
}

type ThreadRow = { id: number; enquiryId: number | null; kind: AnyThreadKind; tripId: number | null; agentId: number | null };

/** A thread's enquiry and kind (or, for a trip thread, its trip and agent). */
async function threadRow(threadId: number, database: DbOrTx): Promise<ThreadRow | null> {
  if (!isId(threadId)) return null;
  const [t] = await database
    .select({ id: chatThreads.id, enquiryId: chatThreads.enquiryId, kind: chatThreads.kind, tripId: chatThreads.tripId, agentId: chatThreads.agentId })
    .from(chatThreads)
    .where(eq(chatThreads.id, threadId))
    .limit(1);
  return t ?? null;
}

/** The trip's conductor now, for a trip thread; undefined when there is no such trip. */
async function tripConductor(tripId: number, database: DbOrTx): Promise<number | null | undefined> {
  const [trip] = await database.select({ conductorId: trips.conductorId }).from(trips).where(eq(trips.id, tripId)).limit(1);
  return trip ? (trip.conductorId ?? null) : undefined;
}

/** What this viewer may do in a thread of either sort, worked out fresh. */
async function accessOf(t: ThreadRow, viewer: SessionUser, database: DbOrTx, now: Date): Promise<ThreadAccess> {
  if (t.kind === 'trip') {
    if (!t.tripId || !t.agentId) return null;
    const conductorId = await tripConductor(t.tripId, database);
    return conductorId === undefined ? null : tripThreadAccess({ agentId: t.agentId, conductorId }, viewer);
  }
  if (!t.enquiryId) return null;
  const ctx = await contextFor(t.enquiryId, database);
  return ctx ? threadAccess(ctx, t.kind, viewer, now) : null;
}

async function findThread(enquiryId: number, kind: ThreadKind, database: DbOrTx): Promise<number | null> {
  const [t] = await database
    .select({ id: chatThreads.id })
    .from(chatThreads)
    .where(and(eq(chatThreads.enquiryId, enquiryId), eq(chatThreads.kind, kind)))
    .limit(1);
  return t?.id ?? null;
}

/** The thread of an enquiry and kind, made if it is not there yet (the unique key keeps it one). */
async function ensureThread(enquiryId: number, kind: ThreadKind, database: DbOrTx): Promise<number> {
  const have = await findThread(enquiryId, kind, database);
  if (have) return have;
  await database
    .insert(chatThreads)
    .values({ enquiryId, kind })
    .onDuplicateKeyUpdate({ set: { enquiryId: sql`${chatThreads.enquiryId}` } });
  const made = await findThread(enquiryId, kind, database);
  if (!made) throw new Error('chat thread was not made');
  return made;
}

/**
 * The thread of an enquiry and kind for this viewer: made on first use by someone who may write in
 * it; for someone who may only read, the existing thread or null. Null when the viewer has no access.
 */
export async function openThread(
  enquiryId: number,
  kind: ThreadKind,
  viewer: SessionUser,
  database: DbOrTx = appDb,
): Promise<{ threadId: number; access: 'write' | 'read' } | null> {
  const ctx = await contextFor(enquiryId, database);
  if (!ctx) return null;
  const access = threadAccess(ctx, kind, viewer, new Date());
  if (!access) return null;
  if (access === 'write') return { threadId: await ensureThread(enquiryId, kind, database), access };
  const id = await findThread(enquiryId, kind, database);
  return id ? { threadId: id, access } : null;
}

/** What this viewer may do in an enquiry's thread of this kind (whether or not it has been opened yet). */
export async function enquiryThreadAccess(enquiryId: number, kind: ThreadKind, viewer: SessionUser, database: DbOrTx = appDb, now: Date = new Date()): Promise<ThreadAccess> {
  const ctx = await contextFor(enquiryId, database);
  return ctx ? threadAccess(ctx, kind, viewer, now) : null;
}

/** A thread's enquiry and kind, for its page (the conductor's chat). Null when the viewer may not use it. */
export async function threadInfo(threadId: number, viewer: SessionUser, database: DbOrTx = appDb): Promise<{ enquiryId: number | null; kind: AnyThreadKind; access: 'write' | 'read' } | null> {
  const t = await threadRow(threadId, database);
  if (!t) return null;
  const access = await accessOf(t, viewer, database, new Date());
  return access ? { enquiryId: t.enquiryId, kind: t.kind, access } : null;
}

/** May this viewer write in, only read, or not see this thread at all. */
export async function canUseThread(threadId: number, viewer: SessionUser, database: DbOrTx = appDb, now: Date = new Date()): Promise<ThreadAccess> {
  const t = await threadRow(threadId, database);
  if (!t) return null;
  return accessOf(t, viewer, database, now);
}

const SIDE: Record<string, ChatSide> = { customer: 'customer', agent: 'agent', team: 'team', conductor: 'conductor', admin: 'admin' };

/** The address a stored screenshot is served at: /files/payments/<name>. */
export function screenshotUrl(stored: string | null): string | null {
  if (!stored || !stored.startsWith(`${PRIVATE_PAYMENTS_FOLDER}/`)) return null;
  return `/files/payments/${path.posix.basename(stored)}`;
}

type Row = {
  id: number;
  at: Date;
  authorId: number | null;
  authorName: string | null;
  authorRole: string | null;
  kind: 'text' | 'image' | 'pay' | 'system';
  body: string | null;
  imagePath: string | null;
  sha: string | null;
  payRequestId: number | null;
};

const messageColumns = {
  id: chatMessages.id,
  at: chatMessages.createdAt,
  authorId: chatMessages.authorId,
  authorName: author.name,
  authorRole: author.role,
  kind: chatMessages.kind,
  body: chatMessages.body,
  imagePath: chatMessages.imagePath,
  sha: chatMessages.imageSha256,
  payRequestId: chatMessages.payRequestId,
};

/** Rows to messages; screenshots sent before (same hash, an earlier message) are flagged for staff. */
async function toMessages(rows: Row[], viewer: SessionUser, database: DbOrTx): Promise<ChatMessage[]> {
  const dupes = new Set<number>();
  const images = rows.filter((r) => r.kind === 'image' && r.sha);
  if (viewer.role !== 'customer' && images.length > 0) {
    const shas = [...new Set(images.map((r) => r.sha as string))];
    const firsts = await database
      .select({ sha: chatMessages.imageSha256, first: sql<number>`min(${chatMessages.id})` })
      .from(chatMessages)
      .where(inArray(chatMessages.imageSha256, shas))
      .groupBy(chatMessages.imageSha256);
    const first = new Map(firsts.map((f) => [f.sha, Number(f.first)]));
    for (const r of images) if ((first.get(r.sha) ?? r.id) < r.id) dupes.add(r.id);
  }
  return rows.map((r) => ({
    id: r.id,
    at: r.at,
    author:
      r.authorId === null
        ? { id: null, name: 'Bus Radio', side: 'system' as const }
        : { id: r.authorId, name: r.authorName ?? 'Someone', side: SIDE[r.authorRole ?? ''] ?? ('system' as const) },
    kind: r.kind,
    body: r.body,
    imageUrl: r.kind === 'image' ? screenshotUrl(r.imagePath) : null,
    duplicate: dupes.has(r.id),
    payRequestId: r.payRequestId,
  }));
}

/**
 * The thread's messages after `afterId`, oldest first (with 0: the latest 200). Null when the viewer
 * may not see the thread, so a stranger learns nothing, not even that it exists.
 */
export async function messagesAfter(threadId: number, afterId: number, viewer: SessionUser, database: DbOrTx = appDb): Promise<ChatMessage[] | null> {
  if (!(await canUseThread(threadId, viewer, database))) return null;
  const after = Number.isSafeInteger(afterId) && afterId > 0 ? afterId : 0;
  const rows =
    after > 0
      ? await database
          .select(messageColumns)
          .from(chatMessages)
          .leftJoin(author, eq(author.id, chatMessages.authorId))
          .where(and(eq(chatMessages.threadId, threadId), gt(chatMessages.id, after)))
          .orderBy(asc(chatMessages.id))
          .limit(PAGE)
      : (
          await database
            .select(messageColumns)
            .from(chatMessages)
            .leftJoin(author, eq(author.id, chatMessages.authorId))
            .where(eq(chatMessages.threadId, threadId))
            .orderBy(desc(chatMessages.id))
            .limit(PAGE)
        ).reverse();
  return toMessages(rows, viewer, database);
}

async function messageById(id: number, viewer: SessionUser, database: DbOrTx): Promise<ChatMessage> {
  const rows = await database.select(messageColumns).from(chatMessages).leftJoin(author, eq(author.id, chatMessages.authorId)).where(eq(chatMessages.id, id)).limit(1);
  const [m] = await toMessages(rows, viewer, database);
  if (!m) throw new Error('chat message was not stored');
  return m;
}

async function readUpTo(threadId: number, userId: number, lastId: number, database: DbOrTx): Promise<void> {
  await database
    .insert(chatReads)
    .values({ threadId, userId, lastMessageId: lastId })
    .onDuplicateKeyUpdate({ set: { lastMessageId: sql`GREATEST(${chatReads.lastMessageId}, ${lastId})` } });
}

/** The viewer has read the thread up to this message. Never moves back. */
export async function markRead(threadId: number, viewer: SessionUser, lastId: number, database: DbOrTx = appDb): Promise<void> {
  if (!isId(lastId) || !isId(viewer?.id)) return;
  if (!(await canUseThread(threadId, viewer, database))) return;
  await readUpTo(threadId, viewer.id, lastId, database);
}

/** Tell the people on the other side of a thread that a message came, once until they read it. */
async function tellOthers(t: ThreadRow, from: SessionUser, preview: string, now: Date, tx: DbOrTx): Promise<void> {
  if (t.kind === 'trip') {
    if (!t.tripId || !t.agentId) return;
    const conductorId = await tripConductor(t.tripId, tx);
    const note = (userId: number, href: string) => notify({ userIds: [userId] }, { kind: 'chat_message', text: `${from.name}: ${preview}`, href, actorId: from.id, dedupe: true }, tx);
    if (from.role === 'agent' && conductorId) await note(conductorId, `/conductor/chats/${t.id}`);
    else if (from.role === 'conductor') await note(t.agentId, tripChatHref(t.tripId));
    return;
  }
  const enquiryId = t.enquiryId;
  if (!enquiryId) return;
  const ctx = await contextFor(enquiryId, tx);
  if (!ctx) return;
  const agentOwned = ctx.claimedBy !== null && ctx.claimerRole === 'agent';
  const text = `${from.name}: ${preview}`;
  const send = (to: { userIds: number[] } | { roles: ('team' | 'admin')[] }, role: SessionUser['role']) =>
    notify(to, { kind: 'chat_message', text, href: chatHref(role, enquiryId, t.id), actorId: from.id, dedupe: true }, tx);

  if (t.kind === 'conductor') {
    if (from.role === 'agent' && ctx.conductorId) await send({ userIds: [ctx.conductorId] }, 'conductor');
    else if (from.role === 'conductor' && agentOwned && ctx.claimedBy) await send({ userIds: [ctx.claimedBy] }, 'agent');
    return;
  }
  if (from.role !== 'customer') {
    await send({ userIds: [ctx.customerId] }, 'customer');
    return;
  }
  if (agentOwned && ctx.claimedBy) {
    await send({ userIds: [ctx.claimedBy] }, 'agent');
  } else if (ctx.claimedBy !== null) {
    await send({ userIds: [ctx.claimedBy] }, ctx.claimerRole === 'admin' ? 'admin' : 'team');
  } else if (ctx.route === 'team' || now.getTime() >= ctx.teamAt.getTime()) {
    await send({ roles: ['team'] }, 'team');
    await send({ roles: ['admin'] }, 'admin');
  }
}

const previewOf = (body: string) => (body.length > 80 ? `${body.slice(0, 79)}…` : body).replace(/\s+/g, ' ');

/** Store a message and everything that goes with it, inside one transaction; the new message's id. */
async function store(
  t: ThreadRow,
  viewer: SessionUser,
  values: Omit<typeof chatMessages.$inferInsert, 'threadId' | 'authorId' | 'createdAt'>,
  preview: string,
  now: Date,
  database: DbOrTx,
  hooks?: (id: number, tx: DbOrTx) => Promise<void>,
): Promise<number> {
  return database.transaction(async (tx) => {
    const [res] = await tx.insert(chatMessages).values({ ...values, threadId: t.id, authorId: viewer.id, createdAt: now }).$returningId();
    await tx.update(chatThreads).set({ lastMessageAt: now }).where(eq(chatThreads.id, t.id));
    await readUpTo(t.id, viewer.id, res.id, tx);
    if (hooks) await hooks(res.id, tx);
    await tellOthers(t, viewer, preview, now, tx);
    return res.id;
  });
}

/** Send a text message. Refused (ChatError) unless the viewer may write in the thread. */
export async function postText(threadId: number, body: string, viewer: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<ChatMessage> {
  const clean = cleanMessage(body);
  if (!clean.ok) throw new ChatError(clean.error);
  const t = await threadRow(threadId, database);
  if (!t || (await canUseThread(threadId, viewer, database, now)) !== 'write') throw new ChatError(NO_THREAD);
  const id = await store(t, viewer, { kind: 'text', body: clean.body }, previewOf(clean.body), now, database);
  return messageById(id, viewer, database);
}

/**
 * Send a payment screenshot: the customer in their thread, or the agent forwarding one to the
 * conductor. JPEG, PNG or WebP by its first bytes, under 10 MB (UploadError otherwise). Step 7's
 * hooks run inside the same transaction; if anything fails the stored file is removed again.
 */
export async function postScreenshot(threadId: number, file: File, viewer: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<ChatMessage> {
  const t = await threadRow(threadId, database);
  if (!t || (await canUseThread(threadId, viewer, database, now)) !== 'write') throw new ChatError(NO_THREAD);
  if (!maySendScreenshot(t.kind, viewer.role) || !t.enquiryId) throw new ChatError('Only payment screenshots from the customer or their agent go here.');
  const enquiryId = t.enquiryId;
  const saved = await savePaymentScreenshot(file);
  try {
    const id = await store(
      t,
      viewer,
      { kind: 'image', imagePath: saved.path, imageMime: saved.mime, imageBytes: saved.bytes, imageSha256: saved.sha256 },
      'sent a payment screenshot',
      now,
      database,
      async (messageId, tx) => {
        for (const hook of onScreenshot) {
          await hook({ id: messageId, threadId: t.id, enquiryId, path: saved.path, sha256: saved.sha256, by: viewer.id, at: now }, tx);
        }
      },
    );
    return messageById(id, viewer, database);
  } catch (error) {
    await deleteUpload(saved.path);
    throw error;
  }
}

/** A line from Bus Radio itself ("Seats held until 9:41 PM") in an enquiry's thread, inside the caller's transaction. */
export async function postSystem(enquiryId: number, kind: ThreadKind, body: string, tx: DbOrTx): Promise<void> {
  if (!isId(enquiryId)) return;
  const clean = cleanMessage(body);
  if (!clean.ok) return;
  const threadId = await ensureThread(enquiryId, kind, tx);
  const now = new Date();
  await tx.insert(chatMessages).values({ threadId, authorId: null, kind: 'system', body: clean.body, createdAt: now });
  await tx.update(chatThreads).set({ lastMessageAt: now }).where(eq(chatThreads.id, threadId));
}

/** The pay card (step 7) in the enquiry's customer thread, sent by `by`. Returns the message id. */
export async function postPay(enquiryId: number, payRequestId: number, by: number, tx: DbOrTx): Promise<number> {
  const threadId = await ensureThread(enquiryId, 'customer', tx);
  const now = new Date();
  const [res] = await tx
    .insert(chatMessages)
    .values({ threadId, authorId: isId(by) ? by : null, kind: 'pay', payRequestId, createdAt: now })
    .$returningId();
  await tx.update(chatThreads).set({ lastMessageAt: now }).where(eq(chatThreads.id, threadId));
  return res.id;
}

/* ---------- unread counts ---------- */

/** Which threads count for this viewer's unread badges (the ones they answer), as a condition. */
function scopeFor(viewer: SessionUser, now: Date): SQL | undefined | null {
  const open = inArray(enquiries.status, [...OPEN_ENQUIRY]);
  switch (viewer?.role) {
    case 'customer':
      return and(eq(chatThreads.kind, 'customer'), eq(enquiries.customerId, viewer.id));
    case 'agent':
      return eq(enquiries.claimedBy, viewer.id);
    case 'conductor':
      return and(eq(chatThreads.kind, 'conductor'), eq(trips.conductorId, viewer.id), open);
    case 'team':
    case 'admin':
      return and(
        eq(chatThreads.kind, 'customer'),
        open,
        or(eq(enquiries.claimedBy, viewer.id), and(isNull(enquiries.claimedBy), or(eq(enquiries.route, 'team'), lte(enquiries.teamAt, now)))),
      );
    default:
      return null;
  }
}

/** Which trip threads count for this viewer's badges: an agent's own, a conductor's trips'. */
function tripScopeFor(viewer: SessionUser): SQL | undefined | null {
  if (viewer?.role === 'agent') return and(eq(chatThreads.kind, 'trip'), eq(chatThreads.agentId, viewer.id));
  if (viewer?.role === 'conductor') return and(eq(chatThreads.kind, 'trip'), eq(trips.conductorId, viewer.id));
  return null;
}

/** Unread messages from other people, per trip thread, for an agent or a conductor. */
export async function unreadTripThreads(viewer: SessionUser, database: DbOrTx = appDb): Promise<Map<number, number>> {
  const scope = tripScopeFor(viewer);
  if (!scope || !isId(viewer?.id)) return new Map();
  const rows = await database
    .select({ threadId: chatMessages.threadId, n: count() })
    .from(chatMessages)
    .innerJoin(chatThreads, eq(chatThreads.id, chatMessages.threadId))
    .innerJoin(trips, eq(trips.id, chatThreads.tripId))
    .leftJoin(chatReads, and(eq(chatReads.threadId, chatThreads.id), eq(chatReads.userId, viewer.id)))
    .where(and(scope, isNotNull(chatMessages.authorId), ne(chatMessages.authorId, viewer.id), sql`${chatMessages.id} > coalesce(${chatReads.lastMessageId}, 0)`))
    .groupBy(chatMessages.threadId);
  return new Map(rows.map((r) => [r.threadId, Number(r.n)]));
}

/** Unread messages from other people, per thread, in the threads this viewer answers (trip threads too). */
export async function unreadByThread(viewer: SessionUser, database: DbOrTx = appDb, now: Date = new Date()): Promise<Map<number, number>> {
  const trip = await unreadTripThreads(viewer, database);
  const scope = scopeFor(viewer, now);
  if (!scope || !isId(viewer?.id)) return trip;
  const rows = await database
    .select({ threadId: chatMessages.threadId, n: count() })
    .from(chatMessages)
    .innerJoin(chatThreads, eq(chatThreads.id, chatMessages.threadId))
    .innerJoin(enquiries, eq(enquiries.id, chatThreads.enquiryId))
    .innerJoin(trips, eq(trips.id, enquiries.tripId))
    .leftJoin(chatReads, and(eq(chatReads.threadId, chatThreads.id), eq(chatReads.userId, viewer.id)))
    .where(and(scope, isNotNull(chatMessages.authorId), ne(chatMessages.authorId, viewer.id), sql`${chatMessages.id} > coalesce(${chatReads.lastMessageId}, 0)`))
    .groupBy(chatMessages.threadId);
  const out = new Map(rows.map((r) => [r.threadId, Number(r.n)]));
  for (const [id, n] of trip) out.set(id, n);
  return out;
}

/** All of them added up: the number on the badge. */
export async function unreadTotal(viewer: SessionUser, database: DbOrTx = appDb): Promise<number> {
  let total = 0;
  for (const n of (await unreadByThread(viewer, database)).values()) total += n;
  return total;
}

/* ---------- lists ---------- */

export type ConductorThread = {
  threadId: number;
  /** `conductor`: about one enquiry; `trip`: an agent about the whole trip. */
  kind: 'conductor' | 'trip';
  enquiryId: number | null;
  agent: string;
  lastAt: Date | null;
  unread: number;
  departAt: Date;
  routeName: string;
  fromCity: string;
  toCity: string;
};

/** Each route's first and last stop cities. */
async function routeEnds(routeIds: number[], database: DbOrTx): Promise<Map<number, { from: string; to: string }>> {
  const ids = [...new Set(routeIds)];
  if (ids.length === 0) return new Map();
  const rows = await database.select({ routeId: stops.routeId, city: stops.city, seq: stops.seq }).from(stops).where(inArray(stops.routeId, ids)).orderBy(asc(stops.routeId), asc(stops.seq));
  const out = new Map<number, { from: string; to: string }>();
  for (const r of rows) {
    const have = out.get(r.routeId);
    out.set(r.routeId, { from: have?.from ?? r.city, to: r.city });
  }
  return out;
}

/** The trip threads with at least one message on this conductor's trips. */
async function conductorTripThreads(viewer: SessionUser, database: DbOrTx): Promise<Omit<ConductorThread, 'unread'>[]> {
  const rows = await database
    .select({ threadId: chatThreads.id, agent: agentUser.name, lastAt: chatThreads.lastMessageAt, departAt: trips.departAt, routeId: trips.routeId, routeName: routes.name })
    .from(chatThreads)
    .innerJoin(trips, eq(trips.id, chatThreads.tripId))
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .leftJoin(agentUser, eq(agentUser.id, chatThreads.agentId))
    .where(and(eq(chatThreads.kind, 'trip'), eq(trips.conductorId, viewer.id), isNotNull(chatThreads.lastMessageAt)))
    .orderBy(desc(chatThreads.lastMessageAt), desc(chatThreads.id))
    .limit(100);
  const ends = await routeEnds(
    rows.map((r) => r.routeId),
    database,
  );
  return rows.map((r) => ({
    threadId: r.threadId,
    kind: 'trip' as const,
    enquiryId: null,
    agent: r.agent ?? 'Agent',
    lastAt: r.lastAt,
    departAt: r.departAt,
    routeName: r.routeName,
    fromCity: ends.get(r.routeId)?.from ?? '',
    toCity: ends.get(r.routeId)?.to ?? '',
  }));
}

/** The conductor's chats with agents, on his trips (about an enquiry, or about the trip), latest first. */
export async function conductorThreads(viewer: SessionUser, database: DbOrTx = appDb): Promise<ConductorThread[]> {
  if (viewer?.role !== 'conductor') return [];
  const [rows, tripRows] = await Promise.all([
    database
      .select({
        threadId: chatThreads.id,
        enquiryId: chatThreads.enquiryId,
        agent: agentUser.name,
        lastAt: chatThreads.lastMessageAt,
        departAt: trips.departAt,
        routeName: routes.name,
        fromCity: fromStop.city,
        toCity: toStop.city,
      })
      .from(chatThreads)
      .innerJoin(enquiries, eq(enquiries.id, chatThreads.enquiryId))
      .innerJoin(trips, eq(trips.id, enquiries.tripId))
      .innerJoin(routes, eq(routes.id, trips.routeId))
      .innerJoin(fromStop, and(eq(fromStop.routeId, trips.routeId), eq(fromStop.seq, enquiries.fromSeq)))
      .innerJoin(toStop, and(eq(toStop.routeId, trips.routeId), eq(toStop.seq, enquiries.toSeq)))
      .leftJoin(agentUser, eq(agentUser.id, enquiries.claimedBy))
      .where(and(eq(chatThreads.kind, 'conductor'), eq(trips.conductorId, viewer.id)))
      .orderBy(desc(chatThreads.lastMessageAt), desc(chatThreads.id))
      .limit(100),
    conductorTripThreads(viewer, database),
  ]);
  const unread = await unreadByThread(viewer, database);
  const all: ConductorThread[] = [
    ...rows.map((r) => ({ ...r, kind: 'conductor' as const, agent: r.agent ?? 'Agent', unread: unread.get(r.threadId) ?? 0 })),
    ...tripRows.map((r) => ({ ...r, unread: unread.get(r.threadId) ?? 0 })),
  ];
  const time = (d: Date | null) => (d ? d.getTime() : 0);
  return all.sort((a, b) => time(b.lastAt) - time(a.lastAt) || b.threadId - a.threadId);
}

/** One conductor thread for its page, with his access, or null when it is not his. */
export async function conductorThread(threadId: number, viewer: SessionUser, database: DbOrTx = appDb): Promise<(ConductorThread & { access: 'write' | 'read' }) | null> {
  if (viewer?.role !== 'conductor') return null;
  const access = await canUseThread(threadId, viewer, database);
  if (!access) return null;
  const t = (await conductorThreads(viewer, database)).find((x) => x.threadId === threadId);
  return t ? { ...t, access } : null;
}

/* ---------- trip threads: an agent and the bus's conductor ---------- */


export type TripForChat = {
  tripId: number;
  departAt: Date;
  status: 'scheduled' | 'cancelled' | 'departed';
  routeName: string;
  busCode: string;
  fromCity: string;
  toCity: string;
  conductor: { id: number; name: string; phone: string | null } | null;
};

const tripConductorUser = alias(users, 'chat_trip_conductor');

/** A trip as its chat page shows it, or null. */
export async function tripForChat(tripId: number, database: DbOrTx = appDb): Promise<TripForChat | null> {
  if (!isId(tripId)) return null;
  const [r] = await database
    .select({
      tripId: trips.id,
      departAt: trips.departAt,
      status: trips.status,
      routeId: trips.routeId,
      routeName: routes.name,
      busCode: buses.code,
      conductorId: tripConductorUser.id,
      conductorName: tripConductorUser.name,
      conductorPhone: tripConductorUser.phone,
    })
    .from(trips)
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .innerJoin(buses, eq(buses.id, trips.busId))
    .leftJoin(tripConductorUser, eq(tripConductorUser.id, trips.conductorId))
    .where(eq(trips.id, tripId))
    .limit(1);
  if (!r) return null;
  const ends = (await routeEnds([r.routeId], database)).get(r.routeId);
  return {
    tripId: r.tripId,
    departAt: r.departAt,
    status: r.status,
    routeName: r.routeName,
    busCode: r.busCode,
    fromCity: ends?.from ?? '',
    toCity: ends?.to ?? '',
    conductor: r.conductorId && r.conductorName ? { id: r.conductorId, name: r.conductorName, phone: r.conductorPhone ?? null } : null,
  };
}

async function findTripThread(tripId: number, agentId: number, database: DbOrTx): Promise<number | null> {
  const [t] = await database
    .select({ id: chatThreads.id })
    .from(chatThreads)
    .where(and(eq(chatThreads.kind, 'trip'), eq(chatThreads.tripId, tripId), eq(chatThreads.agentId, agentId)))
    .limit(1);
  return t?.id ?? null;
}

/**
 * This agent's thread with a trip's conductor. Made on first use, only for a scheduled trip that has a
 * conductor (the unique key on (trip, agent) keeps it one); otherwise the existing thread or null.
 * Agents only: anyone else gets null.
 */
export async function openTripThread(tripId: number, viewer: SessionUser, database: DbOrTx = appDb): Promise<number | null> {
  if (viewer?.role !== 'agent' || !isId(viewer.id) || !isId(tripId)) return null;
  const have = await findTripThread(tripId, viewer.id, database);
  if (have) return have;
  const [trip] = await database.select({ status: trips.status, conductorId: trips.conductorId }).from(trips).where(eq(trips.id, tripId)).limit(1);
  if (!trip || trip.status !== 'scheduled' || !trip.conductorId) return null;
  await database
    .insert(chatThreads)
    .values({ kind: 'trip', tripId, agentId: viewer.id })
    .onDuplicateKeyUpdate({ set: { tripId: sql`${chatThreads.tripId}` } });
  return findTripThread(tripId, viewer.id, database);
}

export type AgentChat = {
  threadId: number;
  kind: AnyThreadKind;
  href: string;
  title: string;
  sub: string;
  lastAt: Date | null;
  unread: number;
  preview: string | null;
};

/** The latest message of each thread, as a one-line preview. */
async function lastPreviews(threadIds: number[], database: DbOrTx): Promise<Map<number, string>> {
  if (threadIds.length === 0) return new Map();
  const lasts = await database
    .select({ threadId: chatMessages.threadId, last: sql<number>`max(${chatMessages.id})` })
    .from(chatMessages)
    .where(inArray(chatMessages.threadId, threadIds))
    .groupBy(chatMessages.threadId);
  if (lasts.length === 0) return new Map();
  const rows = await database
    .select({ threadId: chatMessages.threadId, kind: chatMessages.kind, body: chatMessages.body, name: author.name })
    .from(chatMessages)
    .leftJoin(author, eq(author.id, chatMessages.authorId))
    .where(
      inArray(
        chatMessages.id,
        lasts.map((l) => Number(l.last)),
      ),
    );
  return new Map(
    rows.map((m) => {
      const text = m.kind === 'image' ? 'Sent a payment screenshot' : m.kind === 'pay' ? 'Sent a pay link' : previewOf(m.body ?? '');
      return [m.threadId, m.name && m.kind !== 'system' ? `${m.name}: ${text}` : text];
    }),
  );
}

/** One agent's trip threads with messages, latest first (the agent's All chats, and admin's read-only list). */
async function tripThreadsOf(agentId: number, database: DbOrTx) {
  return database
    .select({
      threadId: chatThreads.id,
      tripId: chatThreads.tripId,
      lastAt: chatThreads.lastMessageAt,
      departAt: trips.departAt,
      routeName: routes.name,
      conductor: tripConductorUser.name,
    })
    .from(chatThreads)
    .innerJoin(trips, eq(trips.id, chatThreads.tripId))
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .leftJoin(tripConductorUser, eq(tripConductorUser.id, trips.conductorId))
    .where(and(eq(chatThreads.kind, 'trip'), eq(chatThreads.agentId, agentId), isNotNull(chatThreads.lastMessageAt)))
    .orderBy(desc(chatThreads.lastMessageAt), desc(chatThreads.id))
    .limit(100);
}

const whenWords = (d: Date) => `${formatIstDate(d)}, ${formatIstTime(d)}`;

/**
 * Every chat an agent is in, latest first: with each trip's conductor, and on the enquiries they hold
 * (with the customer, and with the conductor about that enquiry). Only threads with a message.
 */
export async function agentChats(viewer: SessionUser, database: DbOrTx = appDb): Promise<AgentChat[]> {
  if (viewer?.role !== 'agent' || !isId(viewer.id)) return [];
  const customer = alias(users, 'chat_customer');
  const [tripRows, enquiryRows, unread] = await Promise.all([
    tripThreadsOf(viewer.id, database),
    database
      .select({
        threadId: chatThreads.id,
        kind: chatThreads.kind,
        enquiryId: chatThreads.enquiryId,
        lastAt: chatThreads.lastMessageAt,
        customer: customer.name,
        fromCity: fromStop.city,
        toCity: toStop.city,
        departAt: trips.departAt,
      })
      .from(chatThreads)
      .innerJoin(enquiries, eq(enquiries.id, chatThreads.enquiryId))
      .innerJoin(trips, eq(trips.id, enquiries.tripId))
      .innerJoin(customer, eq(customer.id, enquiries.customerId))
      .innerJoin(fromStop, and(eq(fromStop.routeId, trips.routeId), eq(fromStop.seq, enquiries.fromSeq)))
      .innerJoin(toStop, and(eq(toStop.routeId, trips.routeId), eq(toStop.seq, enquiries.toSeq)))
      .where(and(eq(enquiries.claimedBy, viewer.id), inArray(chatThreads.kind, ['customer', 'conductor']), isNotNull(chatThreads.lastMessageAt)))
      .orderBy(desc(chatThreads.lastMessageAt), desc(chatThreads.id))
      .limit(100),
    unreadByThread(viewer, database),
  ]);
  const previews = await lastPreviews([...tripRows.map((r) => r.threadId), ...enquiryRows.map((r) => r.threadId)], database);
  const all: AgentChat[] = [
    ...tripRows.map((r) => ({
      threadId: r.threadId,
      kind: 'trip' as const,
      href: tripChatHref(r.tripId ?? 0),
      title: r.conductor ? `${r.conductor}, conductor` : 'Conductor',
      sub: `${r.routeName}, leaves ${whenWords(r.departAt)}`,
      lastAt: r.lastAt,
      unread: unread.get(r.threadId) ?? 0,
      preview: previews.get(r.threadId) ?? null,
    })),
    ...enquiryRows.map((r) => ({
      threadId: r.threadId,
      kind: r.kind,
      href: `/agent/enquiries/${r.enquiryId}`,
      title: r.kind === 'customer' ? r.customer : `Conductor, about ${r.customer}`,
      sub: `${r.fromCity} to ${r.toCity}, ${whenWords(r.departAt)}`,
      lastAt: r.lastAt,
      unread: unread.get(r.threadId) ?? 0,
      preview: previews.get(r.threadId) ?? null,
    })),
  ];
  const time = (d: Date | null) => (d ? d.getTime() : 0);
  return all.sort((a, b) => time(b.lastAt) - time(a.lastAt) || b.threadId - a.threadId);
}

/** An agent's chats with conductors, for admin to read (the agent's admin page). Admin only. */
export async function agentTripChatsForAdmin(agentId: number, viewer: SessionUser, database: DbOrTx = appDb): Promise<AgentChat[]> {
  if (viewer?.role !== 'admin' || !isId(agentId)) return [];
  const rows = await tripThreadsOf(agentId, database);
  const previews = await lastPreviews(
    rows.map((r) => r.threadId),
    database,
  );
  return rows.map((r) => ({
    threadId: r.threadId,
    kind: 'trip' as const,
    href: `/admin/agents/${agentId}/chats/${r.threadId}`,
    title: r.conductor ? `${r.conductor}, conductor` : 'No conductor now',
    sub: `${r.routeName}, leaves ${whenWords(r.departAt)}`,
    lastAt: r.lastAt,
    unread: 0,
    preview: previews.get(r.threadId) ?? null,
  }));
}

/** A trip thread's trip and agent, when this viewer may see it (admin's read-only page). */
export async function tripThreadInfo(threadId: number, viewer: SessionUser, database: DbOrTx = appDb): Promise<{ tripId: number; agentId: number } | null> {
  const t = await threadRow(threadId, database);
  if (!t || t.kind !== 'trip' || !t.tripId || !t.agentId) return null;
  return (await accessOf(t, viewer, database, new Date())) ? { tripId: t.tripId, agentId: t.agentId } : null;
}

export type ChatsWaiting = { count: number; items: { id: number; customer: string; lastAt: Date; preview: string }[] };

/**
 * Customers' chats waiting for the team: open enquiries on the team side whose latest message from a
 * person is the customer's. Oldest wait first; `id` is the enquiry.
 */
export async function chatsWaiting(viewer: SessionUser, now: Date = new Date(), database: DbOrTx = appDb): Promise<ChatsWaiting> {
  if (viewer?.role !== 'team' && viewer?.role !== 'admin') return { count: 0, items: [] };
  const teamSide = and(
    eq(chatThreads.kind, 'customer'),
    inArray(enquiries.status, [...OPEN_ENQUIRY]),
    or(
      and(isNull(enquiries.claimedBy), or(eq(enquiries.route, 'team'), lte(enquiries.teamAt, now))),
      and(isNotNull(enquiries.claimedBy), ne(claimer.role, 'agent')),
    ),
  );
  const threads = await database
    .select({ threadId: chatThreads.id, enquiryId: chatThreads.enquiryId, last: sql<number>`max(${chatMessages.id})` })
    .from(chatThreads)
    .innerJoin(enquiries, eq(enquiries.id, chatThreads.enquiryId))
    .leftJoin(claimer, eq(claimer.id, enquiries.claimedBy))
    .innerJoin(chatMessages, and(eq(chatMessages.threadId, chatThreads.id), isNotNull(chatMessages.authorId)))
    .where(teamSide)
    .groupBy(chatThreads.id, chatThreads.enquiryId)
    .limit(300);
  if (threads.length === 0) return { count: 0, items: [] };
  const lasts = await database
    .select({ threadId: chatMessages.threadId, at: chatMessages.createdAt, kind: chatMessages.kind, body: chatMessages.body, role: author.role, name: author.name })
    .from(chatMessages)
    .innerJoin(author, eq(author.id, chatMessages.authorId))
    .where(
      inArray(
        chatMessages.id,
        threads.map((t) => Number(t.last)),
      ),
    );
  const enquiryOf = new Map(threads.map((t) => [t.threadId, t.enquiryId]));
  const waiting = lasts
    .filter((m) => m.role === 'customer')
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .map((m) => ({
      id: enquiryOf.get(m.threadId) ?? 0,
      customer: m.name,
      lastAt: m.at,
      preview: m.kind === 'image' ? 'Sent a payment screenshot' : previewOf(m.body ?? ''),
    }));
  return { count: waiting.length, items: waiting.slice(0, 5) };
}

/* ---------- the screenshot files ---------- */

const FILE_HEADERS = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const notFound = () => new Response('Not found', { status: 404, headers: FILE_HEADERS });

/**
 * A payment screenshot, for admin and the team, the trip's conductor, and anyone who may see the
 * thread it was sent in (the customer, the agent). Anyone else: 404, the same as a missing file.
 */
export async function servePaymentFile(name: string, viewer: SessionUser, database: DbOrTx = appDb): Promise<Response> {
  if (typeof name !== 'string' || !/^[a-f0-9]{32}\.(jpg|png|webp)$/.test(name)) return notFound();
  const stored = `${PRIVATE_PAYMENTS_FOLDER}/${name}`;
  const [m] = await database
    .select({ threadId: chatMessages.threadId, mime: chatMessages.imageMime, conductorId: trips.conductorId })
    .from(chatMessages)
    .innerJoin(chatThreads, eq(chatThreads.id, chatMessages.threadId))
    .innerJoin(enquiries, eq(enquiries.id, chatThreads.enquiryId))
    .innerJoin(trips, eq(trips.id, enquiries.tripId))
    .where(eq(chatMessages.imagePath, stored))
    .limit(1);
  if (!m) return notFound();
  const allowed =
    viewer.role === 'admin' ||
    viewer.role === 'team' ||
    (viewer.role === 'conductor' && m.conductorId === viewer.id) ||
    (await canUseThread(m.threadId, viewer, database)) !== null;
  if (!allowed) return notFound();
  const target = uploadTarget(stored.split('/'));
  if (!target) return notFound();
  try {
    const body = await readFile(target);
    return new Response(new Uint8Array(body), {
      headers: { ...FILE_HEADERS, 'Content-Type': m.mime ?? 'application/octet-stream', 'Content-Length': String(body.length), 'Content-Disposition': 'inline' },
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') logError('Serving a payment screenshot failed', error);
    return notFound();
  }
}
