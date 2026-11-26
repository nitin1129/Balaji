import { and, asc, count, countDistinct, desc, eq, gt, gte, inArray, isNull, lt, ne, notInArray, or, sql, type SQL } from 'drizzle-orm';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { activityLog, buses, busPhotos, crew, fares, routes, schedules, seatLegs, seats, stops, trips, users } from '@/lib/db/schema';
import { parseActivityData } from '@/lib/server/activity';
import { documentTitle, isDocumentType } from '@/lib/domain/documents';
import { formatIstDate, formatIstTime } from '@/lib/format';

/* What the admin overview shows: real figures only, straight from the database. Every function
   takes the database last, defaulting to the app's own, so the tests can pass the test database. */

export type Overview = {
  /** Buses marked in service. */
  busesInService: number;
  /** Seats on the buses in service. */
  seats: { total: number; sleepers: number; seaters: number };
  /** Routes in use. */
  routes: number;
  /** Scheduled trips leaving from now until 7 days from now. */
  tripsNext7Days: number;
  /** The five steps before the first ticket can be sold, each done or not. */
  setup: { bus: boolean; layout: boolean; route: boolean; fares: boolean; trips: boolean };
  /** Active staff accounts. */
  staff: { conductors: number; team: number };
};

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const num = (value: unknown) => Number(value ?? 0);
const first = async (q: Promise<{ n: unknown }[]>) => num((await q)[0]?.n);

export async function getOverview(now: Date, database: DbOrTx = appDb): Promise<Overview> {
  const weekOut = new Date(now.getTime() + WEEK_MS);
  const activeStaff = (role: 'conductor' | 'team') =>
    first(database.select({ n: count() }).from(users).where(and(eq(users.role, role), eq(users.status, 'active'))));

  const [
    busesInService,
    busesAll,
    seatKinds,
    seatsAll,
    routeCount,
    routesWithStops,
    fareCount,
    tripsNext7Days,
    tripsAhead,
    scheduleCount,
    conductors,
    team,
  ] = await Promise.all([
    first(database.select({ n: count() }).from(buses).where(eq(buses.isActive, true))),
    first(database.select({ n: count() }).from(buses)),
    database
      .select({ kind: seats.kind, n: count() })
      .from(seats)
      .innerJoin(buses, eq(buses.id, seats.busId))
      .where(eq(buses.isActive, true))
      .groupBy(seats.kind),
    first(database.select({ n: count() }).from(seats)),
    first(database.select({ n: count() }).from(routes).where(eq(routes.isActive, true))),
    // a route is only usable with somewhere to board and somewhere to get off
    database
      .select({ routeId: stops.routeId })
      .from(stops)
      .innerJoin(routes, eq(routes.id, stops.routeId))
      .where(eq(routes.isActive, true))
      .groupBy(stops.routeId)
      .having(sql`count(*) >= 2`)
      .limit(1),
    first(database.select({ n: count() }).from(fares)),
    first(
      database
        .select({ n: count() })
        .from(trips)
        .where(and(eq(trips.status, 'scheduled'), gte(trips.departAt, now), lt(trips.departAt, weekOut))),
    ),
    first(database.select({ n: count() }).from(trips).where(and(eq(trips.status, 'scheduled'), gte(trips.departAt, now)))),
    first(database.select({ n: count() }).from(schedules)),
    activeStaff('conductor'),
    activeStaff('team'),
  ]);

  const sleepers = num(seatKinds.find((k) => k.kind === 'sleeper')?.n);
  const seaters = num(seatKinds.find((k) => k.kind === 'seater')?.n);

  return {
    busesInService,
    seats: { total: sleepers + seaters, sleepers, seaters },
    routes: routeCount,
    tripsNext7Days,
    setup: {
      bus: busesAll > 0,
      layout: seatsAll > 0,
      route: routesWithStops.length > 0,
      fares: fareCount > 0,
      trips: tripsAhead > 0 || scheduleCount > 0,
    },
    staff: { conductors, team },
  };
}

export type FleetBus = {
  id: number;
  code: string;
  name: string;
  isActive: boolean;
  sleepersLower: number;
  sleepersUpper: number;
  seaters: number;
  /** The cover photo's path under UPLOAD_DIR (served at /uploads/<path>), or null. */
  photo: string | null;
  photos: number;
};

/** Every bus, by code, with its seat counts and cover photo. */
export async function fleetList(database: DbOrTx = appDb): Promise<FleetBus[]> {
  const [list, seatCounts, photos] = await Promise.all([
    database
      .select({ id: buses.id, code: buses.code, name: buses.name, isActive: buses.isActive })
      .from(buses)
      .orderBy(asc(buses.code)),
    database
      .select({ busId: seats.busId, kind: seats.kind, deck: seats.deck, n: count() })
      .from(seats)
      .groupBy(seats.busId, seats.kind, seats.deck),
    database
      .select({ busId: busPhotos.busId, path: busPhotos.path })
      .from(busPhotos)
      .orderBy(asc(busPhotos.busId), asc(busPhotos.sort), asc(busPhotos.id)),
  ]);

  return list.map((bus) => {
    const mine = seatCounts.filter((s) => s.busId === bus.id);
    const sum = (match: (s: (typeof mine)[number]) => boolean) => mine.filter(match).reduce((t, s) => t + num(s.n), 0);
    const own = photos.filter((p) => p.busId === bus.id);
    return {
      id: bus.id,
      code: bus.code,
      name: bus.name,
      isActive: Boolean(bus.isActive),
      sleepersLower: sum((s) => s.kind === 'sleeper' && s.deck === 'lower'),
      sleepersUpper: sum((s) => s.kind === 'sleeper' && s.deck === 'upper'),
      seaters: sum((s) => s.kind === 'seater'),
      photo: own[0]?.path ?? null,
      photos: own.length,
    };
  });
}

export type Departure = {
  id: number;
  departAt: Date;
  busCode: string;
  routeName: string;
  /** Who drives it, or null while nobody is set. */
  driverName: string | null;
  seatsTotal: number;
  /** Seats with no booking and no live hold on any part of the trip. */
  seatsFree: number;
};

/** The next scheduled trips, soonest first. */
export async function upcomingDepartures(now: Date, limit: number, database: DbOrTx = appDb): Promise<Departure[]> {
  const rows = await database
    .select({ id: trips.id, departAt: trips.departAt, busId: trips.busId, busCode: buses.code, routeName: routes.name, driverName: crew.name })
    .from(trips)
    .innerJoin(buses, eq(buses.id, trips.busId))
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .leftJoin(crew, eq(crew.id, trips.driverId))
    .where(and(eq(trips.status, 'scheduled'), gte(trips.departAt, now)))
    .orderBy(asc(trips.departAt), asc(trips.id))
    .limit(limit);
  if (rows.length === 0) return [];

  const busIds = [...new Set(rows.map((r) => r.busId))];
  const tripIds = rows.map((r) => r.id);
  const [totals, taken] = await Promise.all([
    database
      .select({ busId: seats.busId, n: count() })
      .from(seats)
      .where(inArray(seats.busId, busIds))
      .groupBy(seats.busId),
    database
      .select({ tripId: seatLegs.tripId, n: countDistinct(seatLegs.seatId) })
      .from(seatLegs)
      .where(
        and(
          inArray(seatLegs.tripId, tripIds),
          or(
            eq(seatLegs.kind, 'booked'),
            // a live hold, or a request waiting for the conductor, keeps its seat too
            and(inArray(seatLegs.kind, ['hold', 'request']), or(isNull(seatLegs.expiresAt), gt(seatLegs.expiresAt, now))),
          ),
        ),
      )
      .groupBy(seatLegs.tripId),
  ]);

  return rows.map((r) => {
    const seatsTotal = num(totals.find((t) => t.busId === r.busId)?.n);
    const used = num(taken.find((t) => t.tripId === r.id)?.n);
    return {
      id: r.id,
      departAt: r.departAt,
      busCode: r.busCode,
      routeName: r.routeName,
      driverName: r.driverName ?? null,
      seatsTotal,
      seatsFree: Math.max(0, seatsTotal - used),
    };
  });
}

export type ActivityEntry = { at: Date; who: string; text: string };

type Detail = Record<string, unknown>;

const asDetail = (value: unknown): Detail =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Detail) : {};
const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

/** What the change was made to, in words: "bus_101", "route 4", "their account". */
function subject(entity: string, entityId: number | null, userId: number | null, detail: Detail, busCodes: Map<number, string>): string {
  const id = entityId === null ? '' : ` ${entityId}`;
  switch (entity) {
    case 'bus':
      return (entityId !== null ? busCodes.get(entityId) : undefined) ?? text(detail.code) ?? (id ? `bus${id}` : 'a bus');
    case 'user':
      if (entityId !== null && entityId === userId) return 'their account';
      return text(detail.name) ?? (id ? `account${id}` : 'an account');
    default:
      return text(detail.name) ?? `${entity.replace(/_/g, ' ')}${id}`;
  }
}

/** How a staff role reads after "added Suresh": "as a conductor", "to the ticket team". */
function joinedAs(role: unknown): string {
  switch (role) {
    case 'admin':
      return ' as an admin';
    case 'team':
      return ' to the ticket team';
    case 'conductor':
      return ' as a conductor';
    default:
      return '';
  }
}

/** "driver " or "cleaner " before a crew member's name, as in "disabled driver Ravi". */
const crewWord = (role: unknown): string => (role === 'driver' || role === 'cleaner' ? `${role} ` : '');

/** "the driving licence", "the Aadhaar": a crew document by its kind (its number is never logged). */
function docWord(detail: Detail): string {
  return isDocumentType(detail.type) ? `the ${documentTitle(detail.type).replace(/^(Driving|Police|Medical|Address|Other)/, (w) => w.toLowerCase())}` : 'a document';
}

/** "bus_101 to Chennai to Madurai" (or "on"): a schedule by its bus and route. */
function busAndRoute(detail: Detail, word: 'to' | 'on' = 'to'): string {
  return `${text(detail.busCode) ?? 'a bus'} ${word} ${text(detail.routeName) ?? 'a route'}`;
}

/** "the bus_101 trip at 9:30 PM on Sun, 1 Mar": one trip, in India time. */
function tripWords(detail: Detail): string {
  const at = typeof detail.departAt === 'string' ? new Date(detail.departAt) : null;
  const when = at && !Number.isNaN(at.getTime()) ? ` at ${formatIstTime(at)} on ${formatIstDate(at)}` : '';
  return `the ${text(detail.busCode) ?? 'bus'} trip${when}`;
}

/** " and closed 2 enquiries": the customers' enquiries Bus Radio closed with it, when there were any. */
function closedWords(detail: Detail): string {
  const n = typeof detail.closedEnquiries === 'number' && detail.closedEnquiries > 0 ? detail.closedEnquiries : 0;
  return n ? ` and closed ${n} ${n === 1 ? 'enquiry' : 'enquiries'}` : '';
}

/** " for 2 seats on bus_101" (each part only when the log has it). */
function enquiryWords(detail: Detail): string {
  const n = typeof detail.seatCount === 'number' && detail.seatCount > 0 ? detail.seatCount : null;
  const bus = text(detail.busCode);
  return `${n ? ` for ${n} ${n === 1 ? 'seat' : 'seats'}` : ''}${bus ? ` on ${bus}` : ''}`;
}

/** One log entry as a sentence without its subject: "saved the seat layout of bus_101". */
function sentence(action: string, entity: string, thing: string, detail: Detail, self: boolean): string {
  // whose: "Suresh’s" or, for a change someone made to their own account, "their own"
  const whose = self ? 'their own' : `${thing}’s`;
  switch (action) {
    case 'sign_in':
      return 'signed in';
    case 'sign_up':
      return 'created their account';
    case 'create_bus':
      return `added ${thing}`;
    case 'save_layout':
    case 'update_layout': // the name the first bus screens used
      return `saved the seat layout of ${thing}`;
    case 'update_bus':
      return `updated the details of ${thing}${closedWords(detail)}`;
    case 'add_photo':
      return `added a photo to ${thing}`;
    case 'remove_photo':
      return `removed a photo from ${thing}`;
    case 'reorder_photos':
      return `reordered the photos of ${thing}`;
    case 'delete_bus':
      return `deleted ${thing}`;
    case 'create_staff':
      return `added ${thing}${joinedAs(detail.role)}`;
    case 'update_staff':
      return `updated ${whose} details`;
    case 'reset_password':
      return `reset ${whose} password`;
    case 'disable_staff':
      return `disabled ${whose} account`;
    case 'enable_staff':
      return `enabled ${whose} account again`;
    case 'create_crew':
      return `added ${thing}${detail.role === 'driver' ? ' as a driver' : detail.role === 'cleaner' ? ' as a cleaner' : ''}`;
    case 'update_crew':
      return `updated ${crewWord(detail.role)}${thing}’s details`;
    case 'disable_crew':
      return `disabled ${crewWord(detail.role)}${thing}`;
    case 'enable_crew':
      return `enabled ${crewWord(detail.role)}${thing} again`;
    case 'update_crew_profile':
      return `updated ${crewWord(detail.role)}${thing}’s personal details`;
    case 'set_crew_photo':
      return `${detail.replaced ? 'changed' : 'added'} the photo of ${crewWord(detail.role)}${thing}`;
    case 'remove_crew_photo':
      return `removed the photo of ${crewWord(detail.role)}${thing}`;
    case 'add_document':
      return `added ${docWord(detail)} to ${crewWord(detail.role)}${thing}’s file`;
    case 'update_document':
      return `updated ${docWord(detail)} in ${crewWord(detail.role)}${thing}’s file`;
    case 'delete_document':
      return `deleted ${docWord(detail)} from ${crewWord(detail.role)}${thing}’s file`;
    case 'add_document_file':
      return `added a copy of ${docWord(detail)} to ${crewWord(detail.role)}${thing}’s file`;
    case 'remove_document_file':
      return `removed a copy of ${docWord(detail)} from ${crewWord(detail.role)}${thing}’s file`;
    case 'view_document':
      return `looked at ${docWord(detail)} in ${crewWord(detail.role)}${thing}’s file`;
    case 'create_route':
      return `added the route ${thing}`;
    case 'update_route': {
      // switching a route off or on is its own sentence; anything else is an update
      const onlySwitched = Array.isArray(detail.changed) && detail.changed.length === 1 && detail.changed[0] === 'isActive';
      if (onlySwitched && detail.isActive === false) return `took the route ${thing} out of use`;
      if (onlySwitched && detail.isActive === true) return `put the route ${thing} back in use`;
      return `updated the route ${thing}`;
    }
    case 'create_return_route':
      return text(detail.fromName) ? `added ${thing}, the way back of ${text(detail.fromName)}` : `added the return route ${thing}`;
    case 'duplicate_route':
      return text(detail.fromName) ? `copied ${text(detail.fromName)} as ${thing}` : `added the route ${thing} as a copy`;
    case 'save_fares':
      return text(detail.copiedFrom) ? `gave ${thing} the fares of ${text(detail.copiedFrom)}, the other way round` : `saved the fares of ${thing}`;
    case 'create_surcharge':
      return `added the surcharge ${thing}`;
    case 'update_surcharge': {
      const onlySwitched = Array.isArray(detail.changed) && detail.changed.length === 1 && detail.changed[0] === 'isActive';
      if (onlySwitched && detail.isActive === false) return `switched off the surcharge ${thing}`;
      if (onlySwitched && detail.isActive === true) return `switched on the surcharge ${thing}`;
      return `updated the surcharge ${thing}`;
    }
    case 'delete_surcharge':
      return `deleted the surcharge ${thing}`;
    case 'create_schedule': {
      const n = typeof detail.created === 'number' ? detail.created : null;
      return `allocated ${busAndRoute(detail)}${n === null ? '' : ` (${n} ${n === 1 ? 'trip' : 'trips'})`}`;
    }
    case 'update_schedule': {
      const n = typeof detail.created === 'number' ? detail.created : 0;
      return `updated the schedule of ${busAndRoute(detail, 'on')}${n > 0 ? ` (${n} new ${n === 1 ? 'trip' : 'trips'})` : ''}`;
    }
    case 'set_trip_crew':
      return `changed the crew of ${tripWords(detail)}`;
    case 'cancel_trip':
      return `cancelled ${tripWords(detail)}${closedWords(detail)}`;
    case 'create_trip': {
      const at = typeof detail.departAt === 'string' ? new Date(detail.departAt) : null;
      const when = at && !Number.isNaN(at.getTime()) ? ` at ${formatIstTime(at)} on ${formatIstDate(at)}` : '';
      return `added a trip of ${busAndRoute(detail, 'on')}${when}`;
    }
    // a customer's enquiry: "sent an enquiry for 2 seats on bus_101"
    case 'send_enquiry':
      return `sent an enquiry${enquiryWords(detail)}`;
    case 'cancel_enquiry':
      return `cancelled their enquiry${enquiryWords(detail)}`;
    // plain verbs, whatever the entity
    case 'create':
      return `added ${thing}`;
    case 'update':
      return entity === 'bus' ? `updated the details of ${thing}` : `updated ${thing}`;
    case 'delete':
      return `deleted ${thing}`;
    default:
      return `made a change to ${thing}`;
  }
}

/** The latest entries in the activity log, newest first, in plain words with the person's name. */
export async function recentActivity(limit: number, database: DbOrTx = appDb): Promise<ActivityEntry[]> {
  // looking at a crew document is kept in the log, but is not news on the overview
  return readActivity(ne(activityLog.action, 'view_document'), limit, database);
}

export type ThingActivity = ActivityEntry & { action: string };

/**
 * What happened to one person, bus or route (`entity` as the log names it: `user`, `crew`, `bus`,
 * `route`), newest first, in the overview's words. A profile's timeline. Read only.
 */
export async function activityFor(
  entity: string,
  entityId: number,
  limit: number,
  database: DbOrTx = appDb,
  opts: { exclude?: string[] } = {},
): Promise<ThingActivity[]> {
  if (!Number.isSafeInteger(entityId) || entityId <= 0) return [];
  const where = [eq(activityLog.entity, entity), eq(activityLog.entityId, entityId)];
  if (opts.exclude && opts.exclude.length > 0) where.push(notInArray(activityLog.action, opts.exclude));
  return readActivity(and(...where), limit, database);
}

export async function readActivity(where: SQL | undefined, limit: number, database: DbOrTx): Promise<ThingActivity[]> {
  const rows = await database
    .select({
      at: activityLog.createdAt,
      userId: activityLog.userId,
      action: activityLog.action,
      entity: activityLog.entity,
      entityId: activityLog.entityId,
      data: activityLog.data,
      who: users.name,
    })
    .from(activityLog)
    .leftJoin(users, eq(users.id, activityLog.userId))
    .where(where)
    .orderBy(desc(activityLog.createdAt), desc(activityLog.id))
    .limit(limit);

  const busIds = [...new Set(rows.filter((r) => r.entity === 'bus' && r.entityId !== null).map((r) => r.entityId as number))];
  const busCodes = new Map<number, string>();
  if (busIds.length > 0) {
    const found = await database.select({ id: buses.id, code: buses.code }).from(buses).where(inArray(buses.id, busIds));
    for (const b of found) busCodes.set(b.id, b.code);
  }

  return rows.map((r) => {
    const detail = asDetail(parseActivityData(r.data));
    const thing = subject(r.entity, r.entityId, r.userId, detail, busCodes);
    const self = r.entity === 'user' && r.entityId !== null && r.entityId === r.userId;
    return { at: r.at, who: r.who ?? 'Someone', action: r.action, text: sentence(r.action, r.entity, thing, detail, self) };
  });
}
