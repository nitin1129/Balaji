import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { activityLog, settings, users } from '@/lib/db/schema';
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
    expect(await getSettings(db)).toEqual(SETTING_DEFAULTS);
  });

  it('saves a hold time and logs the old and new values', async () => {
    const me = await admin();
    expect((await saveSettings({ holdMinutes: 30 }, me, db)).holdMinutes).toBe(30);
    expect(await getSettings(db)).toEqual({ ...SETTING_DEFAULTS, holdMinutes: 30 });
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
    expect(await getSettings(db)).toEqual(SETTING_DEFAULTS);
  });

  it('saves one card at a time, tidied, and logs only what changed', async () => {
    const me = await admin();
    const saved = await saveSettings(
      { businessName: ' Bus  Radio Travels ', supportPhone: '+91 98400 12345', supportEmail: ' Help@BusRadio.in ', officeAddress: '', gstin: '33abcde1234f1z5' },
      me,
      db,
    );
    expect(saved).toMatchObject({ businessName: 'Bus Radio Travels', supportPhone: '9840012345', supportEmail: 'help@busradio.in', officeAddress: null, gstin: '33ABCDE1234F1Z5' });
    expect(await getSettings(db)).toEqual(saved);
    const [log] = await db.select().from(activityLog).where(eq(activityLog.action, 'change_settings'));
    // the office address was empty and stays empty: not in the log
    expect(parseActivityData(log.data)).toEqual({
      old: { businessName: 'Bus Radio', supportPhone: null, supportEmail: null, gstin: null },
      new: { businessName: 'Bus Radio Travels', supportPhone: '9840012345', supportEmail: 'help@busradio.in', gstin: '33ABCDE1234F1Z5' },
    });
  });

  it('saves the booking rules, the enquiry limits and the booking site', async () => {
    const me = await admin();
    await saveSettings({ staffMaxSeats: 4, saleCutoffMinutes: 30, requestEscalateMinutes: 15, requestEscalateUrgentMinutes: 5, requestUrgentHours: 12 }, me, db);
    await saveSettings({ enquiryMaxSeats: 4, enquiryMaxOpenPerTrip: 2, enquiryMaxOpenAhead: 5, enquiryMaxPerDay: 8, bookAheadDays: 30 }, me, db);
    await saveSettings({ noticeOn: true, noticeText: 'Pongal rush: book early.', tripRules: ['Carry an ID.', '', 'Be early.'] }, me, db);
    expect(await getSettings(db)).toEqual({
      ...SETTING_DEFAULTS,
      staffMaxSeats: 4,
      saleCutoffMinutes: 30,
      requestEscalateMinutes: 15,
      requestEscalateUrgentMinutes: 5,
      requestUrgentHours: 12,
      enquiryMaxSeats: 4,
      enquiryMaxOpenPerTrip: 2,
      enquiryMaxOpenAhead: 5,
      enquiryMaxPerDay: 8,
      bookAheadDays: 30,
      noticeOn: true,
      noticeText: 'Pongal rush: book early.',
      tripRules: ['Carry an ID.', 'Be early.'],
    });
  });

  it('refuses a whole card when one field is wrong, naming each wrong field', async () => {
    const me = await admin();
    const fields = await refusal(saveSettings({ businessName: 'Bus Radio Travels', supportPhone: '123', gstin: 'nope' }, me, db));
    expect(Object.keys(fields).sort()).toEqual(['gstin', 'supportPhone']);
    expect(await getSettings(db)).toEqual(SETTING_DEFAULTS);
  });

  it('ignores keys it does not know', async () => {
    const me = await admin();
    await saveSettings({ holdMinutes: 25, upiId: 'x@okbank' } as never, me, db);
    expect(await getSettings(db)).toEqual({ ...SETTING_DEFAULTS, holdMinutes: 25 });
  });

  it('reads a stored value of the wrong kind as the default, for every key', async () => {
    const wrong: Record<keyof typeof SETTING_DEFAULTS, unknown> = {
      holdMinutes: 'twenty',
      businessName: 7,
      supportPhone: '12',
      supportEmail: 'nobody',
      officeAddress: 42,
      gstin: 'xx',
      staffMaxSeats: 'ten',
      saleCutoffMinutes: 999,
      requestEscalateMinutes: 0,
      requestEscalateUrgentMinutes: 31,
      requestUrgentHours: 25,
      enquiryMaxSeats: 9,
      enquiryMaxOpenPerTrip: 0,
      enquiryMaxOpenAhead: 51,
      enquiryMaxPerDay: 101,
      bookAheadDays: 3,
      noticeOn: 'yes',
      noticeText: ['a'],
      tripRules: 'one line',
      enquiryClaimMinutes: 0,
      enquiryClaimMinutesSoon: 61,
      agentCommissionBps: 5001,
      upiRotation: 'on',
      proofHoldMinutes: -1,
      cancellationTiers: [{ minHours: 0, percent: 10 }],
      emailOn: 1,
      smsOn: null,
    };
    expect(Object.keys(wrong).sort()).toEqual(Object.keys(SETTING_DEFAULTS).sort());
    await db.insert(settings).values(Object.entries(wrong).map(([key, value]) => ({ key, value: { v: value } })));
    expect(await getSettings(db)).toEqual(SETTING_DEFAULTS);
  });

  it('refuses a close-to-boarding escalation longer than the usual one, against what is saved', async () => {
    const me = await admin();
    const both = await refusal(saveSettings({ requestEscalateMinutes: 5, requestEscalateUrgentMinutes: 8 }, me, db));
    expect(both).toEqual({ requestEscalateUrgentMinutes: 'Make this no longer than the usual 5 minutes.' });
    // one key alone is checked against the saved other one (10)
    const alone = await refusal(saveSettings({ requestEscalateUrgentMinutes: 12 }, me, db));
    expect(alone.requestEscalateUrgentMinutes).toContain('10 minutes');
    expect((await saveSettings({ requestEscalateMinutes: 5, requestEscalateUrgentMinutes: 5 }, me, db)).requestEscalateUrgentMinutes).toBe(5);
  });
});
