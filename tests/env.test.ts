import { afterEach, describe, expect, it, vi } from 'vitest';

const KEYS = ['DATABASE_URL', 'TEST_DATABASE_URL', 'AUTH_SECRET', 'APP_URL', 'UPLOAD_DIR'];

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('env', () => {
  it('does not read or check anything until a value is used', async () => {
    for (const k of KEYS) vi.stubEnv(k, '');
    await expect(import('@/lib/env')).resolves.toBeDefined();
  });

  it('throws naming the missing variables on first use', async () => {
    for (const k of KEYS) vi.stubEnv(k, '');
    const { env } = await import('@/lib/env');
    expect(() => env.APP_URL).toThrow(/APP_URL/);
  });

  it('loads without TEST_DATABASE_URL, which only the tests need', async () => {
    for (const k of KEYS) vi.stubEnv(k, 'x');
    vi.stubEnv('APP_URL', 'http://localhost:3000');
    vi.stubEnv('TEST_DATABASE_URL', '');
    const { env } = await import('@/lib/env');
    expect(env.APP_URL).toBe('http://localhost:3000');
    expect(env.TEST_DATABASE_URL).toBeUndefined();
  });

  it('needs no RADIO_URL: the radio is the same app', async () => {
    for (const k of KEYS) vi.stubEnv(k, 'x');
    vi.stubEnv('APP_URL', 'http://localhost:3000');
    vi.stubEnv('RADIO_URL', '');
    const { env } = await import('@/lib/env');
    expect(() => env.APP_URL).not.toThrow();
    expect((env as Record<string, unknown>).RADIO_URL).toBeUndefined();
  });

  it('returns the values when all are set', async () => {
    for (const k of KEYS) vi.stubEnv(k, 'x');
    vi.stubEnv('APP_URL', 'http://localhost:3000');
    vi.stubEnv('UPLOAD_DIR', '/srv/uploads');
    const { env } = await import('@/lib/env');
    expect(env.APP_URL).toBe('http://localhost:3000');
    expect(env.UPLOAD_DIR).toBe('/srv/uploads');
  });
});
