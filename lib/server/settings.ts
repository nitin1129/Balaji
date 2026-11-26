import { inArray } from 'drizzle-orm';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { settings } from '@/lib/db/schema';
import { cache } from 'react';
import { DEFAULT_REFUND_TIERS, SETTING_DEFAULTS, SETTING_KEYS, checkRefundTiers, cleanSetting, settingsFromRows, type PublicSettings, type RefundTier, type SettingKey, type Settings } from '@/lib/domain/settings';
import { logActivity } from '@/lib/server/activity';

/* The admin's settings, one `settings` row per key. The keys, defaults and checks live in
   lib/domain/settings.ts (the settings page checks with the same rules as it is typed); this file
   reads and writes them. A key never saved, or saved in a form its check no longer takes, reads as
   its default. Steps 6 to 8's keys (routing, agents, payments, cancellation, messages) are in; the
   cards that edit them come with each area (docs/superpowers/plans/2026-11-26-contracts.md). */

export { DEFAULT_REFUND_TIERS, SETTING_DEFAULTS, checkRefundTiers, type RefundTier, type Settings };

type Key = SettingKey;

export class SettingsError extends Error {
  constructor(public fields: Partial<Record<Key | 'form', string>>) {
    super(Object.values(fields)[0] ?? 'Not saved');
    this.name = 'SettingsError';
  }
}

/** How a value is stored (settingsFromRows reads it back; see unwrapStored). */
const wrap = (value: unknown) => ({ v: value });

async function readSettings(database: DbOrTx): Promise<Settings> {
  const rows = await database.select({ key: settings.key, value: settings.value }).from(settings).where(inArray(settings.key, SETTING_KEYS));
  return settingsFromRows(rows);
}

/** One read per request for page renders (React's cache): a page, its footer and its search share it. */
const readOncePerRequest = cache(() => readSettings(appDb));

/**
 * The settings. From the app's database during a page render, read once per request; from a
 * transaction (or any other handle, the tests' own), read fresh each time.
 */
export async function getSettings(database: DbOrTx = appDb): Promise<Settings> {
  return database === appDb ? readOncePerRequest() : readSettings(database);
}

/** What a customer page may know: no staff rules leave the server through it. Read once per request like getSettings. */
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

  const save = () =>
    database.transaction(async (tx) => {
      // the rows that exist are locked, so two admins saving at once take turns
      const rows = await tx.select({ key: settings.key, value: settings.value }).from(settings).where(inArray(settings.key, SETTING_KEYS)).for('update');
      const before = settingsFromRows(rows);
      // across fields, against what is saved: a close-to-boarding escalation is never the longer one
      const usual = (clean.requestEscalateMinutes ?? before.requestEscalateMinutes) as number;
      const urgent = (clean.requestEscalateUrgentMinutes ?? before.requestEscalateUrgentMinutes) as number;
      if (('requestEscalateMinutes' in clean || 'requestEscalateUrgentMinutes' in clean) && urgent > usual) {
        throw new SettingsError({ requestEscalateUrgentMinutes: `Make this no longer than the usual ${usual} ${usual === 1 ? 'minute' : 'minutes'}.` });
      }
      // the same for enquiries: agents never get longer when boarding is today or tomorrow
      const claim = (clean.enquiryClaimMinutes ?? before.enquiryClaimMinutes) as number;
      const claimSoon = (clean.enquiryClaimMinutesSoon ?? before.enquiryClaimMinutesSoon) as number;
      if (('enquiryClaimMinutes' in clean || 'enquiryClaimMinutesSoon' in clean) && claimSoon > claim) {
        throw new SettingsError({ enquiryClaimMinutesSoon: `Make this no longer than the usual ${claim} ${claim === 1 ? 'minute' : 'minutes'}.` });
      }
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
  try {
    return await save();
  } catch (error) {
    // two saves crossing (rows that did not exist yet are inserted, not locked) can deadlock: once more
    if (errnoOf(error) !== DEADLOCK) throw error;
    return save();
  }
}

const DEADLOCK = 1213;

/** The MySQL error number somewhere in an error's causes (Drizzle wraps the driver's error). */
function errnoOf(error: unknown): number | null {
  for (let e: unknown = error, depth = 0; e && depth < 4; e = (e as { cause?: unknown }).cause, depth++) {
    const n = (e as { errno?: unknown }).errno;
    if (typeof n === 'number') return n;
  }
  return null;
}
