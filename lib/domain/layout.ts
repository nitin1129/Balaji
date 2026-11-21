// Checks an admin's seat layout before it is saved. Returns one readable sentence per problem.

type LayoutSeat = {
  label: string;
  kind: 'seater' | 'sleeper';
  deck: 'main' | 'lower' | 'upper';
  row: number;
  col: number;
};

export function validateLayout(seats: LayoutSeat[]): string[] {
  const problems: string[] = [];

  const seenLabels = new Set<string>();
  const reportedLabels = new Set<string>();
  const seenCells = new Set<string>();
  const reportedCells = new Set<string>();

  for (const seat of seats) {
    if (seenLabels.has(seat.label)) {
      if (!reportedLabels.has(seat.label)) {
        problems.push(`Duplicate label "${seat.label}"`);
        reportedLabels.add(seat.label);
      }
    } else {
      seenLabels.add(seat.label);
    }

    const cell = `${seat.deck}:${seat.row}:${seat.col}`;
    if (seenCells.has(cell)) {
      if (!reportedCells.has(cell)) {
        problems.push(`Two seats in ${seat.deck} deck row ${seat.row}, column ${seat.col}`);
        reportedCells.add(cell);
      }
    } else {
      seenCells.add(cell);
    }

    if (seat.kind === 'sleeper' && seat.deck === 'main') {
      problems.push(`${seat.label} is a sleeper on the seats deck`);
    } else if (seat.kind === 'seater' && seat.deck !== 'main') {
      problems.push(`${seat.label} is a seater on the ${seat.deck} deck`);
    }
  }

  return problems;
}

type Deck = LayoutSeat['deck'];

/** The letter a deck's labels start with: S for the seats deck, L lower, U upper. */
export const DECK_PREFIX: Record<Deck, string> = { main: 'S', lower: 'L', upper: 'U' };

/** The lowest unused label for a deck (S1, L2, U3...). Labels are compared without case. */
export function nextFreeLabel(seats: { label: string }[], deck: Deck): string {
  const used = new Set(seats.map((s) => s.label.trim().toUpperCase()));
  const prefix = DECK_PREFIX[deck];
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** A layout in one line, as the owner says it: "8 sleepers (4 lower, 4 upper) + 20 seats". */
export function describeLayout(seats: { deck: Deck }[]): string {
  const lower = seats.filter((s) => s.deck === 'lower').length;
  const upper = seats.filter((s) => s.deck === 'upper').length;
  const main = seats.filter((s) => s.deck === 'main').length;
  const parts: string[] = [];
  if (lower + upper > 0) parts.push(`${plural(lower + upper, 'sleeper', 'sleepers')} (${lower} lower, ${upper} upper)`);
  if (main > 0) parts.push(plural(main, 'seat', 'seats'));
  return parts.length ? parts.join(' + ') : 'No seats yet';
}

// a grid this size is far bigger than any bus; it only stops nonsense numbers
export const MAX_ROWS = 30;
export const MAX_COLS = 8;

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
