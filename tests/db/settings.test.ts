import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { activityLog, users } from '@/lib/db/schema';
import type { Db } from '@/lib/db/client';
import { parseActivityData } from '@/lib/server/activity';
import { SETTING_DEFAULTS, SettingsError, getSettings, saveSettings } from '@/lib/server/settings';
import { closeTestDb, getTestDb, resetTestDb } from './helpers';

let db: Db;

beforeEach(async () => {
  db = await getTestDb();
  await resetTestDb(db);
});

afterAll(async () => {
  await closeTestDb();
});

async function admin() {
  const [res] = await db.insert(users).values({ role: 'admin', name: 'Owner', status: 'active' });
  return Number(res.insertId);
}

async function refusal(p: Promise<unknown>): Promise<Record<string, string>> {
  try {
    await p;
  } catch (error) {
    if (error instanceof SettingsError) return error.fields;
    throw error;
  }
  throw new Error('expected a refusal');
}

describe('settings', () => {
  it('starts with a 20 minute hold', async () => {
    expect(SETTING_DEFAULTS.holdMinutes).toBe(20);
    expect(await getSettings(db)).toEqual({ holdMinutes: 20 });
  });

  it('saves a hold time and logs the old and new values', async () => {
    const me = await admin();
    expect(await saveSettings({ holdMinutes: 30 }, me, db)).toEqual({ holdMinutes: 30 });
    expect(await getSettings(db)).toEqual({ holdMinutes: 30 });
    const log = await db.select().from(activityLog).where(eq(activityLog.action, 'change_settings'));
    expect(log).toHaveLength(1);
    expect(log[0].userId).toBe(me);
    expect(parseActivityData(log[0].data)).toEqual({ old: { holdMinutes: 20 }, new: { holdMinutes: 30 } });

    // saving it again unchanged writes no second line
    await saveSettings({ holdMinutes: 30 }, me, db);
    expect(await db.select().from(activityLog).where(eq(activityLog.action, 'change_settings'))).toHaveLength(1);
  });

  it('refuses a hold time outside 5 to 120 minutes', async () => {
    const me = await admin();
    expect((await refusal(saveSettings({ holdMinutes: 4 }, me, db))).holdMinutes).toContain('5 to 120');
    expect((await refusal(saveSettings({ holdMinutes: 121 }, me, db))).holdMinutes).toContain('5 to 120');
    expect((await refusal(saveSettings({ holdMinutes: 12.5 }, me, db))).holdMinutes).toBeTruthy();
    expect(await getSettings(db)).toEqual({ holdMinutes: 20 });
  });
});
