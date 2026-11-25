import { inArray } from 'drizzle-orm';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { settings } from '@/lib/db/schema';
import { SETTING_DEFAULTS, SETTING_KEYS, cleanSetting, type PublicSettings, type SettingKey, type Settings } from '@/lib/domain/settings';
import { logActivity } from '@/lib/server/activity';

/* The admin's settings, one `settings` row per key. The keys, defaults and checks live in
   lib/domain/settings.ts (the settings page checks with the same rules as it is typed); this file
   reads and writes them. A key never saved, or saved in a form its check no longer takes, reads as
   its default. Steps 6 to 8 add keys (agents, UPI, cancellations, messages). */

export { SETTING_DEFAULTS, type Settings };

type Key = SettingKey;

export class SettingsError extends Error {
  constructor(public fields: Partial<Record<Key | 'form', string>>) {
    super(Object.values(fields)[0] ?? 'Not saved');
    this.name = 'SettingsError';
  }
}

/*
 * How a value is stored: `{ "v": value }`. MySQL hands a JSON column back parsed and MariaDB hands it
 * back as text, so a bare JSON string ("9840012345") could not be told from text that needs parsing;
 * inside an object it always can. Rows saved bare before (holdMinutes, step 5 task 1) still read.
 */
const wrap = (value: unknown) => ({ v: value });

function unwrap(raw: unknown): unknown {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return raw;
    }
  }
  if (value !== null && typeof value === 'object' && !Array.isArray(value) && 'v' in value) return (value as { v: unknown }).v;
  return value;
}

/** The rows as they are, falling back to the defaults for any key never saved (or saved wrong). */
function fromRows(rows: { key: string; value: unknown }[]): Settings {
  const out: Settings = { ...SETTING_DEFAULTS };
  for (const key of SETTING_KEYS) {
    const row = rows.find((r) => r.key === key);
    if (!row) continue;
    const r = cleanSetting(key, unwrap(row.value));
    if (r.ok) (out as Record<Key, unknown>)[key] = r.value;
  }
  return out;
}

export async function getSettings(database: DbOrTx = appDb): Promise<Settings> {
  const rows = await database.select({ key: settings.key, value: settings.value }).from(settings).where(inArray(settings.key, SETTING_KEYS));
  return fromRows(rows);
}

/** What a customer page may know: no staff rules leave the server through it. */
export async function getPublicSettings(database: DbOrTx = appDb): Promise<PublicSettings> {
  const s = await getSettings(database);
  return {
    businessName: s.businessName,
    supportPhone: s.supportPhone,
    supportEmail: s.supportEmail,
    officeAddress: s.officeAddress,
    gstin: s.gstin,
    noticeOn: s.noticeOn,
    noticeText: s.noticeText,
    tripRules: s.tripRules,
    enquiryMaxSeats: s.enquiryMaxSeats,
    bookAheadDays: s.bookAheadDays,
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Save some settings (admin only: the caller checks the role), usually one card's keys. Every value
 * is tidied and checked first; any wrong one throws SettingsError with a message per field and
 * nothing is saved. Unknown keys are ignored. Logs `change_settings` with the old and new values of
 * what changed (none of these is a secret); no change, no entry. Returns all the settings as saved.
 */
export async function saveSettings(patch: Partial<Settings>, actorId: number, database: DbOrTx = appDb): Promise<Settings> {
  const given = (patch !== null && typeof patch === 'object' ? patch : {}) as Record<string, unknown>;
  const errors: Partial<Record<Key, string>> = {};
  const clean: Partial<Record<Key, unknown>> = {};
  const keys = SETTING_KEYS.filter((k) => k in given);
  for (const key of keys) {
    const r = cleanSetting(key, given[key]);
    if (r.ok) clean[key] = r.value;
    else errors[key] = r.error;
  }
  if (Object.keys(errors).length) throw new SettingsError(errors);

  return database.transaction(async (tx) => {
    // the rows that exist are locked, so two admins saving at once take turns
    const rows = await tx.select({ key: settings.key, value: settings.value }).from(settings).where(inArray(settings.key, SETTING_KEYS)).for('update');
    const before = fromRows(rows);
    const changed = keys.filter((k) => !same(before[k], clean[k]));
    if (changed.length === 0) return before;
    const after: Settings = { ...before };
    for (const key of changed) {
      (after as Record<Key, unknown>)[key] = clean[key];
      await tx
        .insert(settings)
        .values({ key, value: wrap(clean[key]) })
        .onDuplicateKeyUpdate({ set: { value: wrap(clean[key]) } });
    }
    const pick = (s: Settings) => Object.fromEntries(changed.map((k) => [k, s[k]]));
    await logActivity(actorId, 'change_settings', 'settings', null, { old: pick(before), new: pick(after) }, tx);
    return after;
  });
}
