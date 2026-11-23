'use server';

import { revalidatePath } from 'next/cache';
import type { FareRow } from '@/lib/domain/fares';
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

type Fields = Record<string, unknown>;
const fields = (input: unknown): Fields => (input !== null && typeof input === 'object' ? (input as Fields) : {});
const whole = (value: unknown) => (typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined);
const num = (value: unknown) => (typeof value === 'number' ? value : Number.NaN);
const textOrNull = (value: unknown) => (typeof value === 'string' && value.trim() ? value.slice(0, 40) : null);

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
  const f = fields(input);
  const rows: FareRow[] = (Array.isArray(f.rows) ? f.rows : []).slice(0, 2000).map((raw) => {
    const r = fields(raw);
    return { fromSeq: num(r.fromSeq), toSeq: num(r.toSeq), seatClass: r.seatClass as FareRow['seatClass'], amountPaise: num(r.amountPaise) };
  });
  const stopIds = Array.isArray(f.stopIds) ? f.stopIds.slice(0, 200).map(num) : undefined;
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
  const f = fields(input);
  try {
    const id = await saveSurcharge(
      {
        id: f.id === undefined || f.id === null ? undefined : (whole(f.id) ?? -1),
        name: typeof f.name === 'string' ? f.name.slice(0, 400) : '',
        percent: num(f.percent),
        dateFrom: textOrNull(f.dateFrom),
        dateTo: textOrNull(f.dateTo),
        weekdays: typeof f.weekdays === 'number' ? f.weekdays : null,
        routeId: whole(f.routeId) ?? null,
        busId: whole(f.busId) ?? null,
        isActive: f.isActive !== false,
      },
      me.id,
    );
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
