import { and, asc, eq, inArray } from 'drizzle-orm';
import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { buses, busPhotos, seats, users } from '@/lib/db/schema';
import { allowedPatterns, generateLayout } from '@/lib/domain/generateLayout';
import {
  BUS_TYPES,
  busTypeLine,
  deckSizes,
  seatSummary,
  type BusType,
  type Deck,
  type DeckSizes,
  type SeatKind,
  type SeatPattern,
} from '@/lib/domain/layout';
import { logActivity } from '@/lib/server/activity';
import { duplicateKey } from '@/lib/server/users';

/* Buses and their seat layouts, ported from the reviewed bustickets code (dd49c99) and moved to
   the step 2 model: AC or not, a bus type and pattern, lower and upper decks, double berths.
   Every function takes the database last, defaulting to the app's own, so the tests can pass the
   test database. Changes take the acting admin's id and log themselves in the same transaction;
   the Server Actions (bus-actions.ts) check the role first. */

export type BusField = 'code' | 'name' | 'registration' | 'makeModel' | 'isAc' | 'busType' | 'pattern' | 'rows' | 'amenities' | 'form';

/** A refusal the admin can be shown as it is, with the field it is about when there is one. */
export class BusError extends Error {
  readonly field: BusField;
  constructor(message: string, field: BusField = 'form') {
    super(message);
    this.name = 'BusError';
    this.field = field;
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
  /** Its active conductor, if it has one. */
  conductor: { id: number; name: string } | null;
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
  const isAc = input.isAc === true;
  const layout = generateLayout({ busType, pattern, rows, fullBackRow: input.fullBackRow !== false });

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
  const list = seatRows.map((s) => ({ ...s, isQuota: Boolean(s.isQuota), isDouble: Boolean(s.isDouble) }));
  const pattern = asPattern(bus.seatPattern);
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
    decks: deckSizes(list),
    photos: photoRows,
  };
}

/** Every bus, by number, with its type line, seat summary, photos, cover and active conductor. */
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
      .orderBy(asc(users.id)),
  ]);
  return rows.map((b) => {
    const mine = seatRows.filter((s) => s.busId === b.id);
    const own = photos.filter((p) => p.busId === b.id);
    const c = conductors.find((u) => u.busId === b.id);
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
      conductor: c ? { id: c.id, name: c.name } : null,
    };
  });
}
