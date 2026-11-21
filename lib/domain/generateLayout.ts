// Builds a standard layout from a few answers (type, pattern, length). Pure: no database, no randomness.
//
// Conventions (Indian bus seat maps): row 0 is the front of the bus, the driver sits front right and the door is
// front left, both drawn outside the grid. The aisle is an empty column. Labels run front to back, left to right:
// seats S1..., lower berths L1..., upper berths U1...; each half of a double berth has its own label.
import {
  deckSizes,
  type BusType,
  type Deck,
  type DeckSizes,
  type SeatPattern,
  type SeatSpec,
} from '@/lib/domain/layout';

export type GenerateInput = {
  busType: BusType;
  pattern: SeatPattern;
  /** Seat rows for a seater bus; berth rows (two grid rows each) for a sleeper or seater + sleeper bus. */
  rows: number;
  /** Seater 2+2 only: the back row runs five across, filling the aisle. On unless set to false. */
  fullBackRow?: boolean;
};

const PATTERNS: Record<BusType, SeatPattern[]> = {
  seater: ['2+2', '2+1'],
  sleeper: ['2+1', '1+1'],
  seater_sleeper: ['2+1'],
};

/** The patterns a bus type comes in, the usual one first. */
export function allowedPatterns(busType: BusType): SeatPattern[] {
  return [...PATTERNS[busType]];
}

/** A sensible length to start from: seat rows for a seater bus, berth rows otherwise. */
export function defaultRows(busType: BusType, pattern: SeatPattern): number {
  if (busType === 'seater') return pattern === '2+1' ? 12 : 10;
  return 6;
}

type Spot = { col: number; isDouble?: boolean };

/** Columns of one row, left to right. The aisle is the column left out. */
const SEATER_COLS: Record<'2+2' | '2+1', number[]> = { '2+2': [0, 1, 3, 4], '2+1': [0, 2, 3] };
const BERTH_SPOTS: Record<'2+1' | '1+1', Spot[]> = {
  '2+1': [{ col: 0 }, { col: 2, isDouble: true }, { col: 3, isDouble: true }],
  '1+1': [{ col: 0 }, { col: 2 }],
};

/** Berth rows on one deck: one berth every two grid rows. */
function berths(deck: Deck, rows: number, spots: Spot[]): SeatSpec[] {
  const out: SeatSpec[] = [];
  const prefix = deck === 'upper' ? 'U' : 'L';
  let n = 1;
  for (let r = 0; r < rows; r++) {
    for (const spot of spots) {
      out.push({ label: `${prefix}${n++}`, kind: 'sleeper', deck, row: r * 2, col: spot.col, isDouble: spot.isDouble === true });
    }
  }
  return out;
}

/** Seats on the lower deck, one row of `cols` per grid row; the back row may take extra columns. */
function chairs(rows: number, cols: number[], backRow: number[] = cols): SeatSpec[] {
  const out: SeatSpec[] = [];
  let n = 1;
  for (let r = 0; r < rows; r++) {
    for (const col of r === rows - 1 ? backRow : cols) {
      out.push({ label: `S${n++}`, kind: 'seater', deck: 'lower', row: r, col, isDouble: false });
    }
  }
  return out;
}

/** A standard layout for the answers given, with each deck's size (an unused deck is 0 x 0). */
export function generateLayout(input: GenerateInput): { seats: SeatSpec[]; decks: DeckSizes } {
  const { busType, pattern, rows } = input;
  if (!PATTERNS[busType]?.includes(pattern)) {
    throw new RangeError(`A ${busType} bus does not come in ${pattern}`);
  }
  if (!Number.isInteger(rows) || rows < 1) {
    throw new RangeError('Rows must be a whole number, at least 1');
  }

  let seats: SeatSpec[];
  if (busType === 'seater') {
    const p = pattern as '2+2' | '2+1';
    const full = p === '2+2' && input.fullBackRow !== false;
    seats = chairs(rows, SEATER_COLS[p], full ? [0, 1, 2, 3, 4] : SEATER_COLS[p]);
  } else if (busType === 'sleeper') {
    const spots = BERTH_SPOTS[pattern as '2+1' | '1+1'];
    seats = [...berths('lower', rows, spots), ...berths('upper', rows, spots)];
  } else {
    // seater + sleeper 2+1: lower = single berths left, aisle, two seats per row right (two seat rows beside
    // each berth); upper = single berths left, aisle, double berths right
    const lowerBerths = berths('lower', rows, [{ col: 0 }]);
    const lowerSeats = chairs(rows * 2, [2, 3]);
    seats = [...lowerSeats, ...lowerBerths, ...berths('upper', rows, BERTH_SPOTS['2+1'])];
  }

  return { seats, decks: deckSizes(seats) };
}
