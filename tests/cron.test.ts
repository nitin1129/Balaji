import { afterEach, describe, expect, it, vi } from 'vitest';

const holds = vi.hoisted(() => ({ sweepExpired: vi.fn() }));
vi.mock('@/lib/server/holds', () => holds);
const notices = vi.hoisted(() => ({ sweepNotices: vi.fn() }));
vi.mock('@/lib/server/notifications', () => notices);

const KEY = 'a-cron-key-long-enough-1234';

// the first test loads the route cold (Next, auth, the database client): on a busy machine that alone
// can pass the 5-second default, so allow longer
vi.setConfig({ testTimeout: 20_000 });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  holds.sweepExpired.mockReset();
  notices.sweepNotices.mockReset();
});

async function call(headers: Record<string, string> = {}) {
  const { GET } = await import('@/app/api/cron/sweep/route');
  return GET(new Request('http://localhost:3000/api/cron/sweep', { headers }));
}

describe('GET /api/cron/sweep', () => {
  it('is a 404 without the right key, and sweeps nothing', async () => {
    vi.stubEnv('CRON_SECRET', KEY);
    expect((await call()).status).toBe(404);
    expect((await call({ 'x-cron-key': 'wrong' })).status).toBe(404);
    expect((await call({ 'x-cron-key': `${KEY}x` })).status).toBe(404);
    expect(holds.sweepExpired).not.toHaveBeenCalled();
  });

  it('is a 404 when no CRON_SECRET is set, whatever is sent', async () => {
    vi.stubEnv('CRON_SECRET', '');
    expect((await call({ 'x-cron-key': '' })).status).toBe(404);
    expect((await call({ 'x-cron-key': KEY })).status).toBe(404);
    expect(holds.sweepExpired).not.toHaveBeenCalled();
  });

  it('sweeps with the right key and says what it did', async () => {
    vi.stubEnv('CRON_SECRET', KEY);
    holds.sweepExpired.mockResolvedValue({ holds: 2, requests: 1, enquiries: 0 });
    notices.sweepNotices.mockResolvedValue(1);
    const res = await call({ 'x-cron-key': KEY });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, holds: 2, requests: 1, enquiries: 0, notices: 1 });
    expect(notices.sweepNotices).toHaveBeenCalledTimes(1);
    expect(holds.sweepExpired).toHaveBeenCalledTimes(1);
    expect(holds.sweepExpired.mock.calls[0][0]).toBeInstanceOf(Date);
  });

  it('refuses a CRON_SECRET shorter than 24 characters, and the route stays a 404 with it', async () => {
    vi.stubEnv('CRON_SECRET', 'short');
    const { env } = await import('@/lib/env');
    expect(() => env.CRON_SECRET).toThrow(/CRON_SECRET/);
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await call({ 'x-cron-key': 'short' })).status).toBe(404);
    expect(quiet).toHaveBeenCalled();
    quiet.mockRestore();
    expect(holds.sweepExpired).not.toHaveBeenCalled();
  });
});
