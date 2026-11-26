import { afterEach, describe, expect, it, vi } from 'vitest';

/* The chat, badge, notice and screenshot routes, with the session and the data mocked: who gets a
   401, a 404 or the data, and that nothing is cached. The data rules themselves are in tests/db. */

const guard = vi.hoisted(() => ({ currentUser: vi.fn() }));
vi.mock('@/lib/server/guard', () => guard);

const chat = vi.hoisted(() => ({
  canUseThread: vi.fn(),
  messagesAfter: vi.fn(),
  markRead: vi.fn(),
  unreadTotal: vi.fn(),
  servePaymentFile: vi.fn(),
}));
vi.mock('@/lib/server/chat', () => chat);

const notices = vi.hoisted(() => ({ navBadges: vi.fn(), unreadNotices: vi.fn(), listNotices: vi.fn(), markNoticesRead: vi.fn() }));
vi.mock('@/lib/server/notifications', () => notices);

const ASHA = { id: 20, role: 'team', name: 'Asha', busId: null };
const MEENA = { id: 1, role: 'customer', name: 'Meena', busId: null };

afterEach(() => {
  vi.resetAllMocks();
});

const params = <T,>(p: T) => ({ params: Promise.resolve(p) });

describe('GET /api/chat/[threadId]', () => {
  const get = async (url: string, threadId: string) => {
    const { GET } = await import('@/app/api/chat/[threadId]/route');
    return GET(new Request(url), params({ threadId }));
  };

  it('is a 401 signed out, and reads nothing', async () => {
    guard.currentUser.mockResolvedValue(null);
    const res = await get('http://x/api/chat/5', '5');
    expect(res.status).toBe(401);
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(chat.canUseThread).not.toHaveBeenCalled();
  });

  it('is a 404 for a thread the viewer may not use, or a bad id', async () => {
    guard.currentUser.mockResolvedValue(MEENA);
    chat.canUseThread.mockResolvedValue(null);
    expect((await get('http://x/api/chat/5', '5')).status).toBe(404);
    expect((await get('http://x/api/chat/abc', 'abc')).status).toBe(404);
    expect(chat.messagesAfter).not.toHaveBeenCalled();
  });

  it('returns the newer messages and marks them read only when seen', async () => {
    guard.currentUser.mockResolvedValue(ASHA);
    chat.canUseThread.mockResolvedValue('write');
    chat.messagesAfter.mockResolvedValue([{ id: 41 }, { id: 42 }]);
    const res = await get('http://x/api/chat/5?after=40&seen=1', '5');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ access: 'write', messages: [{ id: 41 }, { id: 42 }] });
    expect(chat.messagesAfter).toHaveBeenCalledWith(5, 40, ASHA);
    expect(chat.markRead).toHaveBeenCalledWith(5, ASHA, 42);

    chat.markRead.mockClear();
    await get('http://x/api/chat/5?after=40', '5');
    expect(chat.markRead).not.toHaveBeenCalled();
  });
});

describe('GET /api/badges', () => {
  it('is a 401 signed out', async () => {
    guard.currentUser.mockResolvedValue(null);
    const { GET } = await import('@/app/api/badges/route');
    expect((await GET()).status).toBe(401);
    expect(notices.navBadges).not.toHaveBeenCalled();
  });

  it('gives staff their own counts and a customer their unread chats', async () => {
    const { GET } = await import('@/app/api/badges/route');
    guard.currentUser.mockResolvedValue(ASHA);
    notices.navBadges.mockResolvedValue({ queue: 2 });
    notices.unreadNotices.mockResolvedValue(3);
    expect(await (await GET()).json()).toEqual({ nav: { queue: 2 }, notices: 3, chats: 0 });
    expect(notices.navBadges).toHaveBeenCalledWith(ASHA);

    guard.currentUser.mockResolvedValue(MEENA);
    chat.unreadTotal.mockResolvedValue(1);
    expect(await (await GET()).json()).toEqual({ nav: {}, notices: 0, chats: 1 });
  });
});

describe('/api/notifications', () => {
  it('is a 401 signed out', async () => {
    guard.currentUser.mockResolvedValue(null);
    const { GET, POST } = await import('@/app/api/notifications/route');
    expect((await GET()).status).toBe(401);
    expect((await POST(new Request('http://x/api/notifications', { method: 'POST', body: '{}' }))).status).toBe(401);
  });

  it('refuses a POST from another site', async () => {
    guard.currentUser.mockResolvedValue(ASHA);
    const { POST } = await import('@/app/api/notifications/route');
    const res = await POST(
      new Request('http://bus.test/api/notifications', { method: 'POST', headers: { origin: 'https://evil.example', host: 'bus.test' }, body: JSON.stringify({ all: true }) }),
    );
    expect(res.status).toBe(403);
    expect(notices.markNoticesRead).not.toHaveBeenCalled();
  });

  it('marks the viewer’s own notices read', async () => {
    guard.currentUser.mockResolvedValue(ASHA);
    notices.listNotices.mockResolvedValue({ items: [], unread: 0 });
    const { POST } = await import('@/app/api/notifications/route');
    const res = await POST(
      new Request('http://bus.test/api/notifications', { method: 'POST', headers: { origin: 'http://bus.test', host: 'bus.test' }, body: JSON.stringify({ ids: [4, 'x', 5] }) }),
    );
    expect(res.status).toBe(200);
    expect(notices.markNoticesRead).toHaveBeenCalledWith(ASHA, [4, 5]);
  });
});

describe('GET /files/payments/[...path]', () => {
  const get = async (path: string[]) => {
    const { GET } = await import('@/app/files/payments/[...path]/route');
    return GET(new Request('http://x/files/payments/a'), params({ path }));
  };

  it('is a 401 signed out, and never looks for the file', async () => {
    guard.currentUser.mockResolvedValue(null);
    const res = await get(['0123456789abcdef0123456789abcdef.png']);
    expect(res.status).toBe(401);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(chat.servePaymentFile).not.toHaveBeenCalled();
  });

  it('is a 404 for a nested path, and hands a single name to the access check', async () => {
    guard.currentUser.mockResolvedValue(MEENA);
    expect((await get(['..', 'crew', 'x.png'])).status).toBe(404);
    chat.servePaymentFile.mockResolvedValue(new Response('img', { status: 200 }));
    expect((await get(['0123456789abcdef0123456789abcdef.png'])).status).toBe(200);
    expect(chat.servePaymentFile).toHaveBeenCalledWith('0123456789abcdef0123456789abcdef.png', MEENA);
  });
});
