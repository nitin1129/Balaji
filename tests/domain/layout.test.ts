import { describe, expect, it } from 'vitest';
import { generateLayout } from '@/lib/domain/generateLayout';
import { busTypeLine, deckSizes, describeLayout, MAX_ROWS, nextFreeLabel, validateLayout, type SeatSpec } from '@/lib/domain/layout';

const seat = (label: string, kind: SeatSpec['kind'], deck: SeatSpec['deck'], row: number, col: number, isDouble = false): SeatSpec => ({
  label,
  kind,
  deck,
  row,
  col,
  isDouble,
});

describe('validateLayout', () => {
  it('accepts a sound mixed layout: seats and berths on the lower deck, berths above', () => {
    expect(validateLayout([
      seat('L1', 'sleeper', 'lower', 0, 0),
      seat('S1', 'seater', 'lower', 0, 2),
      seat('S2', 'seater', 'lower', 1, 2),
      seat('L2', 'sleeper', 'lower', 2, 0),
      seat('U1', 'sleeper', 'upper', 0, 0),
      seat('U2', 'sleeper', 'upper', 0, 2, true),
      seat('U3', 'sleeper', 'upper', 0, 3, true),
    ])).toEqual([]);
  });

  it('accepts an empty layout', () => {
    expect(validateLayout([])).toEqual([]);
  });

  it('refuses a seat on the upper deck', () => {
    expect(validateLayout([seat('S1', 'seater', 'upper', 0, 0)])).toEqual(['S1 is a seat on the upper deck. Seats go on the lower deck only']);
  });

  it('flags duplicate labels once', () => {
    expect(validateLayout([
      seat('L1', 'sleeper', 'lower', 0, 0),
      seat('L1', 'sleeper', 'lower', 0, 2),
      seat('L1', 'sleeper', 'upper', 0, 0),
    ])).toEqual(['Duplicate label "L1"']);
  });

  it('sees a seat under the second row of a berth (a berth is two rows long)', () => {
    expect(validateLayout([
      seat('L1', 'sleeper', 'lower', 0, 0),
      seat('S1', 'seater', 'lower', 1, 0),
    ])).toEqual(['S1 overlaps berth L1']);
  });

  it('sees two berths overlapping by one row, and names the earlier one', () => {
    expect(validateLayout([
      seat('L1', 'sleeper', 'lower', 0, 0),
      seat('L2', 'sleeper', 'lower', 1, 0),
    ])).toEqual(['L2 overlaps berth L1']);
    expect(validateLayout([
      seat('S1', 'seater', 'lower', 3, 0),
      seat('L2', 'sleeper', 'lower', 2, 0),
    ])).toEqual(['L2 overlaps seat S1']);
  });

  it('reports each overlapping pair once, and allows the same spot on the other deck', () => {
    expect(validateLayout([
      seat('L1', 'sleeper', 'lower', 0, 0),
      seat('L2', 'sleeper', 'lower', 0, 0),
    ])).toEqual(['L2 overlaps berth L1']);
    expect(validateLayout([
      seat('L1', 'sleeper', 'lower', 0, 0),
      seat('U1', 'sleeper', 'upper', 0, 0),
    ])).toEqual([]);
  });

  it('allows berths end to end in one column', () => {
    expect(validateLayout([
      seat('L1', 'sleeper', 'lower', 0, 0),
      seat('L2', 'sleeper', 'lower', 2, 0),
      seat('S1', 'seater', 'lower', 4, 0),
    ])).toEqual([]);
  });

  it('refuses a berth that runs past the last row of its deck', () => {
    const decks = { lower: { rows: 12, cols: 4 }, upper: { rows: 12, cols: 4 } };
    expect(validateLayout([seat('L6', 'sleeper', 'lower', 11, 0)], decks)).toEqual(['L6 runs past the last row of the lower deck']);
    expect(validateLayout([seat('L6', 'sleeper', 'lower', 10, 0)], decks)).toEqual([]);
    // a seat in that last row fits
    expect(validateLayout([seat('S1', 'seater', 'lower', 11, 2)], decks)).toEqual([]);
  });

  it('without deck sizes, still refuses a berth past the largest grid', () => {
    expect(validateLayout([seat('U1', 'sleeper', 'upper', MAX_ROWS - 1, 0)])).toEqual(['U1 runs past the last row of the upper deck']);
  });

  it('refuses a seat outside its deck', () => {
    const decks = { lower: { rows: 10, cols: 5 }, upper: { rows: 0, cols: 0 } };
    expect(validateLayout([seat('S1', 'seater', 'lower', 0, 5)], decks)).toEqual(['S1 is outside the lower deck']);
    expect(validateLayout([seat('S1', 'seater', 'lower', -1, 0)], decks)).toEqual(['S1 is outside the lower deck']);
    expect(validateLayout([seat('U1', 'sleeper', 'upper', 0, 0)], decks)).toEqual(['U1 is outside the upper deck']);
  });
});

describe('deckSizes', () => {
  it('measures each deck from its seats, a berth counting two rows', () => {
    expect(deckSizes([seat('L1', 'sleeper', 'lower', 4, 0), seat('S1', 'seater', 'lower', 2, 3)])).toEqual({
      lower: { rows: 6, cols: 4 },
      upper: { rows: 0, cols: 0 },
    });
  });
});

describe('describeLayout', () => {
  it('reads like the owner says it, for each type', () => {
    const mixed = generateLayout({ busType: 'seater_sleeper', pattern: '2+1', rows: 6 }).seats;
    expect(describeLayout({ isAc: true, busType: 'seater_sleeper', pattern: '2+1' }, mixed)).toBe(
      'AC Seater + Sleeper · 2+1 · 24 sleepers (6 lower, 18 upper) + 24 seats',
    );
    const sleeper = generateLayout({ busType: 'sleeper', pattern: '2+1', rows: 6 }).seats;
    expect(describeLayout({ isAc: true, busType: 'sleeper', pattern: '2+1' }, sleeper)).toBe(
      'AC Sleeper · 2+1 · 36 sleepers (18 lower, 18 upper)',
    );
    const seater = generateLayout({ busType: 'seater', pattern: '2+2', rows: 10 }).seats;
    expect(describeLayout({ isAc: false, busType: 'seater', pattern: '2+2' }, seater)).toBe('Non-AC Seater · 2+2 · 41 seats');
  });

  it('counts one as one, and says so when there are no seats', () => {
    expect(describeLayout({ isAc: false, busType: 'sleeper', pattern: '1+1' }, [seat('U1', 'sleeper', 'upper', 0, 0)])).toBe(
      'Non-AC Sleeper · 1+1 · 1 sleeper (0 lower, 1 upper)',
    );
    expect(describeLayout({ isAc: true, busType: 'seater', pattern: '2+1' }, [seat('S1', 'seater', 'lower', 0, 0)])).toBe(
      'AC Seater · 2+1 · 1 seat',
    );
    expect(describeLayout({ isAc: true, busType: 'seater', pattern: '2+2' }, [])).toBe('AC Seater · 2+2 · No seats yet');
  });
});

describe('busTypeLine', () => {
  it('names the bus the way the fleet list shows it', () => {
    expect(busTypeLine({ isAc: true, busType: 'seater_sleeper', pattern: '2+1' })).toBe('AC Seater + Sleeper 2+1');
    expect(busTypeLine({ isAc: false, busType: 'seater', pattern: '2+2' })).toBe('Non-AC Seater 2+2');
  });
});

describe('nextFreeLabel', () => {
  it('takes the lowest free number: S for seats, L for lower berths, U for upper berths', () => {
    expect(nextFreeLabel([], 'seater', 'lower')).toBe('S1');
    expect(nextFreeLabel([{ label: 'L1' }, { label: 'L3' }], 'sleeper', 'lower')).toBe('L2');
    expect(nextFreeLabel([{ label: 'U1' }, { label: 'U2' }], 'sleeper', 'upper')).toBe('U3');
  });
  it('skips a number already used, whatever its case', () => {
    expect(nextFreeLabel([{ label: 'S1' }], 'seater', 'lower')).toBe('S2');
    expect(nextFreeLabel([{ label: 's1' }], 'seater', 'lower')).toBe('S2');
  });
});
