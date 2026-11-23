'use server';

import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/server/guard';
import { logError } from '@/lib/server/log';
import {
  RouteError,
  copyReversedFares,
  createReturnRoute,
  createRoute,
  duplicateRoute,
  getRoute,
  saveRoute,
  type RouteErrors,
  type RouteStop,
  type StopInput,
} from '@/lib/server/routes';

/* The /admin/routes screens call these straight from the client. Each one checks the person is an
   admin before anything else, lets lib/server/routes check and log the change in a transaction, and
   answers with readable errors instead of throwing, so the editor keeps every stop as typed. */

export type RouteActionResult =
  | { ok: true; id: number; stops: RouteStop[]; bookedUpTo: number | null }
  | { ok: false; errors: RouteErrors };

const SERVER_TROUBLE = 'Not saved. Something went wrong on our side. Try again in a minute.';
const NO_ROUTE = 'No route with that id';

type Fields = Record<string, unknown>;

/** Whatever the client sent, as an object of fields: a Server Action can be called with anything. */
const fields = (input: unknown): Fields => (input !== null && typeof input === 'object' ? (input as Fields) : {});
const text = (value: unknown) => (typeof value === 'string' ? value.slice(0, 400) : '');
const whole = (value: unknown) => {
  const n = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : undefined;
};

/** The stops as sent, each reduced to what a stop is; anything odd is left for saveRoute to refuse. */
function stopsFrom(value: unknown): StopInput[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 100).map((raw) => {
    const s = fields(raw);
    return {
      id: whole(s.id),
      city: text(s.city),
      point: text(s.point),
      minutesFromStart: typeof s.minutesFromStart === 'number' ? s.minutesFromStart : Number.NaN,
    };
  });
}

function failed(error: unknown): RouteActionResult {
  if (error instanceof RouteError) return { ok: false, errors: error.fields };
  logError('Route change failed', error);
  return { ok: false, errors: { form: SERVER_TROUBLE } };
}

/** The routes list, the overview's checklist and recent activity, and (later) fares and schedules show them. */
function refreshAdmin() {
  revalidatePath('/admin', 'layout');
}

/** The stops as saved, with their ids: the editor carries on from these. */
async function saved(id: number): Promise<RouteActionResult> {
  const route = await getRoute(id);
  return { ok: true, id, stops: route?.stops ?? [], bookedUpTo: route?.bookedUpTo ?? null };
}

export async function createRouteAction(input: unknown): Promise<RouteActionResult> {
  const me = await requireRole('admin');
  const f = fields(input);
  try {
    const id = await createRoute({ name: text(f.name), stops: stopsFrom(f.stops) }, me.id);
    refreshAdmin();
    return await saved(id);
  } catch (error) {
    return failed(error);
  }
}

export async function saveRouteAction(id: unknown, input: unknown): Promise<RouteActionResult> {
  const me = await requireRole('admin');
  const routeId = whole(id);
  if (!routeId) return { ok: false, errors: { form: NO_ROUTE } };
  const f = fields(input);
  try {
    await saveRoute(routeId, { name: text(f.name), isActive: f.isActive !== false, stops: stopsFrom(f.stops) }, me.id);
    refreshAdmin();
    return await saved(routeId);
  } catch (error) {
    return failed(error);
  }
}

export type MadeRouteResult = { ok: true; id: number; name: string } | { ok: false; error: string };

async function made(id: number): Promise<MadeRouteResult> {
  const route = await getRoute(id);
  return { ok: true, id, name: route?.name ?? 'The new route' };
}

function refused(error: unknown): { ok: false; error: string } {
  if (error instanceof RouteError) return { ok: false, error: error.message };
  logError('Route copy failed', error);
  return { ok: false, error: SERVER_TROUBLE };
}

/** The way back of a route, made from its stops reversed. */
export async function createReturnRouteAction(routeId: unknown): Promise<MadeRouteResult> {
  const me = await requireRole('admin');
  const id = whole(routeId);
  if (!id) return { ok: false, error: NO_ROUTE };
  try {
    const back = await createReturnRoute(id, me.id);
    refreshAdmin();
    return await made(back);
  } catch (error) {
    return refused(error);
  }
}

/** A copy of a route, to change into another (a new destination, other drop points). */
export async function duplicateRouteAction(routeId: unknown): Promise<MadeRouteResult> {
  const me = await requireRole('admin');
  const id = whole(routeId);
  if (!id) return { ok: false, error: NO_ROUTE };
  try {
    const copy = await duplicateRoute(id, me.id);
    refreshAdmin();
    return await made(copy);
  } catch (error) {
    return refused(error);
  }
}

/** A return route's fares, copied from the route it reverses. */
export async function copyReversedFaresAction(fromRouteId: unknown, toRouteId: unknown): Promise<{ ok: true; copied: number } | { ok: false; error: string }> {
  const me = await requireRole('admin');
  const from = whole(fromRouteId);
  const to = whole(toRouteId);
  if (!from || !to) return { ok: false, error: NO_ROUTE };
  try {
    const copied = await copyReversedFares(from, to, me.id);
    refreshAdmin();
    return { ok: true, copied };
  } catch (error) {
    return refused(error);
  }
}
