import { and, asc, eq, gt, gte, inArray, isNull, lt, max, ne, notInArray, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { buses, crew, routes, schedules, seatLegs, stops, trips, users } from '@/lib/db/schema';
import { addDays, daysBetween, formatDateKey, isDateKey } from '@/lib/domain/documents';
import { formatDuration } from '@/lib/domain/routes';
import { MAX_SCHEDULE_DAYS, expandSchedule } from '@/lib/domain/schedule';
import { formatIstDate, formatIstTime, istDateKey } from '@/lib/format';
import { logActivity } from '@/lib/server/activity';
import { driverCanDrive } from '@/lib/server/crew-documents';
import { listRoutes, type RouteSummary } from '@/lib/server/routes';
import { duplicateKey } from '@/lib/server/users';

/* Schedules: a bus put on a route at a time of day, on some days of the week, between two dates,
   with the people who work it. Saving one makes its trips (stored in UTC, one per day it runs) with
   the crew copied onto each, so one trip's driver can later change without touching the rest. A bus
   is never on two trips at once: a schedule whose trips would overlap another trip of that bus (by
   the routes' durations) is refused, checked while the bus row is locked so two admins can't race
   into a clash. Only an admin changes them, from /admin/schedules. Every function takes the person
   making the change (for the activity log) and the database last, defaulting to the app's own. */

export type ScheduleInput = {
  busId: number;
  routeId: number;
  /** HH:MM, India time. */
  departTime: string;
  /** Sun=1 ... Sat=64. */
  weekdays: number;
  /** YYYY-MM-DD, India dates, both included. */
  dateFrom: string;
  dateTo: string;
  driverId: number;
  conductorId: number;
  cleanerId?: number | null;
};

/** What can change once a schedule exists: its time, a later last day, and the crew. */
export type ScheduleUpdateInput = Pick<ScheduleInput, 'departTime' | 'dateTo' | 'driverId' | 'conductorId' | 'cleanerId'>;

export type CrewInput = { driverId: number; conductorId: number; cleanerId?: number | null };

export type ScheduleField =
  | 'busId'
  | 'routeId'
  | 'departTime'
  | 'weekdays'
  | 'dateFrom'
  | 'dateTo'
  | 'driverId'
  | 'conductorId'
  | 'cleanerId'
  | 'istDate'
  | 'form';
export type ScheduleErrors = Partial<Record<ScheduleField, string>>;

/** A change that cannot go through, with every field that needs fixing. The message is the first of them. */
export class ScheduleError extends Error {
  readonly fields: ScheduleErrors;

  constructor(fields: ScheduleErrors) {
    super(Object.values(fields)[0] ?? 'That schedule could not be saved');
    this.name = 'ScheduleError';
    this.fields = fields;
  }
}

export const failSchedule = (field: ScheduleField, message: string): never => {
  throw new ScheduleError({ [field]: message });
};

const NO_SCHEDULE = 'No schedule with that id';
const TOO_LONG = `Keep it to ${MAX_SCHEDULE_DAYS} days at a time. You can extend it later.`;

export const isId = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
export const isTime = (t: unknown): t is string => typeof t === 'string' && /^([01]\d|2[0-3]):([0-5]\d)$/.test(t);

/** A real calendar day written YYYY-MM-DD: the one check, from lib/domain/documents (2026-02-30 is not one). */
export { isDateKey };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/* ---------- the crew ---------- */

/**
 * The people for a trip on `onDate`: an active driver whose licence has not run out by then (no
 * licence on file, or an expired PSV badge, is only a warning, shown by the form), an active
 * conductor, and a cleaner only if one is given. Throws with every problem at once.
 */
export async function checkCrew(
  input: CrewInput,
  onDate: string,
  database: DbOrTx,
  lastDate?: string,
  /** How the last day reads in the refusal: "the last trip arrives on" (a schedule) or "the trip arrives on" (one trip). */
  lastWords = 'the last trip arrives on',
): Promise<{ driverId: number; conductorId: number; cleanerId: number | null }> {
  const errors: ScheduleErrors = {};
  // their rows locked, in one order everywhere (after the bus): two saves can't book one person twice
  const crewIds = [input.driverId, input.cleanerId].filter(isId);
  if (crewIds.length) await database.select({ id: crew.id }).from(crew).where(inArray(crew.id, crewIds)).orderBy(asc(crew.id)).for('update');
  if (isId(input.conductorId)) await database.select({ id: users.id }).from(users).where(eq(users.id, input.conductorId)).for('update');

  if (!isId(input.driverId)) errors.driverId = 'Choose the driver';
  else {
    const can = await driverCanDrive(input.driverId, onDate, database);
    if (!can.ok) errors.driverId = can.problems[0] ?? 'Choose another driver';
    else if (lastDate && lastDate > onDate) {
      // the licence has to last to the final trip, not just the first
      const end = await driverCanDrive(input.driverId, lastDate, database);
      const lapse = end.ok ? undefined : end.problems.find((p) => p.startsWith('Driving licence expired on '));
      if (lapse) errors.driverId = `${lapse.replace('expired on', 'runs out on')}, before ${lastWords} ${formatDateKey(lastDate)}`;
    }
  }

  if (!isId(input.conductorId)) errors.conductorId = 'Choose the conductor';
  else {
    const [c] = await database.select({ name: users.name, role: users.role, status: users.status }).from(users).where(eq(users.id, input.conductorId)).limit(1);
    if (!c) errors.conductorId = 'That conductor is no longer there. Choose another.';
    else if (c.role !== 'conductor') errors.conductorId = `${c.name} is not a conductor`;
    else if (c.status !== 'active') errors.conductorId = `${c.name} is disabled`;
  }

  let cleanerId: number | null = null;
  if (input.cleanerId !== null && input.cleanerId !== undefined && input.cleanerId !== 0) {
    if (!isId(input.cleanerId)) errors.cleanerId = 'Choose the cleaner, or none';
    else {
      const [c] = await database.select({ name: crew.name, role: crew.role, status: crew.status }).from(crew).where(eq(crew.id, input.cleanerId)).limit(1);
      if (!c) errors.cleanerId = 'That cleaner is no longer there. Choose another.';
      else if (c.role !== 'cleaner') errors.cleanerId = `${c.name} is not a cleaner`;
      else if (c.status !== 'active') errors.cleanerId = `${c.name} is disabled`;
      else cleanerId = input.cleanerId;
    }
  }

  if (Object.keys(errors).length > 0) throw new ScheduleError(errors);
  return { driverId: input.driverId, conductorId: input.conductorId, cleanerId };
}

/* ---------- the bus and the route ---------- */

/** Lock the bus row: every schedule change for one bus is taken one after the other from here on. */
export async function lockBus(busId: number, database: DbOrTx) {
  const [bus] = isId(busId)
    ? await database.select({ id: buses.id, code: buses.code, isActive: buses.isActive }).from(buses).where(eq(buses.id, busId)).for('update')
    : [];
  return bus ?? null;
}

/** Minutes from the first stop to the last, per route. */
export async function routeDurations(routeIds: number[], database: DbOrTx): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  if (routeIds.length === 0) return out;
  const rows = await database
    .select({ routeId: stops.routeId, minutes: max(stops.minutesFromStart) })
    .from(stops)
    .where(inArray(stops.routeId, [...new Set(routeIds)]))
    .groupBy(stops.routeId);
  for (const r of rows) out.set(r.routeId, Number(r.minutes ?? 0));
  return out;
}

/**
 * A route, share-locked (after the bus), with its stops read as they stand now: a route edit that
 * makes the journey longer waits for this save, or this save waits for it and sees the new times.
 */
export async function lockRoute(routeId: number, database: DbOrTx) {
  const [route] = isId(routeId)
    ? await database.select({ id: routes.id, name: routes.name, isActive: routes.isActive }).from(routes).where(eq(routes.id, routeId)).for('share')
    : [];
  if (!route) return null;
  const minutes = (await database.select({ m: stops.minutesFromStart }).from(stops).where(eq(stops.routeId, routeId)).for('share')).map((r) => r.m);
  return { id: route.id, name: route.name, isActive: Boolean(route.isActive), stops: minutes.length, duration: minutes.length ? Math.max(...minutes) : 0 };
}

export const NOT_IN_SERVICE = (code: string) => `${code} is not in service. Put it back in service on its page first.`;
export const NOT_IN_USE = (name: string) => `${name} is not in use. Switch it on from its page first.`;

export async function usableRoute(routeId: number, database: DbOrTx) {
  if (!isId(routeId)) failSchedule('routeId', 'Choose the route');
  const route = await lockRoute(routeId, database);
  if (!route) failSchedule('routeId', 'That route is no longer there. Choose another.');
  if (!route!.isActive) failSchedule('routeId', NOT_IN_USE(route!.name));
  if (route!.stops < 2) failSchedule('routeId', `${route!.name} needs at least two stops first`);
  return { id: route!.id, name: route!.name, duration: route!.duration };
}

/* ---------- a bus in two places ---------- */

const MINUTE = 60_000;
/** The longest a route may run (lib/domain/routes MAX_ROUTE_MINUTES): how far back an earlier trip can reach. */
export const LONGEST_MS = 48 * 60 * MINUTE;

export type Planned = { at: Date; routeId: number; duration: number };

/**
 * Sort the planned trips into new ones and ones already there (the same bus, time and route), and
 * find the first that would overlap another trip of the bus: [depart, depart + duration) against
 * the same for each of its trips not cancelled. `ignore` are this bus's trips being moved.
 * Run while the bus row is locked.
 */
export async function planTrips(busId: number, busCode: string, planned: Planned[], ignore: number[], database: DbOrTx): Promise<{ fresh: Planned[]; skipped: number }> {
  if (planned.length === 0) return { fresh: [], skipped: 0 };
  const first = Math.min(...planned.map((p) => p.at.getTime()));
  const last = Math.max(...planned.map((p) => p.at.getTime() + p.duration * MINUTE));

  const where: SQL[] = [eq(trips.busId, busId), gt(trips.departAt, new Date(first - LONGEST_MS)), lt(trips.departAt, new Date(last))];
  if (ignore.length) where.push(notInArray(trips.id, ignore));
  // a locking read of the trips alone: it sees what another admin committed while this one waited
  // for the bus. Route names and journeys are plain reads, so no route row is locked here.
  const existing = await database
    .select({ id: trips.id, at: trips.departAt, routeId: trips.routeId, status: trips.status })
    .from(trips)
    .where(and(...where))
    .orderBy(asc(trips.departAt))
    .for('share');
  const durations = await routeDurations(existing.map((e) => e.routeId), database);

  const sorted = [...planned].sort((a, b) => a.at.getTime() - b.at.getTime());
  // its own trips must not run into each other either (a long route every day)
  for (let i = 1; i < sorted.length; i++) {
    const before = sorted[i - 1];
    if (before.at.getTime() + before.duration * MINUTE > sorted[i].at.getTime()) {
      failSchedule('weekdays', `The route takes ${formatDuration(before.duration)}, so ${busCode} is not back before its next departure`);
    }
  }

  const fresh: Planned[] = [];
  let skipped = 0;
  for (const p of sorted) {
    const same = existing.find((e) => e.at.getTime() === p.at.getTime());
    // already there (or cancelled at that very time: it stays cancelled)
    if (same && (same.routeId === p.routeId || same.status === 'cancelled')) {
      skipped++;
      continue;
    }
    const start = p.at.getTime();
    const end = start + p.duration * MINUTE;
    const clash = existing.find((e) => {
      if (e.status === 'cancelled') return false;
      const eStart = e.at.getTime();
      const eEnd = eStart + (durations.get(e.routeId) ?? 0) * MINUTE;
      return start < eEnd && eStart < end;
    });
    if (clash) {
      const [r] = await database.select({ name: routes.name }).from(routes).where(eq(routes.id, clash.routeId)).limit(1);
      failSchedule('form', `${busCode} is already on ${r?.name ?? 'another route'} at ${formatIstTime(clash.at)} on ${formatIstDate(clash.at)}`);
    }
    fresh.push(p);
  }
  return { fresh, skipped };
}

/* ---------- a person in two places ---------- */

export type Slot = { at: Date; duration: number };
type Team = { driverId: number | null; conductorId: number | null; cleanerId: number | null };
type CrewColumn = 'driverId' | 'conductorId' | 'cleanerId';
const crewColumn = { driverId: trips.driverId, conductorId: trips.conductorId, cleanerId: trips.cleanerId } as const;

export type CrewClash = {
  role: CrewColumn;
  personId: number;
  /** Their name, for the message. */
  name: string;
  /** The slot of `slots` that runs into it. */
  slot: Slot;
  /** The trip of another bus they are already on. */
  trip: { id: number; at: Date; busCode: string };
};

/**
 * For each of the driver, conductor and cleaner, the first trip of another bus (not cancelled)
 * they are already on that overlaps one of `slots` by [depart, depart + journey). `ignore` are
 * trips being changed. One locking read per person, each on its (person, depart_at) index, so only
 * their own trips in the window are locked. Run after their rows are locked (checkCrew).
 */
export async function findCrewClashes(team: Team, busId: number, slots: Slot[], ignore: number[], database: DbOrTx): Promise<CrewClash[]> {
  if (slots.length === 0) return [];
  const first = Math.min(...slots.map((s) => s.at.getTime()));
  const last = Math.max(...slots.map((s) => s.at.getTime() + s.duration * MINUTE));
  const sorted = [...slots].sort((a, b) => a.at.getTime() - b.at.getTime());
  const out: CrewClash[] = [];
  for (const role of ['driverId', 'conductorId', 'cleanerId'] as const) {
    const personId = team[role];
    if (!isId(personId)) continue;
    const where: SQL[] = [
      eq(crewColumn[role], personId),
      gt(trips.departAt, new Date(first - LONGEST_MS)),
      lt(trips.departAt, new Date(last)),
      ne(trips.busId, busId),
      ne(trips.status, 'cancelled'),
    ];
    if (ignore.length) where.push(notInArray(trips.id, ignore));
    // the trips alone: joining buses here would share-lock other buses' rows, and two saves on two
    // buses could then wait on each other
    const rows = await database
      .select({ id: trips.id, at: trips.departAt, routeId: trips.routeId, busId: trips.busId })
      .from(trips)
      .where(and(...where))
      .orderBy(asc(trips.departAt))
      .for('share');
    if (rows.length === 0) continue;
    const durations = await routeDurations(rows.map((r) => r.routeId), database);
    let found: { slot: Slot; row: (typeof rows)[number] } | null = null;
    for (const slot of sorted) {
      const start = slot.at.getTime();
      const end = start + slot.duration * MINUTE;
      const row = rows.find((r) => start < r.at.getTime() + (durations.get(r.routeId) ?? 0) * MINUTE && r.at.getTime() < end);
      if (row) {
        found = { slot, row };
        break;
      }
    }
    if (!found) continue;
    // their name and the bus number, for the message: plain reads, no lock
    const [b] = await database.select({ code: buses.code }).from(buses).where(eq(buses.id, found.row.busId)).limit(1);
    const [who] =
      role === 'conductorId'
        ? await database.select({ name: users.name }).from(users).where(eq(users.id, personId)).limit(1)
        : await database.select({ name: crew.name }).from(crew).where(eq(crew.id, personId)).limit(1);
    out.push({ role, personId, name: who?.name ?? 'They', slot: found.slot, trip: { id: found.row.id, at: found.row.at, busCode: b?.code ?? 'another bus' } });
  }
  return out;
}

/** What they are already doing: "driving", "the conductor of", "the cleaner of". */
export const crewDoing = (role: CrewColumn) => (role === 'driverId' ? 'driving' : role === 'conductorId' ? 'the conductor of' : 'the cleaner of');

/**
 * Nobody works two buses at once: refuse when the driver, conductor or cleaner is already on a
 * trip of another bus (not cancelled) whose [depart, depart + duration) overlaps one of `slots`,
 * naming that trip. `ignore` are trips being changed. Run after checkCrew has locked their rows.
 */
export async function checkCrewFree(team: Team, busId: number, slots: Slot[], ignore: number[], database: DbOrTx): Promise<void> {
  const clashes = await findCrewClashes(team, busId, slots, ignore, database);
  if (clashes.length === 0) return;
  const errors: ScheduleErrors = {};
  for (const c of clashes) {
    errors[c.role] = `${c.name} is already ${crewDoing(c.role)} ${c.trip.busCode} at ${formatIstTime(c.trip.at)} on ${formatIstDate(c.trip.at)}`;
  }
  throw new ScheduleError(errors);
}

/* ---------- a route made longer ---------- */

const TRIPS_MOVED = 'Trips on this route changed while saving. Try again.';

/**
 * A route's journey made longer (`duration` minutes now): its scheduled trips still to come arrive
 * later. The first of them, by departure, that would run its bus into the bus's next trip, or put
 * one of its crew on another bus at the same time, as a refusal ("bus_101's 9:30 PM trip on Tue,
 * 24 Nov would now arrive at 12:30 PM, after its 12:00 PM trip leaves."); null when none does.
 * Run inside the route save after the new stops are written, so every journey read here is the new
 * one, with the buses of those trips already locked (`lockedBuses`). Locks the people, then the trips.
 */
export async function longerJourneyClash(routeId: number, duration: number, lockedBuses: number[], now: Date, database: DbOrTx): Promise<string | null> {
  const ahead = and(eq(trips.routeId, routeId), eq(trips.status, 'scheduled'), gt(trips.departAt, now));
  // who works them, read plainly: their rows are locked before any trip
  const seen = await database.select({ driverId: trips.driverId, conductorId: trips.conductorId, cleanerId: trips.cleanerId }).from(trips).where(ahead);
  if (seen.length === 0) return null;
  const ids = (list: (number | null)[]) => [...new Set(list.filter(isId))].sort((a, b) => a - b);
  const crewIds = ids(seen.flatMap((t) => [t.driverId, t.cleanerId]));
  const userIds = ids(seen.map((t) => t.conductorId));
  if (crewIds.length) await database.select({ id: crew.id }).from(crew).where(inArray(crew.id, crewIds)).orderBy(asc(crew.id)).for('update');
  if (userIds.length) await database.select({ id: users.id }).from(users).where(inArray(users.id, userIds)).orderBy(asc(users.id)).for('update');

  // then the trips, last
  const list = await database
    .select({ id: trips.id, busId: trips.busId, at: trips.departAt, driverId: trips.driverId, conductorId: trips.conductorId, cleanerId: trips.cleanerId })
    .from(trips)
    .where(ahead)
    .orderBy(asc(trips.departAt), asc(trips.id))
    .for('share');
  const outside = (id: number | null, locked: number[]) => id !== null && !locked.includes(id);
  if (list.some((t) => !lockedBuses.includes(t.busId) || outside(t.driverId, crewIds) || outside(t.cleanerId, crewIds) || outside(t.conductorId, userIds))) {
    return TRIPS_MOVED;
  }
  if (list.length === 0) return null;

  const busIds = [...new Set(list.map((t) => t.busId))];
  const codes = new Map((await database.select({ id: buses.id, code: buses.code }).from(buses).where(inArray(buses.id, busIds))).map((b) => [b.id, b.code]));
  const arrives = (at: Date) => new Date(at.getTime() + duration * MINUTE);
  const tripWords = (t: { busId: number; at: Date }) =>
    `${codes.get(t.busId) ?? 'The bus'}’s ${formatIstTime(t.at)} trip on ${formatIstDate(t.at)} would now arrive at ${formatIstTime(arrives(t.at))}`;
  let first: { at: number; message: string } | null = null;
  const note = (at: Date, message: string) => {
    if (!first || at.getTime() < first.at) first = { at: at.getTime(), message };
  };

  // the bus: each trip against the bus's next trips (any route, not cancelled) leaving before it is in
  for (const busId of busIds) {
    const own = list.filter((t) => t.busId === busId);
    const next = await database
      .select({ id: trips.id, at: trips.departAt })
      .from(trips)
      .where(and(eq(trips.busId, busId), ne(trips.status, 'cancelled'), gt(trips.departAt, own[0].at), lt(trips.departAt, arrives(own[own.length - 1].at))))
      .orderBy(asc(trips.departAt))
      .for('share');
    for (const t of own) {
      const hit = next.find((n) => n.id !== t.id && n.at > t.at && n.at < arrives(t.at));
      if (hit) {
        note(t.at, `${tripWords(t)}, after its ${formatIstTime(hit.at)} trip leaves.`);
        break;
      }
    }
  }

  // the crew: each team's trips against what they work on other buses
  const teams = new Map<string, typeof list>();
  for (const t of list) {
    const key = `${t.busId}|${t.driverId}|${t.conductorId}|${t.cleanerId}`;
    teams.set(key, [...(teams.get(key) ?? []), t]);
  }
  for (const group of teams.values()) {
    const [one] = group;
    const clashes = await findCrewClashes(one, one.busId, group.map((t) => ({ at: t.at, duration })), [], database);
    for (const c of clashes) {
      note(c.slot.at, `${tripWords({ busId: one.busId, at: c.slot.at })}, while ${c.name} is ${crewDoing(c.role)} ${c.trip.busCode} at ${formatIstTime(c.trip.at)} on ${formatIstDate(c.trip.at)}.`);
    }
  }
  return (first as { at: number; message: string } | null)?.message ?? null;
}

/* ---------- checking what was typed ---------- */

function checkDates(input: { departTime: unknown; weekdays?: unknown; dateFrom: unknown; dateTo: unknown }, errors: ScheduleErrors, today: string) {
  if (!isTime(input.departTime)) errors.departTime = 'Enter the time like 21:30';
  if (input.weekdays !== undefined) {
    const w = input.weekdays;
    if (typeof w !== 'number' || !Number.isInteger(w) || w <= 0 || w > 127) errors.weekdays = 'Pick at least one day';
  }
  if (!isDateKey(input.dateFrom)) errors.dateFrom = 'Choose the first day';
  else if (input.dateFrom < today) errors.dateFrom = 'Start today or later';
  if (!isDateKey(input.dateTo)) errors.dateTo = 'Choose the last day';
  else if (isDateKey(input.dateFrom)) {
    if (input.dateTo < input.dateFrom) errors.dateTo = 'Make the last day the same as or after the first';
    else if (daysBetween(input.dateFrom, input.dateTo) + 1 > MAX_SCHEDULE_DAYS) errors.dateTo = TOO_LONG;
  }
}

/* ---------- changing ---------- */

/**
 * Put a bus on a route: check everything, then, with the bus locked, make a trip for each day it
 * runs that is still to come, with the crew copied on. Trips already there (the same bus, time and
 * route) are skipped; asking for the very same schedule again makes nothing new. A trip overlapping
 * another trip of the bus refuses the whole schedule. Logs `create_schedule`.
 */
export async function createSchedule(
  input: ScheduleInput,
  actorId: number,
  database: DbOrTx = appDb,
): Promise<{ scheduleId: number; created: number; skipped: number }> {
  const now = new Date();
  const errors: ScheduleErrors = {};
  if (!isId(input?.busId)) errors.busId = 'Choose the bus';
  if (!isId(input?.routeId)) errors.routeId = 'Choose the route';
  checkDates(input ?? {}, errors, istDateKey(now));
  if (Object.keys(errors).length > 0) throw new ScheduleError(errors);

  const times = expandSchedule(input).filter((t) => t > now);
  if (expandSchedule(input).length === 0) failSchedule('weekdays', 'None of the days picked fall between those dates');
  if (times.length === 0) failSchedule('departTime', 'Every departure in those dates has already left');

  try {
    return await database.transaction(async (tx) => {
      const bus = await lockBus(input.busId, tx);
      if (!bus) failSchedule('busId', 'That bus is no longer there. Choose another.');
      if (!bus!.isActive) failSchedule('busId', NOT_IN_SERVICE(bus!.code));
      const route = await usableRoute(input.routeId, tx);
      // the licence must cover every trip, the first to the last, until it arrives (maybe the next day)
      const team = await checkCrew(input, istDateKey(times[0]), tx, istDateKey(new Date(times[times.length - 1].getTime() + route.duration * MINUTE)));

      const { fresh, skipped } = await planTrips(bus!.id, bus!.code, times.map((at) => ({ at, routeId: route.id, duration: route.duration })), [], tx);

      // the very same schedule asked for again (a second press, a retry): carry on with it, unless
      // the crew differs (that is an edit, made on its page)
      const [twin] = await tx
        .select({ id: schedules.id, driverId: schedules.driverId, conductorId: schedules.conductorId, cleanerId: schedules.cleanerId })
        .from(schedules)
        .where(
          and(
            eq(schedules.busId, bus!.id),
            eq(schedules.routeId, route.id),
            eq(schedules.departTime, input.departTime),
            eq(schedules.weekdays, input.weekdays),
            eq(schedules.dateFrom, input.dateFrom),
            eq(schedules.dateTo, input.dateTo),
          ),
        )
        .limit(1);
      if (twin && (twin.driverId !== team.driverId || twin.conductorId !== team.conductorId || (twin.cleanerId ?? null) !== team.cleanerId)) {
        failSchedule('form', 'This schedule already exists with other crew. Edit it instead.');
      }
      // and nobody on it is on another bus at the same time
      await checkCrewFree(team, bus!.id, fresh, [], tx);

      let scheduleId = twin?.id;
      if (!scheduleId) {
        const [res] = await tx.insert(schedules).values({
          busId: bus!.id,
          routeId: route.id,
          departTime: input.departTime,
          weekdays: input.weekdays,
          dateFrom: input.dateFrom,
          dateTo: input.dateTo,
          ...team,
        });
        scheduleId = Number(res.insertId);
      }
      if (fresh.length > 0) {
        await tx.insert(trips).values(
          fresh.map((p) => ({ scheduleId, busId: bus!.id, routeId: route.id, departAt: p.at, status: 'scheduled' as const, ...team })),
        );
      }
      if (!twin || fresh.length > 0) {
        await logActivity(actorId, twin ? 'update_schedule' : 'create_schedule', 'schedule', scheduleId, {
          busCode: bus!.code,
          routeName: route.name,
          created: fresh.length,
          skipped,
        }, tx);
      }
      return { scheduleId, created: fresh.length, skipped };
    });
  } catch (error) {
    if (duplicateKey(error) !== null) throw new ScheduleError({ form: 'Another trip of this bus was just saved at one of those times. Reload and try again.' });
    throw error;
  }
}

/** The UTC instant of `time` (India) on the India day of `at`. */
const sameDayAt = (at: Date, time: string) => {
  const day = istDateKey(at);
  return expandSchedule({ departTime: time, weekdays: 127, dateFrom: day, dateTo: day })[0];
};

/** `column = value`, or `column IS NULL` for none. */
const sameAs = (column: typeof trips.driverId | typeof trips.conductorId | typeof trips.cleanerId, value: number | null) =>
  value === null ? isNull(column) : eq(column, value);

/**
 * Change a schedule's time, last day or crew. Only trips still to come change: the time moves on
 * each (refused while any has bookings), the crew changes on each trip that still has the
 * schedule's old person in that place (a trip changed by hand keeps its own), and a later last day
 * makes the new trips. The last day can't move earlier here. Logs `update_schedule`; no change, no
 * entry. Returns how many trips were made.
 */
export async function updateSchedule(
  id: number,
  input: ScheduleUpdateInput,
  actorId: number,
  database: DbOrTx = appDb,
): Promise<{ created: number }> {
  const now = new Date();
  const today = istDateKey(now);
  if (!isId(id)) failSchedule('form', NO_SCHEDULE);
  const errors: ScheduleErrors = {};
  if (!isTime(input?.departTime)) errors.departTime = 'Enter the time like 21:30';
  if (!isDateKey(input?.dateTo)) errors.dateTo = 'Choose the last day';
  if (Object.keys(errors).length > 0) throw new ScheduleError(errors);

  try {
    return await database.transaction(async (tx) => {
      const [peek] = await tx.select({ busId: schedules.busId }).from(schedules).where(eq(schedules.id, id)).limit(1);
      if (!peek) failSchedule('form', NO_SCHEDULE);
      // the same order as createSchedule: the bus first, then the schedule
      const bus = await lockBus(peek!.busId, tx);
      const [current] = await tx.select().from(schedules).where(eq(schedules.id, id)).for('update');
      if (!bus || !current) failSchedule('form', NO_SCHEDULE);
      const s = current!;

      if (input.dateTo < s.dateTo) failSchedule('dateTo', 'The last day can only move later. Cancel single trips on the Trips page.');
      const from = s.dateFrom > today ? s.dateFrom : today;
      if (daysBetween(from, input.dateTo) + 1 > MAX_SCHEDULE_DAYS) failSchedule('dateTo', TOO_LONG);

      // the route after the bus (the same order as createSchedule), then the people
      const route = await lockRoute(s.routeId, tx);
      const routeName = route?.name ?? 'its route';
      const duration = route?.duration ?? 0;

      // the days added at the end, at the (new) time: only for a bus in service on a route in use
      const added =
        input.dateTo > s.dateTo
          ? expandSchedule({ departTime: input.departTime, weekdays: s.weekdays, dateFrom: addDays(s.dateTo, 1), dateTo: input.dateTo }).filter((t) => t > now)
          : [];
      if (added.length > 0) {
        if (!bus!.isActive) failSchedule('dateTo', NOT_IN_SERVICE(bus!.code));
        if (!route?.isActive) failSchedule('dateTo', NOT_IN_USE(routeName));
      }

      // the licence must last until the final trip still to come arrives, once this is saved
      const plannedDays = expandSchedule({ departTime: input.departTime, weekdays: s.weekdays, dateFrom: from, dateTo: input.dateTo }).filter((t) => t > now);
      const lastDay = plannedDays.length ? istDateKey(new Date(plannedDays[plannedDays.length - 1].getTime() + duration * MINUTE)) : undefined;
      const team = await checkCrew(input, from, tx, lastDay);

      const ahead = await tx
        .select({ id: trips.id, at: trips.departAt })
        .from(trips)
        .where(and(eq(trips.scheduleId, id), eq(trips.status, 'scheduled'), gt(trips.departAt, now)))
        .orderBy(asc(trips.departAt))
        .for('update');
      const aheadIds = ahead.map((t) => t.id);

      const timeChanged = input.departTime !== s.departTime;
      if (timeChanged && aheadIds.length > 0) {
        const booked = await tx
          .selectDistinct({ tripId: seatLegs.tripId })
          .from(seatLegs)
          .where(and(inArray(seatLegs.tripId, aheadIds), ne(seatLegs.kind, 'hold')));
        if (booked.length > 0) {
          failSchedule('departTime', `${plural(booked.length, 'trip')} still to come ${booked.length === 1 ? 'has' : 'have'} bookings, so the time can’t change`);
        }
      }

      const moved = timeChanged ? ahead.map((t) => ({ id: t.id, at: sameDayAt(t.at, input.departTime), was: t.at })) : [];
      // a trip still to come never lands in the past
      const lapsed = moved.find((m) => m.at <= now);
      if (lapsed) {
        failSchedule('departTime', `That moves the trip of ${formatIstDate(lapsed.was)} to a time that has passed. Pick a later time, or cancel that trip on the Trips page.`);
      }

      const planned: Planned[] = [...moved.map((m) => ({ at: m.at, routeId: s.routeId, duration })), ...added.map((at) => ({ at, routeId: s.routeId, duration }))];
      const { fresh } = await planTrips(bus!.id, bus!.code, planned, timeChanged ? aheadIds : [], tx);
      const freshAdded = fresh.filter((p) => !moved.some((m) => m.at.getTime() === p.at.getTime()));
      // nobody on it is on another bus at the same time, on any trip still to come
      const slots = [...(timeChanged ? moved.map((m) => m.at) : ahead.map((t) => t.at)), ...freshAdded.map((p) => p.at)].map((at) => ({ at, duration }));
      await checkCrewFree(team, bus!.id, slots, aheadIds, tx);

      const changed: string[] = [];
      if (timeChanged) changed.push('departTime');
      if (input.dateTo !== s.dateTo) changed.push('dateTo');
      if (team.driverId !== s.driverId) changed.push('driver');
      if (team.conductorId !== s.conductorId) changed.push('conductor');
      if (team.cleanerId !== (s.cleanerId ?? null)) changed.push('cleaner');
      if (changed.length === 0) return { created: 0 };

      for (const m of moved) await tx.update(trips).set({ departAt: m.at }).where(eq(trips.id, m.id));
      if (aheadIds.length > 0) {
        const swap = async (column: typeof trips.driverId, key: 'driverId' | 'conductorId' | 'cleanerId', was: number | null, next: number | null) => {
          if (was === next) return;
          await tx.update(trips).set({ [key]: next }).where(and(inArray(trips.id, aheadIds), sameAs(column, was)));
        };
        await swap(trips.driverId, 'driverId', s.driverId ?? null, team.driverId);
        await swap(trips.conductorId, 'conductorId', s.conductorId ?? null, team.conductorId);
        await swap(trips.cleanerId, 'cleanerId', s.cleanerId ?? null, team.cleanerId);
      }
      if (freshAdded.length > 0) {
        await tx.insert(trips).values(
          freshAdded.map((p) => ({ scheduleId: id, busId: bus!.id, routeId: s.routeId, departAt: p.at, status: 'scheduled' as const, ...team })),
        );
      }
      await tx.update(schedules).set({ departTime: input.departTime, dateTo: input.dateTo, ...team }).where(eq(schedules.id, id));
      await logActivity(actorId, 'update_schedule', 'schedule', id, { busCode: bus!.code, routeName, changed, created: freshAdded.length }, tx);
      return { created: freshAdded.length };
    });
  } catch (error) {
    if (duplicateKey(error) !== null) throw new ScheduleError({ form: 'Another trip of this bus is already at that time. Choose another time.' });
    throw error;
  }
}

/* ---------- reading ---------- */

export type ScheduleRow = {
  id: number;
  busId: number;
  busCode: string;
  busName: string;
  routeId: number;
  routeName: string;
  departTime: string;
  weekdays: number;
  dateFrom: string;
  dateTo: string;
  driverId: number | null;
  driverName: string | null;
  conductorId: number | null;
  conductorName: string | null;
  cleanerId: number | null;
  cleanerName: string | null;
  /** Minutes from the first stop to the last. */
  durationMin: number;
  /** Its scheduled trips still to come. */
  tripsAhead: number;
  /** When the next of them leaves, or null. */
  nextAt: Date | null;
};

const driver = alias(crew, 'driver');
const cleaner = alias(crew, 'cleaner');

async function readSchedules(where: SQL | undefined, database: DbOrTx): Promise<ScheduleRow[]> {
  const rows = await database
    .select({
      id: schedules.id,
      busId: schedules.busId,
      busCode: buses.code,
      busName: buses.name,
      routeId: schedules.routeId,
      routeName: routes.name,
      departTime: schedules.departTime,
      weekdays: schedules.weekdays,
      dateFrom: schedules.dateFrom,
      dateTo: schedules.dateTo,
      driverId: schedules.driverId,
      driverName: driver.name,
      conductorId: schedules.conductorId,
      conductorName: users.name,
      cleanerId: schedules.cleanerId,
      cleanerName: cleaner.name,
    })
    .from(schedules)
    .innerJoin(buses, eq(buses.id, schedules.busId))
    .innerJoin(routes, eq(routes.id, schedules.routeId))
    .leftJoin(driver, eq(driver.id, schedules.driverId))
    .leftJoin(users, eq(users.id, schedules.conductorId))
    .leftJoin(cleaner, eq(cleaner.id, schedules.cleanerId))
    .where(where)
    .orderBy(asc(buses.code), asc(schedules.departTime), asc(schedules.id));
  if (rows.length === 0) return [];

  const ids = rows.map((r) => r.id);
  const [ahead, durations] = await Promise.all([
    database
      .select({ scheduleId: trips.scheduleId, n: sql<number>`count(*)`, next: sql<unknown>`min(${trips.departAt})` })
      .from(trips)
      .where(and(inArray(trips.scheduleId, ids), eq(trips.status, 'scheduled'), gte(trips.departAt, new Date())))
      .groupBy(trips.scheduleId),
    routeDurations(rows.map((r) => r.routeId), database),
  ]);

  return rows.map((r) => {
    const a = ahead.find((x) => x.scheduleId === r.id);
    return {
      ...r,
      durationMin: durations.get(r.routeId) ?? 0,
      tripsAhead: Number(a?.n ?? 0),
      nextAt: a?.next ? asUtc(a.next) : null,
    };
  });
}

/** A DATETIME from an aggregate (a string or a Date): the connection is pinned to UTC. */
function asUtc(value: unknown): Date | null {
  if (value instanceof Date) return value;
  const d = new Date(`${String(value).replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Every schedule, by bus and time, with its route, crew and trips still to come. */
export async function listSchedules(database: DbOrTx = appDb): Promise<ScheduleRow[]> {
  return readSchedules(undefined, database);
}

/** One schedule, or null if there is none with that id. */
export async function getSchedule(id: number, database: DbOrTx = appDb): Promise<ScheduleRow | null> {
  if (!isId(id)) return null;
  const [row] = await readSchedules(eq(schedules.id, id), database);
  return row ?? null;
}

/* ---------- what the form offers ---------- */

export type ScheduleChoices = {
  /** `conductorId`: the usual conductor picked first (the first by name); `conductorNames`: all of them. */
  buses: { id: number; code: string; name: string; conductorId: number | null; conductorNames: string[] }[];
  routes: { id: number; name: string; fromCity: string; toCity: string; durationMin: number }[];
  drivers: { id: number; name: string; phone: string; note: string | null }[];
  conductors: { id: number; name: string; phone: string | null; note: string | null }[];
  cleaners: { id: number; name: string; phone: string; note: string | null }[];
};

export type CrewChoices = Omit<ScheduleChoices, 'routes'>;

/** Buses in service (with their usual conductors) and the active crew: who can be put on a trip. */
export async function crewChoices(database: DbOrTx = appDb): Promise<CrewChoices> {
  const [busRows, crewRows, conductorRows] = await Promise.all([
    database.select({ id: buses.id, code: buses.code, name: buses.name }).from(buses).where(eq(buses.isActive, true)).orderBy(asc(buses.code)),
    database
      .select({ id: crew.id, role: crew.role, name: crew.name, phone: crew.phone, licenceNo: crew.licenceNo })
      .from(crew)
      .where(eq(crew.status, 'active'))
      .orderBy(asc(crew.name), asc(crew.id)),
    database
      .select({ id: users.id, name: users.name, phone: users.phone, busId: users.busId, busCode: buses.code })
      .from(users)
      .leftJoin(buses, eq(buses.id, users.busId))
      .where(and(eq(users.role, 'conductor'), eq(users.status, 'active')))
      .orderBy(asc(users.name), asc(users.id)),
  ]);
  return {
    buses: busRows.map((b) => {
      // already in name order: the first is who is picked first
      const usual = conductorRows.filter((u) => u.busId === b.id);
      return { ...b, conductorId: usual[0]?.id ?? null, conductorNames: usual.map((u) => u.name) };
    }),
    drivers: crewRows.filter((c) => c.role === 'driver').map((c) => ({ id: c.id, name: c.name, phone: c.phone, note: c.licenceNo })),
    cleaners: crewRows.filter((c) => c.role === 'cleaner').map((c) => ({ id: c.id, name: c.name, phone: c.phone, note: null })),
    conductors: conductorRows.map((c) => ({ id: c.id, name: c.name, phone: c.phone, note: c.busCode ? `usually ${c.busCode}` : null })),
  };
}

/** The routes a schedule or trip can use: in use, with two stops or more. */
export const routeChoices = (list: RouteSummary[]): ScheduleChoices['routes'] =>
  list.filter((r) => r.isActive && r.stops >= 2).map((r) => ({ id: r.id, name: r.name, fromCity: r.fromCity, toCity: r.toCity, durationMin: r.durationMin }));

/** Buses in service (with their usual conductors), routes in use with stops, and the active crew. */
export async function scheduleChoices(database: DbOrTx = appDb): Promise<ScheduleChoices> {
  const [people, routeRows] = await Promise.all([crewChoices(database), listRoutes(database)]);
  return { ...people, routes: routeChoices(routeRows) };
}
