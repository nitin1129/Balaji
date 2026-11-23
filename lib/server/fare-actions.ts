'use server';

import { revalidatePath } from 'next/cache';
import { parseFaresInput, parseSurchargeInput } from '@/lib/server/fare-input';
import { requireRole } from '@/lib/server/guard';
import { logError } from '@/lib/server/log';
import {
  FareError,
  SurchargeError,
  deleteSurcharge,
  getFareGrid,
  listSurcharges,
  saveFares,
  saveSurcharge,
  type SurchargeErrors,
  type SurchargeRow,
} from '@/lib/server/fares';

/* The /admin/fares grid and /admin/surcharges call these straight from the client. Each checks the
   person is an admin first, lets lib/server/fares check and log the change in a transaction, and
   answers with readable errors instead of throwing, so the page keeps everything as typed. */

const SERVER_TROUBLE = 'Not saved. Something went wrong on our side. Try again in a minute.';

const whole = (value: unknown) => (typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined);

function refreshAdmin() {
  revalidatePath('/admin', 'layout');
}

/* ---------- fares ---------- */

export type FaresActionResult = { ok: true; cells: Record<string, number | null> } | { ok: false; errors: Record<string, string> };

/** Save a route's grid: `rows` as { fromSeq, toSeq, seatClass, amountPaise }, `stopIds` as the page loaded them. */
export async function saveFaresAction(routeId: unknown, input: unknown): Promise<FaresActionResult> {
  const me = await requireRole('admin');
  const id = whole(routeId);
  if (!id) return { ok: false, errors: { form: 'No route with that id' } };
  const parsed = parseFaresInput(input);
  if (!parsed.ok) return { ok: false, errors: parsed.errors };
  const { rows, stopIds } = parsed;
  try {
    await saveFares(id, rows, me.id, undefined, { stopIds });
    refreshAdmin();
    const grid = await getFareGrid(id);
    return { ok: true, cells: grid?.cells ?? {} };
  } catch (error) {
    if (error instanceof FareError) return { ok: false, errors: error.fields };
    logError('Saving fares failed', error);
    return { ok: false, errors: { form: SERVER_TROUBLE } };
  }
}

/* ---------- surcharges ---------- */

export type SurchargeActionResult = { ok: true; id: number; list: SurchargeRow[] } | { ok: false; errors: SurchargeErrors };

function surchargeFailed(error: unknown): SurchargeActionResult {
  if (error instanceof SurchargeError) return { ok: false, errors: error.fields };
  logError('Surcharge change failed', error);
  return { ok: false, errors: { form: SERVER_TROUBLE } };
}

/** Add a surcharge, or change one when `id` is given. */
export async function saveSurchargeAction(input: unknown): Promise<SurchargeActionResult> {
  const me = await requireRole('admin');
  const parsed = parseSurchargeInput(input);
  if (!parsed.ok) return { ok: false, errors: parsed.errors };
  try {
    const id = await saveSurcharge(parsed.input, me.id);
    refreshAdmin();
    return { ok: true, id, list: await listSurcharges() };
  } catch (error) {
    return surchargeFailed(error);
  }
}

export async function deleteSurchargeAction(id: unknown): Promise<SurchargeActionResult> {
  const me = await requireRole('admin');
  const surchargeId = whole(id);
  if (!surchargeId) return { ok: false, errors: { form: 'That surcharge no longer exists' } };
  try {
    await deleteSurcharge(surchargeId, me.id);
    refreshAdmin();
    return { ok: true, id: surchargeId, list: await listSurcharges() };
  } catch (error) {
    return surchargeFailed(error);
  }
}
