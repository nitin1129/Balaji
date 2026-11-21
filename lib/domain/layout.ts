// Seat layouts: the shapes, the rules a layout must follow before it is saved, and how it reads in words.
//
// A bus has a lower deck and an upper deck, each a grid whose row 0 is the front of the bus. Seats (seaters)
// sit on the lower deck only and take one cell. Sleeper berths sit on either deck and take one column by two
// rows; a berth's `row` is its top (front) row. Half of a double berth (two beds side by side, sold
// separately) is flagged `isDouble`.

export type Deck = 'lower' | 'upper';
export type SeatKind = 'seater' | 'sleeper';
export type BusType = 'seater' | 'sleeper' | 'seater_sleeper';
export type SeatPattern = '2+2' | '2+1' | '1+1';

export const DECKS: readonly Deck[] = ['lower', 'upper'];
export const BUS_TYPES: readonly BusType[] = ['seater', 'sleeper', 'seater_sleeper'];
export const SEAT_PATTERNS: readonly SeatPattern[] = ['2+2', '2+1', '1+1'];

export type SeatSpec = {
  label: string;
  kind: SeatKind;
  deck: Deck;
  row: number;
  col: number;
  isDouble?: boolean;
  isQuota?: boolean;
};

export type DeckSize = { rows: number; cols: number };
export type DeckSizes = Record<Deck, DeckSize>;

// a grid this size is far bigger than any bus; it only stops nonsense numbers (20 berth rows = 40 grid rows)
export const MAX_ROWS = 40;
export const MAX_COLS = 8;

/** How many grid rows a seat takes: a berth is two rows long, a seat one. */
export function seatHeight(seat: { kind: SeatKind }): number {
  return seat.kind === 'sleeper' ? 2 : 1;
}

const noun = (seat: { kind: SeatKind }) => (seat.kind === 'sleeper' ? 'berth' : 'seat');

/**
 * Checks a layout before it is saved. Returns one readable sentence per problem, or [] when it is sound.
 * Pass the deck sizes to also check that every seat fits its deck; without them the largest grid is used.
 */
export function validateLayout(seats: SeatSpec[], decks?: Partial<DeckSizes>): string[] {
  const problems: string[] = [];

  const seenLabels = new Set<string>();
  const reportedLabels = new Set<string>();
  // "deck:row:col" -> the seat already covering that cell
  const covered = new Map<string, SeatSpec>();
  const reportedPairs = new Set<string>();

  for (const seat of seats) {
    if (seenLabels.has(seat.label)) {
      if (!reportedLabels.has(seat.label)) {
        problems.push(`Duplicate label "${seat.label}"`);
        reportedLabels.add(seat.label);
      }
    } else {
      seenLabels.add(seat.label);
    }

    if (seat.kind === 'seater' && seat.deck !== 'lower') {
      problems.push(`${seat.label} is a seat on the ${seat.deck} deck. Seats go on the lower deck only`);
    }

    const height = seatHeight(seat);
    const size = decks?.[seat.deck] ?? { rows: MAX_ROWS, cols: MAX_COLS };
    const inside =
      Number.isInteger(seat.row) && Number.isInteger(seat.col) && seat.row >= 0 && seat.col >= 0 && seat.row < size.rows && seat.col < size.cols;
    if (!inside) {
      problems.push(`${seat.label} is outside the ${seat.deck} deck`);
    } else if (seat.row + height > size.rows) {
      problems.push(`${seat.label} runs past the last row of the ${seat.deck} deck`);
    }

    for (let r = seat.row; r < seat.row + height; r++) {
      const cell = `${seat.deck}:${r}:${seat.col}`;
      const other = covered.get(cell);
      if (!other) {
        covered.set(cell, seat);
        continue;
      }
      const pair = `${other.label}\u0000${seat.label}`;
      if (other !== seat && !reportedPairs.has(pair)) {
        problems.push(`${seat.label} overlaps ${noun(other)} ${other.label}`);
        reportedPairs.add(pair);
      }
    }
  }

  return problems;
}

/** Each deck's size as its seats need it: rows to the end of the last berth or seat, columns to the last one. */
export function deckSizes(seats: Pick<SeatSpec, 'kind' | 'deck' | 'row' | 'col'>[]): DeckSizes {
  const out: DeckSizes = { lower: { rows: 0, cols: 0 }, upper: { rows: 0, cols: 0 } };
  for (const s of seats) {
    const d = out[s.deck];
    d.rows = Math.max(d.rows, s.row + seatHeight(s));
    d.cols = Math.max(d.cols, s.col + 1);
  }
  return out;
}

/** The letter a label starts with: S for seats, L for lower berths, U for upper berths. */
export function labelPrefix(kind: SeatKind, deck: Deck): 'S' | 'L' | 'U' {
  if (kind === 'seater') return 'S';
  return deck === 'upper' ? 'U' : 'L';
}

/** The lowest unused label for a new seat or berth (S1, L2, U3...). Labels are compared without case. */
export function nextFreeLabel(seats: { label: string }[], kind: SeatKind, deck: Deck): string {
  const used = new Set(seats.map((s) => s.label.trim().toUpperCase()));
  const prefix = labelPrefix(kind, deck);
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

const TYPE_NAME: Record<BusType, string> = { seater: 'Seater', sleeper: 'Sleeper', seater_sleeper: 'Seater + Sleeper' };

type BusKind = { isAc: boolean; busType: BusType; pattern: SeatPattern };

/** The bus type in a few words, as the fleet list shows it: "AC Seater + Sleeper 2+1". */
export function busTypeLine(bus: BusKind): string {
  return `${bus.isAc ? 'AC' : 'Non-AC'} ${TYPE_NAME[bus.busType]} ${bus.pattern}`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The seats in words: "24 sleepers (6 lower, 18 upper) + 24 seats". */
export function seatSummary(seats: Pick<SeatSpec, 'kind' | 'deck'>[]): string {
  const lower = seats.filter((s) => s.kind === 'sleeper' && s.deck === 'lower').length;
  const upper = seats.filter((s) => s.kind === 'sleeper' && s.deck === 'upper').length;
  const chairs = seats.filter((s) => s.kind === 'seater').length;
  const parts: string[] = [];
  if (lower + upper > 0) parts.push(`${plural(lower + upper, 'sleeper', 'sleepers')} (${lower} lower, ${upper} upper)`);
  if (chairs > 0) parts.push(plural(chairs, 'seat', 'seats'));
  return parts.length ? parts.join(' + ') : 'No seats yet';
}

/** A bus and its layout in one line: "AC Seater + Sleeper · 2+1 · 24 sleepers (6 lower, 18 upper) + 24 seats". */
export function describeLayout(bus: BusKind, seats: Pick<SeatSpec, 'kind' | 'deck'>[]): string {
  return `${bus.isAc ? 'AC' : 'Non-AC'} ${TYPE_NAME[bus.busType]} · ${bus.pattern} · ${seatSummary(seats)}`;
}

/** A seat label: up to 8 capital letters, digits or "-", starting with a letter or digit. */
export const LABEL_PATTERN = /^[A-Z0-9][A-Z0-9-]{0,7}$/;

/** Labels are kept upper-case and trimmed, so "s1" and "S1" are the same seat. */
export function cleanLabel(label: string): string {
  return String(label ?? '').trim().toUpperCase();
}

/** What is wrong with one label, in plain words, or null when it is fine. */
export function labelProblem(label: string): string | null {
  if (!label) return 'Every seat needs a label';
  if (!LABEL_PATTERN.test(label)) return `"${label}" is not a usable label: up to 8 letters, digits or -`;
  return null;
}
