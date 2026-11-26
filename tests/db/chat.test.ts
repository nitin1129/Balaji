import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { chatMessages, enquiries, notifications } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import type { SessionUser } from '@/lib/roles';
import {
  ChatError,
  canUseThread,
  chatsWaiting,
  conductorThreads,
  markRead,
  messagesAfter,
  onScreenshot,
  openThread,
  postScreenshot,
  postSystem,
  postText,
  servePaymentFile,
  unreadByThread,
  unreadTotal,
} from '@/lib/server/chat';
import { NOW, addUser, later, world, type World } from './booking-world';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

// screenshots go to a throwaway folder: the env is read on first use, after this line
const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'busradio-chat-files-'));
process.env.UPLOAD_DIR = uploadDir;

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const file = (bytes: Buffer | string | Uint8Array, name: string) => new File([new Uint8Array(Buffer.from(bytes))], name);

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
  onScreenshot.length = 0;
});

afterAll(async () => {
  await closeTestDb();
  fs.rmSync(uploadDir, { recursive: true, force: true });
});

type Cast = World & { meena: SessionUser; priya: SessionUser; arun: SessionUser; bala: SessionUser };

/** The booking world plus two customers (Meena, Priya) and two agents (Arun in Madurai, Bala in Trichy). */
async function cast(): Promise<Cast> {
  const w = await world(db);
  return {
    ...w,
    meena: await addUser(db, 'Meena', 'customer'),
    priya: await addUser(db, 'Priya', 'customer'),
    arun: await addUser(db, 'Arun', 'agent'),
    bala: await addUser(db, 'Bala', 'agent'),
  };
}

/** Meena's enquiry on the night bus; `over` sets routing and the claim. */
async function anEnquiry(c: Cast, over: Partial<typeof enquiries.$inferInsert> = {}): Promise<number> {
  const [e] = await db.insert(enquiries).values({
    customerId: c.meena.id,
    tripId: c.tripId,
    fromSeq: 0,
    toSeq: 3,
    seats: [{ label: 'S1', seatClass: 'seater' as const, farePaise: 50_000, partly: false, fareProvisional: false }],
    seaterCount: 1,
    passengers: [{ name: 'Meena', age: 30, gender: 'female' as const }],
    contactPhone: '9840012345',
    totalPaise: 50_000,
    status: 'sent',
    createdAt: NOW,
    route: 'team',
    teamAt: NOW,
    ...over,
  });
  return Number(e.insertId);
}

const agentClaimed = (c: Cast) => anEnquiry(c, { route: 'agents', teamAt: later(60 * 24 * 365), claimedBy: c.arun.id, status: 'claimed' });

describe('who may use a thread', () => {
  it('the customer opens and writes their own; another customer gets nothing, not even by thread id', async () => {
    const c = await cast();
    const id = await anEnquiry(c);
    const t = await openThread(id, 'customer', c.meena, db);
    expect(t?.access).toBe('write');
    expect(await openThread(id, 'customer', c.priya, db)).toBeNull();
    expect(await canUseThread(t!.threadId, c.priya, db)).toBeNull();
    expect(await messagesAfter(t!.threadId, 0, c.priya, db)).toBeNull();
    await expect(postText(t!.threadId, 'hello', c.priya, NOW, db)).rejects.toBeInstanceOf(ChatError);
  });

  it('an agent who has not claimed it, in another city, sees neither thread', async () => {
    const c = await cast();
    const id = await agentClaimed(c);
    expect(await openThread(id, 'customer', c.bala, db)).toBeNull();
    expect(await openThread(id, 'conductor', c.bala, db)).toBeNull();
    const t = await openThread(id, 'customer', c.arun, db);
    expect(await messagesAfter(t!.threadId, 0, c.bala, db)).toBeNull();
  });

  it('the claiming agent writes both threads; the team is kept out and admin reads along', async () => {
    const c = await cast();
    const id = await agentClaimed(c);
    const customer = await openThread(id, 'customer', c.arun, db);
    const conductor = await openThread(id, 'conductor', c.arun, db);
    expect(customer?.access).toBe('write');
    expect(conductor?.access).toBe('write');
    expect(await canUseThread(customer!.threadId, c.team, db)).toBeNull();
    expect(await canUseThread(customer!.threadId, c.admin, db)).toBe('read');
    await expect(postText(customer!.threadId, 'hi', c.admin, NOW, db)).rejects.toThrow('This chat is not open to you.');
  });

  it('the trip conductor writes the conductor thread; a conductor of another trip gets nothing', async () => {
    const c = await cast();
    const id = await agentClaimed(c);
    const t = await openThread(id, 'conductor', c.arun, db);
    expect(await canUseThread(t!.threadId, c.ravi, db)).toBe('write');
    expect(await canUseThread(t!.threadId, c.kumar, db)).toBeNull();
    expect(await canUseThread(t!.threadId, c.meena, db)).toBeNull();
  });

  it('the team writes the customer thread once the enquiry is theirs', async () => {
    const c = await cast();
    const id = await anEnquiry(c);
    const t = await openThread(id, 'customer', c.team, db);
    expect(t?.access).toBe('write');
  });
});

describe('messages', () => {
  it('stores text as text, refuses blank and 1001 characters, and returns only newer ids', async () => {
    const c = await cast();
    const id = await anEnquiry(c);
    const { threadId } = (await openThread(id, 'customer', c.meena, db))!;
    await expect(postText(threadId, '   ', c.meena, NOW, db)).rejects.toThrow('Type a message first.');
    await expect(postText(threadId, 'x'.repeat(1001), c.meena, NOW, db)).rejects.toBeInstanceOf(ChatError);
    const a = await postText(threadId, '<b>Is S1 free?</b>', c.meena, NOW, db);
    expect(a.body).toBe('<b>Is S1 free?</b>');
    expect(a.author).toEqual({ id: c.meena.id, name: 'Meena', side: 'customer' });
    const b = await postText(threadId, 'Yes, it is.', c.team, later(1), db);
    expect(b.author.side).toBe('team');
    expect((await messagesAfter(threadId, 0, c.meena, db))!.map((m) => m.id)).toEqual([a.id, b.id]);
    expect((await messagesAfter(threadId, a.id, c.meena, db))!.map((m) => m.id)).toEqual([b.id]);
  });

  it('counts unread messages from others until read, and tells the other side once', async () => {
    const c = await cast();
    const id = await anEnquiry(c, { claimedBy: c.team.id, status: 'claimed' });
    const { threadId } = (await openThread(id, 'customer', c.meena, db))!;
    await postText(threadId, 'Hello', c.meena, NOW, db);
    const second = await postText(threadId, 'Anyone?', c.meena, later(1), db);
    expect((await unreadByThread(c.team, db)).get(threadId)).toBe(2);
    expect(await unreadTotal(c.meena, db)).toBe(0);
    const told = await db.select().from(notifications).where(eq(notifications.userId, c.team.id));
    expect(told).toHaveLength(1);
    expect(told[0].kind).toBe('chat_message');
    expect(told[0].href).toBe(`/team/queue/${id}`);
    await markRead(threadId, c.team, second.id, db);
    expect(await unreadTotal(c.team, db)).toBe(0);
    // reading never moves back
    await markRead(threadId, c.team, 1, db);
    expect(await unreadTotal(c.team, db)).toBe(0);
  });

  it('lists chats waiting for the team: the customer wrote last', async () => {
    const c = await cast();
    const id = await anEnquiry(c);
    const { threadId } = (await openThread(id, 'customer', c.meena, db))!;
    await postText(threadId, 'Is there a lower berth?', c.meena, NOW, db);
    let waiting = await chatsWaiting(c.team, later(1), db);
    expect(waiting.count).toBe(1);
    expect(waiting.items[0]).toMatchObject({ id, customer: 'Meena', preview: 'Is there a lower berth?' });
    await postText(threadId, 'Yes, L2.', c.team, later(2), db);
    waiting = await chatsWaiting(c.team, later(3), db);
    expect(waiting.count).toBe(0);
  });

  it('a system line has no author and is never unread', async () => {
    const c = await cast();
    const id = await anEnquiry(c);
    await postSystem(id, 'customer', 'Seats held until 9:41 PM', db);
    const { threadId } = (await openThread(id, 'customer', c.meena, db))!;
    const [m] = (await messagesAfter(threadId, 0, c.meena, db))!;
    expect(m).toMatchObject({ kind: 'system', body: 'Seats held until 9:41 PM', author: { id: null, side: 'system' } });
    expect(await unreadTotal(c.meena, db)).toBe(0);
  });

  it('lists the conductor his chats with agents, on his trips only', async () => {
    const c = await cast();
    const id = await agentClaimed(c);
    const { threadId } = (await openThread(id, 'conductor', c.arun, db))!;
    await postText(threadId, 'Can you hold S1?', c.arun, NOW, db);
    const list = await conductorThreads(c.ravi, db);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ threadId, enquiryId: id, agent: 'Arun', unread: 1, fromCity: 'Chennai', toCity: 'Madurai' });
    expect(await conductorThreads(c.kumar, db)).toEqual([]);
  });
});

describe('payment screenshots', () => {
  it('refuses HTML named .jpg and 10 MB, keeps a real image privately with its hash, flags the same bytes twice', async () => {
    const c = await cast();
    const id = await anEnquiry(c);
    const { threadId } = (await openThread(id, 'customer', c.meena, db))!;
    await expect(postScreenshot(threadId, file('<html></html>', 'pay.jpg'), c.meena, NOW, db)).rejects.toThrow('Only JPEG, PNG or WebP images');
    const big = new Uint8Array(10 * 1024 * 1024);
    big.set(PNG.subarray(0, 8));
    await expect(postScreenshot(threadId, file(big, 'big.png'), c.meena, NOW, db)).rejects.toThrow('Images must be under 10 MB');

    const seen: number[] = [];
    onScreenshot.push(async (m) => {
      seen.push(m.id);
    });
    const first = await postScreenshot(threadId, file(PNG, 'pay.png'), c.meena, NOW, db);
    const second = await postScreenshot(threadId, file(PNG, 'again.png'), c.meena, later(1), db);
    expect(seen).toEqual([first.id, second.id]);
    expect(first.imageUrl).toMatch(/^\/files\/payments\/[0-9a-f]{32}\.png$/);
    const [row] = await db.select().from(chatMessages).where(eq(chatMessages.id, first.id));
    expect(row.imagePath).toMatch(/^private\/payments\//);
    expect(row.imageSha256).toHaveLength(64);

    const forTeam = (await messagesAfter(threadId, 0, c.team, db))!;
    expect(forTeam.find((m) => m.id === first.id)?.duplicate).toBe(false);
    expect(forTeam.find((m) => m.id === second.id)?.duplicate).toBe(true);
    // the customer is never shown the duplicate flag
    expect((await messagesAfter(threadId, 0, c.meena, db))!.every((m) => !m.duplicate)).toBe(true);
  });

  it('the team cannot send one; the file route serves the owner and staff, and is a 404 to anyone else', async () => {
    const c = await cast();
    const id = await anEnquiry(c);
    const { threadId } = (await openThread(id, 'customer', c.meena, db))!;
    await expect(postScreenshot(threadId, file(PNG, 'pay.png'), c.team, NOW, db)).rejects.toBeInstanceOf(ChatError);
    const m = await postScreenshot(threadId, file(PNG, 'pay.png'), c.meena, NOW, db);
    const name = m.imageUrl!.split('/').pop()!;
    const own = await servePaymentFile(name, c.meena, db);
    expect(own.status).toBe(200);
    expect(own.headers.get('cache-control')).toBe('private, no-store');
    expect(own.headers.get('x-content-type-options')).toBe('nosniff');
    expect((await servePaymentFile(name, c.team, db)).status).toBe(200);
    expect((await servePaymentFile(name, c.priya, db)).status).toBe(404);
    expect((await servePaymentFile(name, c.kumar, db)).status).toBe(404);
    expect((await servePaymentFile('../crew/x.png', c.admin, db)).status).toBe(404);
  });
});

