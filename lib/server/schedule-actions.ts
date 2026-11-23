'use server';

import { revalidatePath } from 'next/cache';
import { driverCanDrive } from '@/lib/server/crew-documents';
import { requireRole } from '@/lib/server/guard';
import { logError } from '@/lib/server/log';
import { ScheduleError, createSchedule, updateSchedule, type ScheduleErrors } from '@/lib/server/schedules';
import { cancelTrip, setTripCrew } from '@/lib/server/trips';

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
