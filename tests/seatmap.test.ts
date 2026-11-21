import { describe, expect, it } from 'vitest';
import { aisleColumns, nextItem, onDeck, openCells, pairDoubles, seatName, sideOf, type NavItem } from '@/components/seatmap/geometry';
import { generateLayout } from '@/lib/domain/generateLayout';

describe('seat map geometry', () => {
  it('finds the aisle on each layout, even when a 2+2 back row crosses it', () => {
    const seater = generateLayout({ busType: 'seater', pattern: '2+2', rows: 10 });
    expect(aisleColumns(onDeck(seater.seats, 'lower'), seater.decks.lower)).toEqual([2]);
    const mixed = generateLayout({ busType: 'seater_sleeper', pattern: '2+1', rows: 6 });
    expect(aisleColumns(onDeck(mixed.seats, 'lower'), mixed.decks.lower)).toEqual([1]);
    expect(aisleColumns(onDeck(mixed.seats, 'upper'), mixed.decks.upper)).toEqual([1]);
  });

  it('names a berth the way a passenger counts: "Berth L3, lower deck, row 2, left"', () => {
    const { seats, decks } = generateLayout({ busType: 'sleeper', pattern: '1+1', rows: 6 });
    const lower = onDeck(seats, 'lower');
    const l3 = lower.find((s) => s.label === 'L3')!;
    const side = sideOf(l3.col, aisleColumns(lower, decks.lower), decks.lower.cols);
    expect(seatName(l3, { side })).toBe('Berth L3, lower deck, row 2, left');
  });

  it('names a seat with its state, price and selection', () => {
    expect(seatName({ label: 'S5', kind: 'seater', deck: 'lower', row: 2, col: 3, state: 'free', price: '₹850' }, { side: 'right', showState: true, selected: true })).toBe(
      'Seat S5, lower deck, row 3, right, available, selected, ₹850',
    );
    expect(seatName({ label: 'S6', kind: 'seater', deck: 'lower', row: 2, col: 4, state: 'booked', price: '₹850' }, { side: 'right', showState: true })).toBe(
      'Seat S6, lower deck, row 3, right, booked',
    );
  });

  it('pairs the halves of each double berth', () => {
    const { seats } = generateLayout({ busType: 'sleeper', pattern: '2+1', rows: 2 });
    const pairs = pairDoubles(seats);
    expect(pairs.get('U2')).toEqual({ role: 'start', partner: 'U3' });
    expect(pairs.get('U3')).toEqual({ role: 'end', partner: 'U2' });
    expect(pairs.has('U1')).toBe(false);
    expect(pairs.size).toBe(8);
  });

  it('offers empty spots off the aisle, and in the aisle on the back row only', () => {
    const seats = [
      { kind: 'seater' as const, row: 0, col: 0 },
      { kind: 'seater' as const, row: 0, col: 1 },
      { kind: 'seater' as const, row: 0, col: 3 },
      { kind: 'seater' as const, row: 0, col: 4 },
      { kind: 'seater' as const, row: 1, col: 0 },
    ];
    expect(openCells(seats, { rows: 2, cols: 5 }, { backRowAisle: true })).toEqual([
      { row: 1, col: 1 },
      { row: 1, col: 2 },
      { row: 1, col: 3 },
      { row: 1, col: 4 },
    ]);
  });

  it('keeps the back-row aisle closed on decks that take no seats (upper, or berths only)', () => {
    const { seats, decks } = generateLayout({ busType: 'sleeper', pattern: '2+1', rows: 2 });
    const upper = onDeck(seats, 'upper').filter((s) => s.label !== 'U1');
    // U1 gone: its two cells come back; the aisle column (1) stays closed on the back row too
    expect(openCells(upper, decks.upper)).toEqual([
      { row: 0, col: 0 },
      { row: 1, col: 0 },
    ]);
    expect(openCells(upper, decks.upper, { backRowAisle: false })).toEqual(openCells(upper, decks.upper));
  });

  it('sees no aisle on a deck with no seats at all, so every place is open', () => {
    expect(aisleColumns([], { rows: 2, cols: 3 })).toEqual([]);
    expect(openCells([], { rows: 1, cols: 3 })).toHaveLength(3);
  });

  it('moves with the arrow keys to the nearest seat that way', () => {
    // a berth on the left (two rows), two seats per row on the right
    const items: NavItem[] = [
      { key: 'L1', row: 0, col: 0, height: 2 },
      { key: 'S1', row: 0, col: 2, height: 1 },
      { key: 'S2', row: 0, col: 3, height: 1 },
      { key: 'S3', row: 1, col: 2, height: 1 },
      { key: 'S4', row: 1, col: 3, height: 1 },
      { key: 'L2', row: 2, col: 0, height: 2 },
    ];
    expect(nextItem(items, 'L1', 'ArrowRight')).toBe('S1');
    expect(nextItem(items, 'S3', 'ArrowLeft')).toBe('L1');
    expect(nextItem(items, 'S1', 'ArrowDown')).toBe('S3');
    expect(nextItem(items, 'L1', 'ArrowDown')).toBe('L2');
    expect(nextItem(items, 'S3', 'ArrowUp')).toBe('S1');
    expect(nextItem(items, 'S2', 'ArrowRight')).toBeNull();
    expect(nextItem(items, 'S4', 'Home')).toBe('L1');
    expect(nextItem(items, 'L1', 'End')).toBe('S2');
  });
});
