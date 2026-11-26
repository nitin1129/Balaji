'use server';

import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/server/guard';
import { logError } from '@/lib/server/log';
import { UpiError, moveUpiId, saveUpiId, setUpiFlags, setUpiGrant } from '@/lib/server/upi';
import { saveSettings, SettingsError } from '@/lib/server/settings';

/* The UPI IDs page calls these. Each starts with requireRole; upi.ts then checks the grant and the
   lock (a locked ID is the admin's alone), whatever the page showed. Errors come back per field. */

export type UpiActionResult = { ok: true; id?: number } | { ok: false; errors: Record<string, string> };
const TROUBLE = 'Not saved. Something went wrong on our side. Try again in a minute.';

type Fields = Record<string, unknown>;
const fields = (v: unknown): Fields => (v !== null && typeof v === 'object' ? (v as Fields) : {});
const text = (v: unknown, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
const id = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : 0);

function failed(label: string, error: unknown): { ok: false; errors: Record<string, string> } {
  if (error instanceof UpiError) return { ok: false, errors: error.fields };
  if (error instanceof SettingsError) return { ok: false, errors: { form: error.message } };
  logError(label, error);
  return { ok: false, errors: { form: TROUBLE } };
}

function refresh() {
  for (const p of ['/admin/upi', '/team/upi', '/conductor/upi', '/admin/settings']) revalidatePath(p);
}

export async function saveUpiAction(input: unknown): Promise<UpiActionResult> {
  const me = await requireRole('admin', 'team', 'conductor');
  const f = fields(input);
  try {
    const saved = await saveUpiId({ id: id(f.id) || undefined, vpa: text(f.vpa, 120), payee: text(f.payee, 120), label: text(f.label, 80) }, me);
    refresh();
    return { ok: true, id: saved };
  } catch (error) {
    return failed('Saving a UPI ID failed', error);
  }
}

export async function setUpiFlagsAction(upiId: unknown, flags: unknown): Promise<UpiActionResult> {
  const me = await requireRole('admin', 'team', 'conductor');
  const f = fields(flags);
  const patch: { isActive?: boolean; isLocked?: boolean } = {};
  if (typeof f.isActive === 'boolean') patch.isActive = f.isActive;
  if (typeof f.isLocked === 'boolean') patch.isLocked = f.isLocked;
  try {
    await setUpiFlags(id(upiId), patch, me);
    refresh();
    return { ok: true };
  } catch (error) {
    return failed('Changing a UPI ID failed', error);
  }
}

export async function moveUpiAction(upiId: unknown, direction: unknown): Promise<UpiActionResult> {
  const me = await requireRole('admin', 'team', 'conductor');
  try {
    await moveUpiId(id(upiId), direction === 'up' ? 'up' : 'down', me);
    refresh();
    return { ok: true };
  } catch (error) {
    return failed('Moving a UPI ID failed', error);
  }
}

export async function setUpiGrantAction(userId: unknown, on: unknown): Promise<UpiActionResult> {
  const me = await requireRole('admin');
  try {
    await setUpiGrant(id(userId), on === true, me);
    refresh();
    revalidatePath('/admin/staff', 'layout');
    return { ok: true };
  } catch (error) {
    return failed('Changing who may edit UPI IDs failed', error);
  }
}

/** The rotation switch on the UPI page (the same setting as the Payments card). Admin only. */
export async function setRotationAction(on: unknown): Promise<UpiActionResult> {
  const me = await requireRole('admin');
  try {
    await saveSettings({ upiRotation: on === true }, me.id);
    refresh();
    return { ok: true };
  } catch (error) {
    return failed('Saving rotation failed', error);
  }
}
