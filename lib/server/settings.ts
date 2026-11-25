import { inArray } from 'drizzle-orm';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { settings } from '@/lib/db/schema';
import { HOLD_LIMITS } from '@/lib/domain/booking';
import { logActivity } from '@/lib/server/activity';

/* The admin's settings, one `settings` row per key (its value is JSON). A key never saved reads as
   its default. Steps 6 and 8 add keys (enquiry timeouts, SMS); each comes with its own check here. */

export type Settings = {
  /** How long staff hold seats before they are let go, in minutes. */
  holdMinutes: number;
};

export const SETTING_DEFAULTS: Settings = { holdMinutes: HOLD_LIMITS.default };

type Key = keyof Settings;
const KEYS = Object.keys(SETTING_DEFAULTS) as Key[];

export class SettingsError extends Error {
  constructor(public fields: Partial<Record<Key | 'form', string>>) {
    super(Object.values(fields)[0] ?? 'Not saved');
    this.name = 'SettingsError';
  }
}

/** What is wrong with one value, or null. */
const CHECKS: Record<Key, (v: unknown) => string | null> = {
  holdMinutes: (v) =>
    typeof v === 'number' && Number.isInteger(v) && v >= HOLD_LIMITS.min && v <= HOLD_LIMITS.max
      ? null
      : `Pick a hold time from ${HOLD_LIMITS.min} to ${HOLD_LIMITS.max} minutes.`,
};

/** MariaDB keeps JSON columns as text. */
const parse = (v: unknown): unknown => {
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
};

/** The rows as they are, falling back to the defaults for any key never saved (or saved wrong). */
function fromRows(rows: { key: string; value: unknown }[]): Settings {
  const out: Settings = { ...SETTING_DEFAULTS };
  for (const key of KEYS) {
    const row = rows.find((r) => r.key === key);
    if (!row) continue;
    const value = parse(row.value);
    if (CHECKS[key](value) === null) (out as Record<Key, unknown>)[key] = value;
  }
  return out;
}

export async function getSettings(database: DbOrTx = appDb): Promise<Settings> {
  const rows = await database.select({ key: settings.key, value: settings.value }).from(settings).where(inArray(settings.key, KEYS));
  return fromRows(rows);
}

/**
 * Save some settings (admin only: the caller checks the role). Every value is checked first; a wrong
 * one throws SettingsError with a message per field and nothing is saved. Logs `change_settings` with
 * the old and new values of what changed; no change, no entry. Returns the settings as saved.
 */
export async function saveSettings(patch: Partial<Settings>, actorId: number, database: DbOrTx = appDb): Promise<Settings> {
  const given = (patch !== null && typeof patch === 'object' ? patch : {}) as Record<string, unknown>;
  const errors: Partial<Record<Key, string>> = {};
  const keys = KEYS.filter((k) => k in given);
  for (const key of keys) {
    const why = CHECKS[key](given[key]);
    if (why) errors[key] = why;
  }
  if (Object.keys(errors).length) throw new SettingsError(errors);

  return database.transaction(async (tx) => {
    // the rows that exist are locked, so two admins saving at once take turns
    const rows = await tx.select({ key: settings.key, value: settings.value }).from(settings).where(inArray(settings.key, KEYS)).for('update');
    const before = fromRows(rows);
    const changed = keys.filter((k) => before[k] !== given[k]);
    if (changed.length === 0) return before;
    const after: Settings = { ...before };
    for (const key of changed) {
      (after as Record<Key, unknown>)[key] = given[key];
      await tx
        .insert(settings)
        .values({ key, value: given[key] })
        .onDuplicateKeyUpdate({ set: { value: given[key] } });
    }
    const pick = (s: Settings) => Object.fromEntries(changed.map((k) => [k, s[k]]));
    await logActivity(actorId, 'change_settings', 'settings', null, { old: pick(before), new: pick(after) }, tx);
    return after;
  });
}
