'use server';

import { revalidatePath } from 'next/cache';
import { NUMBER_LIMITS, SETTING_GROUPS, type SettingGroup, type SettingKey } from '@/lib/domain/settings';
import { requireRole } from '@/lib/server/guard';
import { logError } from '@/lib/server/log';
import { SettingsError, saveSettings, type Settings } from '@/lib/server/settings';

/* /admin/settings saves one card at a time through here: admin only, checked first; only that card's
   keys are taken from what the browser sent, each turned into its kind (whole numbers from the
   number fields, the trip rules from one line each); saveSettings tidies, checks and logs them.
   Readable errors per field come back instead of a throw, so the card keeps what was typed. */

export type SettingsActionResult = { ok: true; settings: Settings } | { ok: false; errors: Record<string, string> };

const SERVER_TROUBLE = 'Not saved. Something went wrong on our side. Try again in a minute.';

const isGroup = (g: unknown): g is SettingGroup => typeof g === 'string' && Object.prototype.hasOwnProperty.call(SETTING_GROUPS, g);
const isNumberKey = (k: SettingKey) => k in NUMBER_LIMITS;

/** One field as the browser sent it, in the kind its check takes (a wrong one is passed on as it is, and refused there). */
function readField(key: SettingKey, raw: unknown): unknown {
  if (isNumberKey(key)) {
    const t = typeof raw === 'string' ? raw.trim() : raw;
    return typeof t === 'string' && /^\d{1,6}$/.test(t) ? Number(t) : t;
  }
  if (key === 'tripRules') return typeof raw === 'string' ? raw.slice(0, 5000).split(/\r?\n/) : raw;
  if (typeof raw === 'string') return raw.slice(0, 1000);
  return raw;
}

export async function saveSettingsAction(group: unknown, input: unknown): Promise<SettingsActionResult> {
  const me = await requireRole('admin');
  if (!isGroup(group)) return { ok: false, errors: { form: 'Not saved: that is not a settings card.' } };
  const f = input !== null && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const patch: Record<string, unknown> = {};
  for (const key of SETTING_GROUPS[group] as readonly SettingKey[]) {
    if (key in f) patch[key] = readField(key, f[key]);
  }
  try {
    const settings = await saveSettings(patch as Partial<Settings>, me.id);
    // the settings reach the staff desks and every booking page
    revalidatePath('/admin', 'layout');
    revalidatePath('/team', 'layout');
    revalidatePath('/conductor', 'layout');
    revalidatePath('/book');
    revalidatePath('/search');
    revalidatePath('/trip/[id]', 'page');
    return { ok: true, settings };
  } catch (error) {
    if (error instanceof SettingsError) return { ok: false, errors: error.fields as Record<string, string> };
    logError('Saving settings failed', error);
    return { ok: false, errors: { form: SERVER_TROUBLE } };
  }
}
