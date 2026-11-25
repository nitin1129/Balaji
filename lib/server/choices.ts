import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { listRoutes, type RouteSummary } from '@/lib/server/routes';
import { crewChoices, type ScheduleChoices } from '@/lib/server/schedules';

/* What the schedule and trip forms offer. Kept apart from routes.ts and schedules.ts so neither of
   those imports the other in a circle (routes.ts uses schedules.ts for a longer journey's clashes). */

/** The routes a schedule or trip can use: in use, with two stops or more. */
export const routeChoices = (list: RouteSummary[]): ScheduleChoices['routes'] =>
  list.filter((r) => r.isActive && r.stops >= 2).map((r) => ({ id: r.id, name: r.name, fromCity: r.fromCity, toCity: r.toCity, durationMin: r.durationMin }));

/** Buses in service (with their usual conductors), routes in use with stops, and the active crew. */
export async function scheduleChoices(database: DbOrTx = appDb): Promise<ScheduleChoices> {
  const [people, routeRows] = await Promise.all([crewChoices(database), listRoutes(database)]);
  return { ...people, routes: routeChoices(routeRows) };
}
