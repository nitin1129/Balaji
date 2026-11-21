import { describe, expect, it } from 'vitest';
import { allowedPatterns, defaultRows, generateLayout } from '@/lib/domain/generateLayout';
import { validateLayout, type SeatSpec } from '@/lib/domain/layout';

const on = (seats: SeatSpec[], deck: SeatSpec['deck'], kind?: SeatSpec['kind']) =>
  seats.filter((s) => s.deck === deck && (kind === undefined || s.kind === kind));
const where = (seats: SeatSpec[]) => seats.map((s) => `${s.label}@${s.row},${s.col}${s.isDouble ? 'd' : ''}`);

describe('generateLayout: seater + sleeper 2+1 (the owner’s arrangement)', () => {
  const { seats, decks } = generateLayout({ busType: 'seater_sleeper', pattern: '2+1', rows: 6 });
  const lower = on(seats, 'lower');
  const upper = on(seats, 'upper');

  it('puts single berths on the left of the lower deck, one every two rows', () => {
    const berths = on(seats, 'lower', 'sleeper');
    expect(berths).toHaveLength(6);
    expect(berths.every((b) => b.col === 0 && !b.isDouble)).toBe(true);
    expect(berths.map((b) => b.row)).toEqual([0, 2, 4, 6, 8, 10]);
    expect(berths.map((b) => b.label)).toEqual(['L1', 'L2', 'L3', 'L4', 'L5', 'L6']);
  });

  it('puts two seats per row on the right of the lower deck, two seat rows beside each berth', () => {
    const chairs = on(seats, 'lower', 'seater');
    // seat rows = 2 x berth rows = 12 (rows 0 to 11), two seats in each (columns 2 and 3)
    expect(chairs).toHaveLength(24);
    expect(new Set(chairs.map((s) => s.col))).toEqual(new Set([2, 3]));
    expect(chairs.map((s) => s.row)).toEqual(Array.from({ length: 24 }, (_, i) => Math.floor(i / 2)));
    expect(chairs.map((s) => s.label)).toEqual(Array.from({ length: 24 }, (_, i) => `S${i + 1}`));
    expect(chairs.every((s) => !s.isDouble)).toBe(true);
    expect(where(chairs).slice(0, 4)).toEqual(['S1@0,2', 'S2@0,3', 'S3@1,2', 'S4@1,3']);
  });

  it('keeps the aisle (column 1) empty on both decks', () => {
    expect(seats.some((s) => s.col === 1)).toBe(false);
  });

  it('puts single berths left and double berths right on the upper deck, labelled front to back, left to right', () => {
    expect(upper).toHaveLength(18);
    expect(upper.every((s) => s.kind === 'sleeper')).toBe(true);
    expect(upper.filter((s) => s.col === 0).every((s) => !s.isDouble)).toBe(true);
    const doubles = upper.filter((s) => s.isDouble);
    expect(doubles).toHaveLength(12);
    expect(doubles.every((s) => s.col === 2 || s.col === 3)).toBe(true);
    expect(upper.map((s) => s.label)).toEqual(Array.from({ length: 18 }, (_, i) => `U${i + 1}`));
    expect(where(upper).slice(0, 6)).toEqual(['U1@0,0', 'U2@0,2d', 'U3@0,3d', 'U4@2,0', 'U5@2,2d', 'U6@2,3d']);
  });

  it('gives both decks 12 grid rows and 4 columns', () => {
    expect(decks).toEqual({ lower: { rows: 12, cols: 4 }, upper: { rows: 12, cols: 4 } });
    expect(lower).toHaveLength(30);
  });

  it('passes the layout rules, with the deck sizes it reports', () => {
    expect(validateLayout(seats)).toEqual([]);
    expect(validateLayout(seats, decks)).toEqual([]);
  });
});

describe('generateLayout: seater', () => {
  it('2+2 with a full back row: 9 rows of 4 and a back row of 5 filling the aisle', () => {
    const { seats, decks } = generateLayout({ busType: 'seater', pattern: '2+2', rows: 10, fullBackRow: true });
    expect(seats).toHaveLength(41);
    expect(seats.every((s) => s.kind === 'seater' && s.deck === 'lower')).toBe(true);
    expect(seats.filter((s) => s.col === 2).map((s) => s.row)).toEqual([9]);
    expect(where(seats.filter((s) => s.row === 9))).toEqual(['S37@9,0', 'S38@9,1', 'S39@9,2', 'S40@9,3', 'S41@9,4']);
    expect(where(seats.filter((s) => s.row === 0))).toEqual(['S1@0,0', 'S2@0,1', 'S3@0,3', 'S4@0,4']);
    expect(decks).toEqual({ lower: { rows: 10, cols: 5 }, upper: { rows: 0, cols: 0 } });
    expect(validateLayout(seats, decks)).toEqual([]);
  });

  it('2+2 has a full back row unless it is turned off', () => {
    expect(generateLayout({ busType: 'seater', pattern: '2+2', rows: 10 }).seats).toHaveLength(41);
    const plain = generateLayout({ busType: 'seater', pattern: '2+2', rows: 10, fullBackRow: false }).seats;
    expect(plain).toHaveLength(40);
    expect(plain.some((s) => s.col === 2)).toBe(false);
  });

  it('2+1: one seat left of the aisle, two right', () => {
    const { seats, decks } = generateLayout({ busType: 'seater', pattern: '2+1', rows: 12 });
    expect(seats).toHaveLength(36);
    expect(where(seats.slice(0, 3))).toEqual(['S1@0,0', 'S2@0,2', 'S3@0,3']);
    expect(decks).toEqual({ lower: { rows: 12, cols: 4 }, upper: { rows: 0, cols: 0 } });
    expect(validateLayout(seats, decks)).toEqual([]);
  });
});

describe('generateLayout: sleeper', () => {
  it('2+1: 18 lower + 18 upper, single left and double right on both decks', () => {
    const { seats, decks } = generateLayout({ busType: 'sleeper', pattern: '2+1', rows: 6 });
    const lower = on(seats, 'lower');
    const upper = on(seats, 'upper');
    expect(lower).toHaveLength(18);
    expect(upper).toHaveLength(18);
    expect(seats.every((s) => s.kind === 'sleeper')).toBe(true);
    expect(where(lower).slice(0, 6)).toEqual(['L1@0,0', 'L2@0,2d', 'L3@0,3d', 'L4@2,0', 'L5@2,2d', 'L6@2,3d']);
    expect(lower.filter((s) => s.isDouble)).toHaveLength(12);
    expect(decks).toEqual({ lower: { rows: 12, cols: 4 }, upper: { rows: 12, cols: 4 } });
    expect(validateLayout(seats, decks)).toEqual([]);
  });

  it('1+1: 12 lower + 12 upper, single berths each side of the aisle', () => {
    const { seats, decks } = generateLayout({ busType: 'sleeper', pattern: '1+1', rows: 6 });
    expect(on(seats, 'lower')).toHaveLength(12);
    expect(on(seats, 'upper')).toHaveLength(12);
    expect(seats.some((s) => s.isDouble)).toBe(false);
    expect(where(on(seats, 'upper')).slice(0, 2)).toEqual(['U1@0,0', 'U2@0,2']);
    expect(decks).toEqual({ lower: { rows: 12, cols: 3 }, upper: { rows: 12, cols: 3 } });
    expect(validateLayout(seats, decks)).toEqual([]);
  });
});

describe('generateLayout: refusals', () => {
  it('refuses a pattern the bus type does not offer', () => {
    expect(() => generateLayout({ busType: 'seater_sleeper', pattern: '2+2', rows: 6 })).toThrow();
    expect(() => generateLayout({ busType: 'seater', pattern: '1+1', rows: 6 })).toThrow();
  });
  it('refuses a row count that is not a whole number of at least 1', () => {
    expect(() => generateLayout({ busType: 'seater', pattern: '2+2', rows: 0 })).toThrow();
    expect(() => generateLayout({ busType: 'seater', pattern: '2+2', rows: 2.5 })).toThrow();
  });
});

describe('allowedPatterns and defaultRows', () => {
  it('offers the patterns each type comes in, default first', () => {
    expect(allowedPatterns('seater')).toEqual(['2+2', '2+1']);
    expect(allowedPatterns('sleeper')).toEqual(['2+1', '1+1']);
    expect(allowedPatterns('seater_sleeper')).toEqual(['2+1']);
  });
  it('suggests a sensible length', () => {
    expect(defaultRows('seater', '2+2')).toBe(10);
    expect(defaultRows('seater', '2+1')).toBe(12);
    expect(defaultRows('sleeper', '2+1')).toBe(6);
    expect(defaultRows('sleeper', '1+1')).toBe(6);
    expect(defaultRows('seater_sleeper', '2+1')).toBe(6);
  });
});
