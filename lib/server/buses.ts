import { unlink } from 'node:fs/promises';
import path from 'node:path';
import { and, asc, count, eq, gt, inArray, sql } from 'drizzle-orm';
import { db as appDb, type Db, type DbOrTx } from '@/lib/db/client';
import { buses, busPhotos, schedules, seatLegs, seats, surcharges, trips, users } from '@/lib/db/schema';
import { allowedPatterns, generateLayout } from '@/lib/domain/generateLayout';
import {
  BUS_TYPES,
  DECKS,
  MAX_COLS,
  MAX_ROWS,
  busTypeLine,
  cleanLabel,
  deckSizes,
  labelProblem,
  seatSummary,
  validateLayout,
  type BusType,
  type Deck,
  type DeckSizes,
  type SeatKind,
  type SeatPattern,
  type SeatSpec,
} from '@/lib/domain/layout';
import { env } from '@/lib/env';
import { logActivity } from '@/lib/server/activity';
import { closeOpenEnquiries } from '@/lib/server/enquiry-close';
import { logError } from '@/lib/server/log';
import { UploadError, saveImage } from '@/lib/server/uploads';
import { duplicateKey } from '@/lib/server/users';

/* Buses and their seat layouts, ported from the reviewed bustickets code (dd49c99) and moved to
   the step 2 model: AC or not, a bus type and pattern, lower and upper decks, double berths.
   Every function takes the database last, defaulting to the app's own, so the tests can pass the
   test database. Changes take the acting admin's id and log themselves in the same transaction;
   the Server Actions (bus-actions.ts) check the role first. */

export type BusField =
  | 'code'
  | 'name'
  | 'registration'
  | 'makeModel'
  | 'isAc'
  | 'isActive'
  | 'busType'
  | 'pattern'
  | 'rows'
  | 'amenities'
  | 'layout'
  | 'form';

/** A refusal the admin can be shown as it is, with the field it is about when there is one. */
export class BusError extends Error {
  readonly field: BusField;
  constructor(message: string, field: BusField = 'form') {
    super(message);
    this.name = 'BusError';
    this.field = field;
  }
}

/** A layout that did not pass: one plain sentence per problem. Nothing was changed. */
export class LayoutError extends BusError {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(problems.join('. '), 'layout');
    this.name = 'LayoutError';
    this.problems = problems;
  }
}

export type BusSeat = {
  id: number;
  label: string;
  kind: SeatKind;
  deck: Deck;
  row: number;
  col: number;
  isQuota: boolean;
  isDouble: boolean;
  /** It has a booking, hold or request on some trip: it can be renamed or moved on its deck, never removed. */
  hasBookings: boolean;
};
export type BusPhoto = { id: number; path: string; sort: number };

export type BusDetail = {
  id: number;
  code: string;
  name: string;
  registration: string | null;
  makeModel: string | null;
  isAc: boolean;
  busType: BusType;
  pattern: SeatPattern;
  /** "AC Sleeper 2+1" */
  typeLine: string;
  amenities: string[];
  isActive: boolean;
  seats: BusSeat[];
  /** Each deck's size as its seats need it (an unused deck is 0 x 0). */
  decks: DeckSizes;
  /**
   * What is wrong with the saved layout, in the layout rules' words ([] when it is sound). A layout
   * saved before the rules (a migrated berth overlapping another) still opens, so it can be repaired.
   */
  problems: string[];
  photos: BusPhoto[];
};

export type BusListItem = {
  id: number;
  code: string;
  name: string;
  isActive: boolean;
  isAc: boolean;
  busType: BusType;
  pattern: SeatPattern;
  /** "AC Seater + Sleeper 2+1" */
  typeLine: string;
  /** "24 sleepers (6 lower, 18 upper) + 24 seats", or "No seats yet" */
  summary: string;
  seatCount: number;
  /** How many photos it has. */
  photos: number;
  /** The first photo's path under UPLOAD_DIR (served at /uploads/<path>), or null. */
  coverPath: string | null;
  /** Its active usual conductors, by name (several may share a bus). */
  conductors: { id: number; name: string }[];
};

/** The bus number: lower-case letters, digits, _ or -, 2 to 64 long, like bus_101. */
const CODE = /^[a-z0-9][a-z0-9_-]{1,63}$/;
export const MIN_ROWS = 2;
export const MAX_ROWS_ASKED = 20;


/** MariaDB hands json columns back as text; MySQL as values. Either way, a list of strings. */
export function parseAmenities(value: unknown): string[] {
  let v = value;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return [];
    }
  }
  return Array.isArray(v) ? v.filter((a): a is string => typeof a === 'string') : [];
}

/** Trim, drop blanks and repeats (ignoring case), keep at most 20 short names. */
export function cleanAmenities(list: unknown): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of Array.isArray(list) ? list : []) {
    if (typeof raw !== 'string') continue;
    const a = raw.trim().replace(/\s+/g, ' ').slice(0, 40);
    if (!a || seen.has(a.toLowerCase())) continue;
    seen.add(a.toLowerCase());
    out.push(a);
  }
  return out.slice(0, 20);
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '');

export function cleanCode(code: unknown): string {
  const c = text(code).toLowerCase();
  if (!c) throw new BusError('Type the bus number, like bus_105', 'code');
  if (!CODE.test(c)) throw new BusError('Use 2 to 64 letters, digits, _ or -, with no spaces, like bus_105', 'code');
  return c;
}

export function cleanName(name: unknown): string {
  const n = text(name);
  if (!n) throw new BusError('Give the bus a name passengers will see, like Kaveri Express', 'name');
  if (n.length > 191) throw new BusError('Keep the name under 191 characters', 'name');
  return n;
}

/** "tn 01 ab 1234" -> "TN 01 AB 1234"; blank -> null. */
export function cleanRegistration(value: unknown): string | null {
  const r = text(value).toUpperCase();
  if (!r) return null;
  if (r.length > 20) throw new BusError('Keep the registration number to 20 characters, like TN 01 AB 1234', 'registration');
  return r;
}

export function cleanMakeModel(value: unknown): string | null {
  const m = text(value);
  if (!m) return null;
  if (m.length > 80) throw new BusError('Keep the make and model to 80 characters', 'makeModel');
  return m;
}

/** AC or not has to be answered: a missing value is never taken as Non-AC. */
function cleanIsAc(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new BusError('Choose AC or Non-AC', 'isAc');
  return value;
}

const isBusType = (v: unknown): v is BusType => typeof v === 'string' && (BUS_TYPES as readonly string[]).includes(v);

export type CreateBusInput = {
  code: string;
  name: string;
  registration?: string;
  makeModel?: string;
  isAc: boolean;
  busType: BusType;
  pattern: SeatPattern;
  /** Seat rows for a seater bus, berth rows otherwise: 2 to 20. */
  rows: number;
  /** Seater 2+2 only: five across at the back. On unless false. */
  fullBackRow?: boolean;
  amenities: string[];
};

/**
 * Add a bus with its standard layout from the generator, in one transaction: the bus, its seats and
 * the `create_bus` log entry are kept or dropped together. Throws BusError (with its field) for
 * anything the admin can fix. Returns the new bus's id.
 */
export async function createBusWithLayout(input: CreateBusInput, actorId: number, database: DbOrTx = appDb): Promise<number> {
  const code = cleanCode(input?.code);
  const name = cleanName(input?.name);
  const registration = cleanRegistration(input?.registration);
  const makeModel = cleanMakeModel(input?.makeModel);
  if (!isBusType(input?.busType)) throw new BusError('Choose seater, sleeper or seater + sleeper', 'busType');
  const busType = input.busType;
  const patterns = allowedPatterns(busType);
  if (!patterns.includes(input.pattern)) {
    throw new BusError(`This type comes in ${patterns.join(' or ')}`, 'pattern');
  }
  const pattern = input.pattern;
  const rows = Number(input.rows);
  if (!Number.isInteger(rows) || rows < MIN_ROWS || rows > MAX_ROWS_ASKED) {
    throw new BusError(`Choose ${MIN_ROWS} to ${MAX_ROWS_ASKED} rows`, 'rows');
  }
  const amenities = cleanAmenities(input.amenities);
  const isAc = cleanIsAc(input.isAc);
  const layout = generateLayout({ busType, pattern, rows, fullBackRow: input.fullBackRow !== false });
  // the generator is tested, but nothing is stored without passing the same rules as an edited layout
  const problems = validateLayout(layout.seats, layout.decks);
  if (problems.length) throw new LayoutError(problems);

  const taken = async (db: DbOrTx) => {
    const [other] = await db.select({ name: buses.name }).from(buses).where(eq(buses.code, code)).limit(1);
    return other ? new BusError(`That bus number is already used by ${other.name}`, 'code') : null;
  };
  const already = await taken(database);
  if (already) throw already;

  try {
    return await database.transaction(async (tx) => {
      const [res] = await tx.insert(buses).values({ code, name, registration, makeModel, isAc, busType, seatPattern: pattern, amenities });
      const id = Number(res.insertId);
      await tx.insert(seats).values(
        layout.seats.map((s) => ({
          busId: id,
          label: s.label,
          kind: s.kind,
          deck: s.deck,
          row: s.row,
          col: s.col,
          isQuota: false,
          isDouble: s.isDouble === true,
        })),
      );
      await logActivity(
        actorId,
        'create_bus',
        'bus',
        id,
        { code, name, type: busTypeLine({ isAc, busType, pattern }), seats: layout.seats.length },
        tx,
      );
      return id;
    });
  } catch (error) {
    // two admins adding the same number at once: the unique index has the last word
    if (duplicateKey(error) !== null) throw (await taken(database)) ?? new BusError('That bus number is already used', 'code');
    throw error;
  }
}

const asPattern = (value: string): SeatPattern => (value === '2+1' || value === '1+1' ? value : '2+2');

/** A bus with its seats (deck, row, column order), its deck sizes and photos (in order). Null if there is none. */
export async function getBus(id: number, database: DbOrTx = appDb): Promise<BusDetail | null> {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const [bus] = await database.select().from(buses).where(eq(buses.id, id)).limit(1);
  if (!bus) return null;
  const [seatRows, photoRows] = await Promise.all([
    database
      .select({
        id: seats.id,
        label: seats.label,
        kind: seats.kind,
        deck: seats.deck,
        row: seats.row,
        col: seats.col,
        isQuota: seats.isQuota,
        isDouble: seats.isDouble,
      })
      .from(seats)
      .where(eq(seats.busId, id))
      .orderBy(asc(seats.deck), asc(seats.row), asc(seats.col)),
    database
      .select({ id: busPhotos.id, path: busPhotos.path, sort: busPhotos.sort })
      .from(busPhotos)
      .where(eq(busPhotos.busId, id))
      .orderBy(asc(busPhotos.sort), asc(busPhotos.id)),
  ]);
  const booked = new Set(
    seatRows.length
      ? (
          await database
            .selectDistinct({ seatId: seatLegs.seatId })
            .from(seatLegs)
            .where(inArray(seatLegs.seatId, seatRows.map((s) => s.id)))
        ).map((r) => r.seatId)
      : [],
  );
  const list = seatRows.map((s) => ({ ...s, isQuota: Boolean(s.isQuota), isDouble: Boolean(s.isDouble), hasBookings: booked.has(s.id) }));
  const pattern = asPattern(bus.seatPattern);
  const decks = deckSizes(list);
  return {
    id: bus.id,
    code: bus.code,
    name: bus.name,
    registration: bus.registration,
    makeModel: bus.makeModel,
    isAc: Boolean(bus.isAc),
    busType: bus.busType,
    pattern,
    typeLine: busTypeLine({ isAc: Boolean(bus.isAc), busType: bus.busType, pattern }),
    amenities: parseAmenities(bus.amenities),
    isActive: Boolean(bus.isActive),
    seats: list,
    decks,
    problems: validateLayout(list, decks),
    photos: photoRows,
  };
}

/** Every bus, by number, with its type line, seat summary, photos, cover and active usual conductors. */
export async function listBuses(database: DbOrTx = appDb): Promise<BusListItem[]> {
  const rows = await database.select().from(buses).orderBy(asc(buses.code));
  if (rows.length === 0) return [];
  const ids = rows.map((b) => b.id);
  const [seatRows, photos, conductors] = await Promise.all([
    database.select({ busId: seats.busId, kind: seats.kind, deck: seats.deck }).from(seats).where(inArray(seats.busId, ids)),
    database
      .select({ busId: busPhotos.busId, path: busPhotos.path })
      .from(busPhotos)
      .where(inArray(busPhotos.busId, ids))
      .orderBy(asc(busPhotos.sort), asc(busPhotos.id)),
    database
      .select({ id: users.id, name: users.name, busId: users.busId })
      .from(users)
      .where(and(eq(users.role, 'conductor'), eq(users.status, 'active'), inArray(users.busId, ids)))
      .orderBy(asc(users.name), asc(users.id)),
  ]);
  return rows.map((b) => {
    const mine = seatRows.filter((s) => s.busId === b.id);
    const own = photos.filter((p) => p.busId === b.id);
    const pattern = asPattern(b.seatPattern);
    return {
      id: b.id,
      code: b.code,
      name: b.name,
      isActive: Boolean(b.isActive),
      isAc: Boolean(b.isAc),
      busType: b.busType,
      pattern,
      typeLine: busTypeLine({ isAc: Boolean(b.isAc), busType: b.busType, pattern }),
      summary: seatSummary(mine),
      seatCount: mine.length,
      photos: own.length,
      coverPath: own[0]?.path ?? null,
      conductors: conductors.filter((u) => u.busId === b.id).map((u) => ({ id: u.id, name: u.name })),
    };
  });
}

// ---------- the bus page: details, layout, photos, delete ----------

async function mustExist(id: number, database: DbOrTx): Promise<void> {
  if (!Number.isSafeInteger(id) || id <= 0) throw new BusError('That bus does not exist');
  const [row] = await database.select({ id: buses.id }).from(buses).where(eq(buses.id, id)).limit(1);
  if (!row) throw new BusError('That bus does not exist');
}

export type UpdateBusInput = {
  name: string;
  registration?: string;
  makeModel?: string;
  isAc: boolean;
  amenities: string[];
  isActive: boolean;
};

/**
 * Change a bus's details: name, registration, make and model, AC, amenities and whether it is in
 * service. The number, type and pattern stay. Saved and logged (`update_bus`) together. Taken out
 * of service, the open enquiries on its trips still to come are cancelled ("This bus is no longer
 * running"), and the log says how many.
 */
export async function updateBus(busId: number, input: UpdateBusInput, actorId: number, database: DbOrTx = appDb): Promise<void> {
  const name = cleanName(input?.name);
  const registration = cleanRegistration(input?.registration);
  const makeModel = cleanMakeModel(input?.makeModel);
  const isAc = cleanIsAc(input?.isAc);
  if (typeof input?.isActive !== 'boolean') throw new BusError('Choose whether the bus is in service', 'isActive');
  const isActive = input.isActive;
  const amenities = cleanAmenities(input.amenities);
  await mustExist(busId, database);
  await (database as Db).transaction(async (tx) => {
    // the bus first, then its trips, then their enquiries: the same order as every other change
    const [before] = await tx.select({ isActive: buses.isActive }).from(buses).where(eq(buses.id, busId)).for('update');
    await tx.update(buses).set({ name, registration, makeModel, isAc, amenities, isActive }).where(eq(buses.id, busId));
    let closedEnquiries = 0;
    if (before?.isActive && !isActive) {
      const ahead = await tx
        .select({ id: trips.id })
        .from(trips)
        .where(and(eq(trips.busId, busId), eq(trips.status, 'scheduled'), gt(trips.departAt, new Date())))
        .orderBy(asc(trips.id))
        .for('update');
      closedEnquiries = await closeOpenEnquiries(
        ahead.map((t) => t.id),
        'This bus is no longer running',
        actorId,
        tx,
      );
    }
    await logActivity(
      actorId,
      'update_bus',
      'bus',
      busId,
      { name, registration, makeModel, isAc, amenities, isActive, ...(closedEnquiries ? { closedEnquiries } : {}) },
      tx,
    );
  });
}

/** One seat as the layout editor sends it. `id` is set for a seat that is already saved. */
export type SeatInput = SeatSpec & { id?: number };

const KINDS: readonly SeatKind[] = ['seater', 'sleeper'];

/** What a Server Action may have been sent: never trust its shape. */
type RawSeat = { [K in keyof SeatInput]?: unknown };

/** Check the shape of what the editor sent, before the layout rules. Decks and kinds are whitelisted here. */
function normalise(input: unknown): { seats: SeatInput[]; problems: string[] } {
  const problems: string[] = [];
  if (!Array.isArray(input)) return { seats: [], problems: ['The layout did not arrive. Try again.'] };
  if (input.length > 200) problems.push('A bus can have at most 200 seats');
  const out: SeatInput[] = [];
  for (const item of input.slice(0, 200)) {
    const raw: RawSeat = item !== null && typeof item === 'object' ? (item as RawSeat) : {};
    const label = cleanLabel(typeof raw.label === 'string' ? raw.label : '');
    const where = label || 'A seat';
    const bad = labelProblem(label);
    if (bad) problems.push(bad);
    if (!DECKS.includes(raw.deck as Deck) || !KINDS.includes(raw.kind as SeatKind)) {
      problems.push(`${where} has an unknown deck or seat type`);
      continue;
    }
    const row = Number(raw.row);
    const col = Number(raw.col);
    if (!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || col < 0 || row >= MAX_ROWS || col >= MAX_COLS) {
      problems.push(`${where} is off the grid`);
      continue;
    }
    const kind = raw.kind as SeatKind;
    const id = raw.id == null ? undefined : Number(raw.id);
    out.push({
      id: id !== undefined && Number.isSafeInteger(id) && id > 0 ? id : undefined,
      label,
      kind,
      deck: raw.deck as Deck,
      row,
      col,
      isQuota: raw.isQuota === true,
      // only a berth can be half of a double berth
      isDouble: kind === 'sleeper' && raw.isDouble === true,
    });
  }
  return { seats: out, problems };
}

/** The deck sizes the editor sent, each held to the largest grid; a size left out is the largest grid. */
function cleanDecks(raw: unknown): DeckSizes {
  const given = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const size = (value: unknown, max: number) => {
    const n = Number(value);
    return value != null && Number.isInteger(n) && n >= 0 ? Math.min(n, max) : max;
  };
  const deck = (d: Deck) => {
    const v = given[d] !== null && typeof given[d] === 'object' ? (given[d] as Record<string, unknown>) : {};
    return { rows: size(v.rows, MAX_ROWS), cols: size(v.cols, MAX_COLS) };
  };
  return { lower: deck('lower'), upper: deck('upper') };
}

/**
 * Replace a bus's layout with this one, given as the seats alone or with the deck sizes the editor
 * shows (each held to MAX_ROWS x MAX_COLS; every seat must fit its deck). Seats sent with their id are
 * kept (renamed or moved in place); one sent without takes over the saved seat with the same label,
 * or is new. Saved seats left out are removed. A seat with seat legs (a booking, hold or request on
 * any trip) can be renamed or moved on its deck, but never removed or moved to the other deck.
 * All or nothing, logged as `update_layout`; rejects with a LayoutError listing every problem.
 */
export async function saveLayout(
  busId: number,
  layout: SeatInput[] | { seats: SeatInput[]; decks?: Partial<DeckSizes> },
  actorId: number,
  database: DbOrTx = appDb,
): Promise<void> {
  await mustExist(busId, database);
  const sent = Array.isArray(layout) ? { seats: layout, decks: undefined } : layout;
  const { seats: wanted, problems } = normalise(sent?.seats);
  problems.push(...validateLayout(wanted, cleanDecks(sent?.decks)));
  if (problems.length) throw new LayoutError([...new Set(problems)]);

  // inside a caller's transaction this becomes a savepoint, so either way it is all or nothing
  await (database as Db).transaction(async (tx) => {
    const existing = await tx
      .select({ id: seats.id, label: seats.label, deck: seats.deck, kind: seats.kind })
      .from(seats)
      .where(eq(seats.busId, busId));
    const byId = new Map(existing.map((s) => [s.id, s]));

    // match each wanted seat to a saved one: by id first, then by label
    const claimed = new Set<number>();
    for (const s of wanted) {
      if (s.id === undefined) continue;
      if (!byId.has(s.id)) throw new LayoutError([`${s.label} belongs to another bus. Reload the page and try again.`]);
      if (claimed.has(s.id)) throw new LayoutError([`${s.label} was sent twice. Reload the page and try again.`]);
      claimed.add(s.id);
    }
    const matched = wanted.map((s) => {
      if (s.id !== undefined) return s;
      const same = existing.find((e) => !claimed.has(e.id) && e.label.toUpperCase() === s.label);
      if (!same) return s;
      claimed.add(same.id);
      return { ...s, id: same.id };
    });

    // seats with any seat legs stay on their deck, keep their kind (fares and tickets go by the seat
    // class) and are never removed
    const used = new Set(
      existing.length
        ? (
            await tx
              .selectDistinct({ seatId: seatLegs.seatId })
              .from(seatLegs)
              .where(inArray(seatLegs.seatId, existing.map((e) => e.id)))
          ).map((r) => r.seatId)
        : [],
    );
    const removed = existing.filter((e) => !claimed.has(e.id));
    const refusals: string[] = [];
    for (const e of removed) {
      if (used.has(e.id)) refusals.push(`${e.label} has bookings, so it can't be removed`);
    }
    for (const s of matched) {
      const before = s.id !== undefined ? byId.get(s.id) : undefined;
      if (before && used.has(before.id) && before.deck !== s.deck) {
        refusals.push(`${before.label} has bookings, so it can't move to the other deck`);
      }
      if (before && used.has(before.id) && before.kind !== s.kind) {
        refusals.push(`${before.label} has bookings, so it can't change to ${s.kind === 'sleeper' ? 'a berth' : 'a seat'}`);
      }
    }
    if (refusals.length) throw new LayoutError(refusals);

    if (removed.length) await tx.delete(seats).where(inArray(seats.id, removed.map((e) => e.id)));

    // kept seats may swap labels or places: park them on spare values first so no unique key trips
    const kept = matched.filter((s): s is SeatInput & { id: number } => s.id !== undefined);
    for (const s of kept) {
      await tx
        .update(seats)
        .set({ label: `~${s.id}`.slice(0, 16), row: -s.id, col: -1 })
        .where(and(eq(seats.id, s.id), eq(seats.busId, busId)));
    }
    for (const s of kept) {
      await tx
        .update(seats)
        .set({ label: s.label, kind: s.kind, deck: s.deck, row: s.row, col: s.col, isQuota: s.isQuota === true, isDouble: s.isDouble === true })
        .where(and(eq(seats.id, s.id), eq(seats.busId, busId)));
    }
    const fresh = matched.filter((s) => s.id === undefined);
    if (fresh.length) {
      await tx.insert(seats).values(
        fresh.map((s) => ({
          busId,
          label: s.label,
          kind: s.kind,
          deck: s.deck,
          row: s.row,
          col: s.col,
          isQuota: s.isQuota === true,
          isDouble: s.isDouble === true,
        })),
      );
    }
    // the bus type follows the layout (the type line, and later the search filters, read it); the
    // pattern stays as the bus was created
    const busType = typeOf(matched);
    if (busType) await tx.update(buses).set({ busType }).where(eq(buses.id, busId));
    await logActivity(
      actorId,
      'update_layout',
      'bus',
      busId,
      { seats: matched.length, added: fresh.length, removed: removed.length, layout: seatSummary(matched), busType },
      tx,
    );
  });
}

/** What a layout makes the bus: seats only, berths only, or both. Null with no seats (the type is left alone). */
export function typeOf(list: Pick<SeatSpec, 'kind'>[]): BusType | null {
  const chairs = list.some((s) => s.kind === 'seater');
  const berths = list.some((s) => s.kind === 'sleeper');
  if (chairs && berths) return 'seater_sleeper';
  if (chairs) return 'seater';
  if (berths) return 'sleeper';
  return null;
}

const MAX_PHOTOS = 12;

/** Store a photo for a bus, after the ones it already has, and log `add_photo`. */
export async function addBusPhoto(busId: number, file: File, actorId: number, database: DbOrTx = appDb): Promise<BusPhoto> {
  await mustExist(busId, database);
  const [{ n }] = await database.select({ n: count() }).from(busPhotos).where(eq(busPhotos.busId, busId));
  if (Number(n) >= MAX_PHOTOS) throw new BusError(`A bus can have up to ${MAX_PHOTOS} photos. Remove one first.`);
  const { path: saved } = await saveImage(file, 'bus-photos');
  try {
    return await (database as Db).transaction(async (tx) => {
      const [{ top }] = await tx
        .select({ top: sql<number | null>`max(${busPhotos.sort})` })
        .from(busPhotos)
        .where(eq(busPhotos.busId, busId));
      const sort = top == null ? 0 : Number(top) + 1;
      const [res] = await tx.insert(busPhotos).values({ busId, path: saved, sort });
      const id = Number(res.insertId);
      await logActivity(actorId, 'add_photo', 'bus', busId, { photoId: id }, tx);
      return { id, path: saved, sort };
    });
  } catch (error) {
    await removeFile(saved);
    throw error;
  }
}

/** A photo that could not be saved, by its file name, with the reason fit to show. */
export type PhotoError = { name: string; message: string };

/**
 * Add a bus with its layout (as createBusWithLayout, which throws if the bus is refused), then save
 * each photo after it, in order, with addBusPhoto: the first becomes the cover. A photo that fails
 * never loses the bus; it is reported by name with the reason instead. The Add-a-bus screen does the
 * same in separate requests (the bus, then one request per photo) so no request carries more than
 * one photo; this is the one-call form for scripts and tests.
 */
export async function createBusWithPhotos(
  input: CreateBusInput,
  photos: File[],
  actorId: number,
  database: DbOrTx = appDb,
): Promise<{ busId: number; photoErrors: PhotoError[] }> {
  const busId = await createBusWithLayout(input, actorId, database);
  const photoErrors: PhotoError[] = [];
  for (const file of photos) {
    try {
      await addBusPhoto(busId, file, actorId, database);
    } catch (error) {
      // the bus is made already: whatever goes wrong with one photo is reported, never thrown
      const known = error instanceof BusError || error instanceof UploadError;
      if (!known) logError('Saving a new bus photo failed', error);
      photoErrors.push({ name: file.name, message: known ? error.message : 'The photo was not added. Try again.' });
    }
  }
  return { busId, photoErrors };
}

/** Remove one photo, then its file, logging `remove_photo`. Returns its bus, or null if it was already gone. */
export async function removeBusPhoto(photoId: number, actorId: number, database: DbOrTx = appDb): Promise<number | null> {
  if (!Number.isSafeInteger(photoId) || photoId <= 0) return null;
  const [photo] = await database.select().from(busPhotos).where(eq(busPhotos.id, photoId)).limit(1);
  if (!photo) return null;
  await (database as Db).transaction(async (tx) => {
    await tx.delete(busPhotos).where(eq(busPhotos.id, photoId));
    await logActivity(actorId, 'remove_photo', 'bus', photo.busId, { photoId }, tx);
  });
  await removeFile(photo.path);
  return photo.busId;
}

/** Put a bus's photos in this order (the first is the cover). Every photo of the bus must be named once. */
export async function reorderBusPhotos(busId: number, photoIds: number[], actorId: number, database: DbOrTx = appDb): Promise<void> {
  await mustExist(busId, database);
  const current = await database.select({ id: busPhotos.id }).from(busPhotos).where(eq(busPhotos.busId, busId));
  const ids = new Set(current.map((p) => p.id));
  const list = Array.isArray(photoIds) ? photoIds : [];
  if (list.length !== ids.size || new Set(list).size !== ids.size || !list.every((id) => ids.has(id))) {
    throw new BusError('The photos changed while you were ordering them. Reload the page and try again.');
  }
  await (database as Db).transaction(async (tx) => {
    for (const [i, id] of list.entries()) {
      await tx.update(busPhotos).set({ sort: i }).where(and(eq(busPhotos.id, id), eq(busPhotos.busId, busId)));
    }
    await logActivity(actorId, 'reorder_photos', 'bus', busId, { photoIds: list }, tx);
  });
}

/**
 * Remove a bus that has never run, with its seats and photos, and log `delete_bus`. Refused while any
 * trip, schedule, conductor (anyone tied to it) or surcharge refers to it. Returns its number.
 */
export async function deleteBus(busId: number, actorId: number, database: DbOrTx = appDb): Promise<string> {
  await mustExist(busId, database);
  const n = async (q: Promise<{ n: number }[]>) => Number((await q)[0]?.n ?? 0);
  const [tripCount, scheduleCount, peopleCount, surchargeCount] = await Promise.all([
    n(database.select({ n: count() }).from(trips).where(eq(trips.busId, busId))),
    n(database.select({ n: count() }).from(schedules).where(eq(schedules.busId, busId))),
    n(database.select({ n: count() }).from(users).where(eq(users.busId, busId))),
    n(database.select({ n: count() }).from(surcharges).where(eq(surcharges.busId, busId))),
  ]);
  if (tripCount) {
    throw new BusError(`This bus has ${tripCount === 1 ? 'a trip' : `${tripCount} trips`}. Take it out of service instead of deleting it.`);
  }
  if (scheduleCount) throw new BusError('This bus is on a schedule. Remove the schedule first.');
  if (peopleCount) {
    const [who] = await database.select({ name: users.name }).from(users).where(eq(users.busId, busId)).orderBy(asc(users.name)).limit(1);
    throw new BusError(`${who?.name ?? 'A conductor'} has this as their usual bus. Change it on their page first.`);
  }
  if (surchargeCount) throw new BusError('A surcharge is set for this bus. Remove it first.');

  const [bus] = await database.select({ code: buses.code, name: buses.name }).from(buses).where(eq(buses.id, busId));
  const photos = await database.select({ path: busPhotos.path }).from(busPhotos).where(eq(busPhotos.busId, busId));
  await (database as Db).transaction(async (tx) => {
    await tx.delete(busPhotos).where(eq(busPhotos.busId, busId));
    await tx.delete(seats).where(eq(seats.busId, busId));
    await tx.delete(buses).where(eq(buses.id, busId));
    await logActivity(actorId, 'delete_bus', 'bus', busId, { code: bus.code, name: bus.name }, tx);
  });
  await Promise.all(photos.map((p) => removeFile(p.path)));
  return bus.code;
}

/** Delete a stored upload, quietly: a missing file is already the wanted result. Never outside UPLOAD_DIR. */
async function removeFile(relative: string): Promise<void> {
  const base = path.resolve(env.UPLOAD_DIR);
  const target = path.resolve(base, relative);
  const rel = path.relative(base, target);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return;
  await unlink(target).catch(() => {});
}
