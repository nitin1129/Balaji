'use server';

import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/server/guard';
import { logError } from '@/lib/server/log';
import { SettingsError, saveSettings, type Settings } from '@/lib/server/settings';

/* /admin/settings saves through here: admin only, checked first; readable errors per field
   instead of a throw, so the card keeps what was typed. */

export type SettingsActionResult = { ok: true; settings: Settings } | { ok: false; errors: Record<string, string> };

const SERVER_TROUBLE = 'Not saved. Something went wrong on our side. Try again in a minute.';

export async function saveSettingsAction(input: unknown): Promise<SettingsActionResult> {
  const me = await requireRole('admin');
  const f = input !== null && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const patch: Partial<Settings> = {};
  if ('holdMinutes' in f) {
    const raw = f.holdMinutes;
    const n = typeof raw === 'string' && raw.trim() ? Number(raw) : raw;
    // a wrong value goes through as it is: saveSettings refuses it with the range
    patch.holdMinutes = n as number;
  }
  try {
    const settings = await saveSettings(patch, me.id);
    revalidatePath('/admin/settings');
    return { ok: true, settings };
  } catch (error) {
    if (error instanceof SettingsError) return { ok: false, errors: error.fields as Record<string, string> };
    logError('Saving settings failed', error);
    return { ok: false, errors: { form: SERVER_TROUBLE } };
  }
}
