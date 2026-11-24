// The seat map's arithmetic, kept apart from the drawing so it can be tested: where the aisle is,
// which side a seat is on, which halves of a double berth belong together, which empty cells could
// take a seat, the words a screen reader hears for each seat, and where an arrow key goes next.
import { seatHeight, type Deck, type DeckSize, type SeatSpec } from '@/lib/domain/layout';

/** What a seat is doing on a trip. `quota` is held back for the conductor or agents. */
export type SeatState = 'free' | 'booked' | 'held' | 'partly' | 'quota';

/** One seat as the map draws it: its place, plus (for a trip) its state and a ready-made price like "₹850". */
export type MapSeat = SeatSpec & {
  id?: number;
  /** A key that stays put while the label is being changed (the editor's own seats); the label otherwise. */
  uid?: string;
  state?: SeatState;
  price?: string;
  /** Overrides whether pressing it does nothing (the public map: partly free seats can be asked for, quota never). */
  blocked?: boolean;
  /** Overrides the words a screen reader hears (the public map says the price and state its own way). */
  ariaLabel?: string;
};

export type Side = 'left' | 'right' | 'middle';

/** Columns that are floor, not seats: covered in fewer than half the deck's rows (the 2+2 back row may cross one). */
export function aisleColumns(seats: Pick<SeatSpec, 'kind' | 'row' | 'col'>[], size: DeckSize): number[] {
  // with nothing on the deck there is no aisle to see: every place is open
  if (size.rows === 0 || seats.length === 0) return [];
  const covered = new Array<number>(size.cols).fill(0);
  for (const s of seats) {
    if (s.col >= 0 && s.col < size.cols) covered[s.col] += seatHeight(s);
  }
  // an edge column is never the aisle: the bus wall is there
  return covered.flatMap((n, col) => (col > 0 && col < size.cols - 1 && n * 2 < size.rows ? [col] : []));
}

/** Which side of the aisle a column is on, as a passenger facing the front sees it. */
export function sideOf(col: number, aisles: number[], cols: number): Side {
  if (aisles.includes(col)) return 'middle';
  const aisle = aisles[0];
  if (aisle === undefined) return col < cols / 2 ? 'left' : 'right';
  return col < aisle ? 'left' : 'right';
}

/** The row a passenger would count: berths in berth rows (two grid rows each), seats in seat rows. 1-based. */
export function rowNumber(seat: Pick<SeatSpec, 'kind' | 'row'>): number {
  return seat.kind === 'sleeper' ? Math.floor(seat.row / 2) + 1 : seat.row + 1;
}

export type Join = { role: 'start' | 'end'; partner: string };

/** The two halves of each double berth, side by side on one deck and row: label -> its half and the other's label. */
export function pairDoubles(seats: Pick<SeatSpec, 'label' | 'deck' | 'row' | 'col' | 'isDouble' | 'kind'>[]): Map<string, Join> {
  const out = new Map<string, Join>();
  const doubles = seats
    .filter((s) => s.isDouble && s.kind === 'sleeper')
    .sort((a, b) => (a.deck === b.deck ? a.row - b.row || a.col - b.col : a.deck < b.deck ? -1 : 1));
  for (let i = 0; i < doubles.length - 1; i++) {
    const a = doubles[i];
    const b = doubles[i + 1];
    if (out.has(a.label)) continue;
    if (a.deck === b.deck && a.row === b.row && b.col === a.col + 1) {
      out.set(a.label, { role: 'start', partner: b.label });
      out.set(b.label, { role: 'end', partner: a.label });
      i++;
    }
  }
  return out;
}

/**
 * Empty cells where the editor could put a seat: not covered by any seat or berth, and not in the
 * aisle. With `backRowAisle` (a deck that takes seats: the lower deck of a seater or seater + sleeper
 * bus) the aisle is open along the back row too, where a 2+2 bus has its fifth seat.
 */
export function openCells(
  seats: Pick<SeatSpec, 'kind' | 'row' | 'col'>[],
  size: DeckSize,
  { backRowAisle = false }: { backRowAisle?: boolean } = {},
): { row: number; col: number }[] {
  const taken = new Set<string>();
  for (const s of seats) for (let r = s.row; r < s.row + seatHeight(s); r++) taken.add(`${r}:${s.col}`);
  const aisles = aisleColumns(seats, size);
  const out: { row: number; col: number }[] = [];
  for (let row = 0; row < size.rows; row++) {
    for (let col = 0; col < size.cols; col++) {
      if (taken.has(`${row}:${col}`)) continue;
      if (aisles.includes(col) && !(backRowAisle && row === size.rows - 1)) continue;
      out.push({ row, col });
    }
  }
  return out;
}

const STATE_WORDS: Record<SeatState, string> = {
  free: 'available',
  booked: 'booked',
  held: 'on hold',
  partly: 'booked for part of the trip',
  quota: 'quota',
};

const SIDE_WORDS: Record<Side, string> = { left: 'left', right: 'right', middle: 'middle of the back row' };

/** What a screen reader hears for a seat: "Berth L3, lower deck, row 2, left". */
export function seatName(
  seat: MapSeat,
  ctx: { side: Side; join?: Join; selected?: boolean; showState?: boolean; flagged?: boolean },
): string {
  const parts = [`${seat.kind === 'sleeper' ? 'Berth' : 'Seat'} ${seat.label}`, `${seat.deck} deck`, `row ${rowNumber(seat)}`, SIDE_WORDS[ctx.side]];
  if (ctx.join) parts.push(`double berth with ${ctx.join.partner}`);
  if (ctx.flagged) parts.push('needs fixing');
  if (seat.isQuota && seat.state !== 'quota') parts.push('quota');
  if (ctx.showState && seat.state) parts.push(STATE_WORDS[seat.state]);
  if (ctx.selected) parts.push('selected');
  if (seat.price && (seat.state ?? 'free') === 'free') parts.push(seat.price);
  return parts.join(', ');
}

/** Something the arrow keys can land on: a seat, a berth, or (editing) an empty spot. */
export type NavItem = { key: string; row: number; col: number; height: number };

export type ArrowKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End';

const overlaps = (a: NavItem, b: NavItem) => a.row < b.row + b.height && b.row < a.row + a.height;

/** Where an arrow key goes from `from`: the nearest item that way, or null at the edge. Home/End: first/last in the row. */
export function nextItem(items: NavItem[], from: string, key: ArrowKey): string | null {
  const c = items.find((i) => i.key === from);
  if (!c) return items[0]?.key ?? null;
  let best: NavItem | null = null;
  let bestScore: [number, number] = [Infinity, Infinity];
  const consider = (item: NavItem, score: [number, number]) => {
    if (score[0] < bestScore[0] || (score[0] === bestScore[0] && score[1] < bestScore[1])) {
      best = item;
      bestScore = score;
    }
  };
  for (const i of items) {
    if (i.key === c.key) continue;
    switch (key) {
      case 'ArrowRight':
        if (i.col > c.col && overlaps(i, c)) consider(i, [i.col - c.col, Math.abs(i.row - c.row)]);
        break;
      case 'ArrowLeft':
        if (i.col < c.col && overlaps(i, c)) consider(i, [c.col - i.col, Math.abs(i.row - c.row)]);
        break;
      case 'ArrowDown':
        if (i.row >= c.row + c.height) consider(i, [i.row - (c.row + c.height), Math.abs(i.col - c.col)]);
        break;
      case 'ArrowUp':
        if (i.row + i.height <= c.row) consider(i, [c.row - (i.row + i.height), Math.abs(i.col - c.col)]);
        break;
      case 'Home':
        if (overlaps(i, c) && i.col < c.col) consider(i, [i.col, 0]);
        break;
      case 'End':
        if (overlaps(i, c) && i.col > c.col) consider(i, [-i.col, 0]);
        break;
    }
  }
  return (best as NavItem | null)?.key ?? null;
}

/** The seats on one deck, front to back, left to right. */
export function onDeck<T extends Pick<SeatSpec, 'deck' | 'row' | 'col'>>(seats: T[], deck: Deck): T[] {
  return seats.filter((s) => s.deck === deck).sort((a, b) => a.row - b.row || a.col - b.col);
}
