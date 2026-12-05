import { afterEach, describe, expect, it, vi } from 'vitest';
import { listenerDrift } from '@/lib/domain/listener-drift';
import { _resetListeners, checkIn, liveCount, shownCount } from '@/lib/server/listeners';

const user = vi.hoisted(() => ({ current: null as null | { role: string } }));
vi.mock('@/lib/server/guard', () => ({ currentUser: async () => user.current }));

afterEach(() => {
  _resetListeners();
  user.current = null;
});

describe('listenerDrift', () => {
  it('is always three digits', () => {
    for (let ms = 0; ms < 3 * 24 * 3600_000; ms += 61_000) {
      const d = listenerDrift(ms);
      expect(d).toBeGreaterThanOrEqual(100);
      expect(d).toBeLessThanOrEqual(999);
    }
  });

  it('is the same for everyone at the same moment, and glides rather than jumps', () => {
    const t = Date.UTC(2026, 11, 5, 12, 0, 0);
    expect(listenerDrift(t)).toBe(listenerDrift(t));
    let worst = 0;
    for (let ms = t; ms < t + 24 * 3600_000; ms += 30_000) worst = Math.max(worst, Math.abs(listenerDrift(ms + 30_000) - listenerDrift(ms)));
    expect(worst).toBeLessThan(50);
  });
});

describe('live count', () => {
  it('counts each page once, and drops one not heard from for 70 seconds', () => {
    const t = 1_000_000;
    expect(checkIn('abcdefghijkl0001', t)).toBe(true);
    expect(checkIn('abcdefghijkl0002', t)).toBe(true);
    expect(checkIn('abcdefghijkl0001', t + 30_000)).toBe(true);
    expect(liveCount(t + 30_000)).toBe(2);
    expect(liveCount(t + 80_000)).toBe(1);
    expect(liveCount(t + 101_000)).toBe(0);
  });

  it('ignores ids that are not ours', () => {
    expect(checkIn('short')).toBe(false);
    expect(checkIn('<script>alert(1)</script>')).toBe(false);
    expect(checkIn(42)).toBe(false);
    expect(liveCount()).toBe(0);
  });

  it('shows the real count plus the drift', () => {
    const t = Date.now();
    checkIn('abcdefghijkl0003', t);
    expect(shownCount(t)).toBe(1 + listenerDrift(t));
  });
});

describe('GET/POST /api/radio/listeners', () => {
  it('gives everyone the shown count only, and an admin the real one too', async () => {
    const { POST, GET } = await import('@/app/api/radio/listeners/route');
    const res = await POST(new Request('http://x/api/radio/listeners', { method: 'POST', body: 'abcdefghijkl0004' }));
    const body = await res.json();
    expect(body.real).toBeUndefined();
    expect(body.count).toBeGreaterThanOrEqual(101);

    user.current = { role: 'admin' };
    const admin = await (await GET(new Request('http://x/api/radio/listeners'))).json();
    expect(admin.real).toBe(1);
    expect(admin.count - admin.real).toBeGreaterThanOrEqual(100);

    user.current = { role: 'team' };
    expect((await (await GET(new Request('http://x/api/radio/listeners'))).json()).real).toBeUndefined();
  });
});
