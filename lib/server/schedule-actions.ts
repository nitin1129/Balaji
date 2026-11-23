'use server';

import { revalidatePath } from 'next/cache';
import { driverCanDrive } from '@/lib/server/crew-documents';
import { requireRole } from '@/lib/server/guard';
import { logError } from '@/lib/server/log';
import { ScheduleError, createSchedule, updateSchedule, type ScheduleErrors } from '@/lib/server/schedules';
import { cancelTrip, createSingleTrip, planWarnings, scheduleWarnings, setTripCrew, whereabouts } from '@/lib/server/trips';
import { daysBetween } from '@/lib/domain/documents';
import { MAX_SCHEDULE_DAYS, expandSchedule } from '@/lib/domain/schedule';

/* The /admin/schedules and /admin/trips screens call these straight from the client. Each one
   checks the person is an admin before anything else, lets lib/server/schedules and trips check and
   log the change in a transaction, and answers with readable errors instead of throwing, so the form
   keeps what was typed. Adding a driver, cleaner or conductor inline uses the crew and staff actions. */

export type ScheduleActionResult =
  | { ok: true; scheduleId: number; created: number; skipped: number }
  | { ok: false; errors: ScheduleErrors };
export type TripActionResult = { ok: true } | { ok: false; errors: ScheduleErrors };
export type DriverCheck = { ok: boolean; problems: string[] };

const SERVER_TROUBLE = 'Not saved. Something went wrong on our side. Try again in a minute.';

type Fields = Record<string, unknown>;

const fields = (input: unknown): Fields => (input !== null && typeof input === 'object' ? (input as Fields) : {});
const text = (value: unknown) => (typeof value === 'string' ? value.trim().slice(0, 20) : '');
const whole = (value: unknown): number => {
  const n = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : 0;
};
const mask = (value: unknown): number => (typeof value === 'number' && Number.isInteger(value) ? value : 0);

function failed(error: unknown): { ok: false; errors: ScheduleErrors } {
  if (error instanceof ScheduleError) return { ok: false, errors: error.fields };
  logError('Schedule change failed', error);
  return { ok: false, errors: { form: SERVER_TROUBLE } };
}

/** Schedules, trips, the routes list (buses running) and the overview all show them. */
function refreshAdmin() {
  revalidatePath('/admin', 'layout');
}

const crewFrom = (f: Fields) => ({ driverId: whole(f.driverId), conductorId: whole(f.conductorId), cleanerId: whole(f.cleanerId) || null });

export async function createScheduleAction(input: unknown): Promise<ScheduleActionResult> {
  const me = await requireRole('admin');
  const f = fields(input);
  try {
    const result = await createSchedule(
      {
        busId: whole(f.busId),
        routeId: whole(f.routeId),
        departTime: text(f.departTime),
        weekdays: mask(f.weekdays),
        dateFrom: text(f.dateFrom),
        dateTo: text(f.dateTo),
        ...crewFrom(f),
      },
      me.id,
    );
    refreshAdmin();
    return { ok: true, ...result };
  } catch (error) {
    return failed(error);
  }
}

export async function updateScheduleAction(id: unknown, input: unknown): Promise<ScheduleActionResult> {
  const me = await requireRole('admin');
  const scheduleId = whole(id);
  if (!scheduleId) return { ok: false, errors: { form: 'No schedule with that id' } };
  const f = fields(input);
  try {
    const { created } = await updateSchedule(scheduleId, { departTime: text(f.departTime), dateTo: text(f.dateTo), ...crewFrom(f) }, me.id);
    refreshAdmin();
    return { ok: true, scheduleId, created, skipped: 0 };
  } catch (error) {
    return failed(error);
  }
}

export async function setTripCrewAction(tripId: unknown, input: unknown): Promise<TripActionResult> {
  const me = await requireRole('admin');
  const id = whole(tripId);
  if (!id) return { ok: false, errors: { form: 'No trip with that id' } };
  try {
    await setTripCrew(id, crewFrom(fields(input)), me.id);
    refreshAdmin();
    return { ok: true };
  } catch (error) {
    return failed(error);
  }
}

export async function cancelTripAction(tripId: unknown): Promise<TripActionResult> {
  const me = await requireRole('admin');
  const id = whole(tripId);
  if (!id) return { ok: false, errors: { form: 'No trip with that id' } };
  try {
    await cancelTrip(id, me.id);
    refreshAdmin();
    return { ok: true };
  } catch (error) {
    return failed(error);
  }
}

/**
 * How a driver's papers stand for trips from `onDate` (and, with `until`, to that day): the form
 * shows these as it is filled in. Read only, nothing is logged.
 */
export async function checkDriverAction(driverId: unknown, onDate: unknown, until?: unknown): Promise<DriverCheck> {
  await requireRole('admin');
  const id = whole(driverId);
  const from = text(onDate);
  if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(from)) return { ok: true, problems: [] };
  try {
    const first = await driverCanDrive(id, from);
    const last = text(until);
    if (!first.ok || !/^\d{4}-\d{2}-\d{2}$/.test(last) || last <= from) return first;
    // in date on the first day but not by the last: say so, without refusing
    const end = await driverCanDrive(id, last);
    const later = end.problems.filter((p) => !first.problems.includes(p)).map((p) => `${p.replace(' expired on ', ' expires on ')}, before the last trip`);
    return { ok: true, problems: [...first.problems, ...later] };
  } catch (error) {
    logError('Driver check failed', error);
    return { ok: true, problems: [] };
  }
}

export type SingleTripResult = { ok: true; tripId: number; istDate: string } | { ok: false; errors: ScheduleErrors };

/** One trip on its own (/admin/trips/new): the same checks as a schedule's trips. */
export async function createSingleTripAction(input: unknown): Promise<SingleTripResult> {
  const me = await requireRole('admin');
  const f = fields(input);
  try {
    const istDate = text(f.istDate);
    const { tripId } = await createSingleTrip({ busId: whole(f.busId), routeId: whole(f.routeId), istDate, departTime: text(f.departTime), ...crewFrom(f) }, me.id);
    refreshAdmin();
    return { ok: true, tripId, istDate };
  } catch (error) {
    return failed(error);
  }
}

export type PlanCheck = { problems: string[]; total: number; before: { city: string; at: string } | null };

const NO_CHECK: PlanCheck = { problems: [], total: 0, before: null };

/**
 * Where the bus will be and what doesn't follow on, for trips being planned: one trip (`istDate`
 * and `departTime`) or a schedule's (`weekdays`, `dateFrom`, `dateTo`). The forms show these as
 * warnings while they are filled in. Read only, nothing is logged.
 */
export async function planCheckAction(input: unknown): Promise<PlanCheck> {
  await requireRole('admin');
  const f = fields(input);
  const busId = whole(f.busId);
  const routeId = whole(f.routeId);
  const time = text(f.departTime);
  const key = /^\d{4}-\d{2}-\d{2}$/;
  const scheduleId = whole(f.scheduleId);
  if (scheduleId) {
    // a schedule being changed: its trips still to come at the new time, its own trips left out
    try {
      const r = await scheduleWarnings(scheduleId, { departTime: time, dateTo: key.test(text(f.dateTo)) ? text(f.dateTo) : undefined });
      return { problems: r.problems, total: r.total, before: r.before ? { city: r.before.city, at: r.before.at.toISOString() } : null };
    } catch (error) {
      logError('Plan check failed', error);
      return NO_CHECK;
    }
  }
  if (!busId || !/^([01]\d|2[0-3]):([0-5]\d)$/.test(time)) return NO_CHECK;
  try {
    let at: Date[] = [];
    if (key.test(text(f.istDate))) at = expandSchedule({ departTime: time, weekdays: 127, dateFrom: text(f.istDate), dateTo: text(f.istDate) });
    else if (key.test(text(f.dateFrom)) && key.test(text(f.dateTo)) && text(f.dateTo) >= text(f.dateFrom)) {
      const days = daysBetween(text(f.dateFrom), text(f.dateTo)) + 1;
      if (days <= MAX_SCHEDULE_DAYS) at = expandSchedule({ departTime: time, weekdays: mask(f.weekdays) & 127, dateFrom: text(f.dateFrom), dateTo: text(f.dateTo) });
    }
    const now = Date.now();
    if (!routeId) {
      // no route yet: only where the bus will be
      const where = at[0] ? await whereabouts(busId, at[0]) : null;
      return { ...NO_CHECK, before: where ? { city: where.city, at: where.at.toISOString() } : null };
    }
    const result = await planWarnings(busId, routeId, at.filter((d) => d.getTime() > now));
    // a time already gone (nothing left to check) still says where the bus is by then
    const before = result.before ?? (at[0] ? await whereabouts(busId, at[0]) : null);
    return { problems: result.problems, total: result.total, before: before ? { city: before.city, at: before.at.toISOString() } : null };
  } catch (error) {
    logError('Plan check failed', error);
    return NO_CHECK;
  }
}
