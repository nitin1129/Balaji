import { describe, expect, it } from 'vitest';
import { describeLayout, nextFreeLabel, validateLayout } from '@/lib/domain/layout';

type Seat = Parameters<typeof validateLayout>[0][number];
const seat = (label: string, kind: Seat['kind'], deck: Seat['deck'], row: number, col: number): Seat => ({ label, kind, deck, row, col });

describe('validateLayout', () => {
  it('accepts a sound mixed layout', () => {
    expect(validateLayout([
      seat('S1', 'seater', 'main', 0, 0),
      seat('S2', 'seater', 'main', 0, 1),
      seat('L1', 'sleeper', 'lower', 0, 0),
      seat('U1', 'sleeper', 'upper', 0, 0),
    ])).toEqual([]);
  });
  it('flags a sleeper on the seats deck', () => {
    expect(validateLayout([seat('L1', 'sleeper', 'main', 0, 0)])).toEqual(['L1 is a sleeper on the seats deck']);
  });
  it('flags a seater on a sleeper deck', () => {
    expect(validateLayout([seat('S1', 'seater', 'upper', 0, 0)])).toEqual(['S1 is a seater on the upper deck']);
    expect(validateLayout([seat('S1', 'seater', 'lower', 0, 0)])).toEqual(['S1 is a seater on the lower deck']);
  });
  it('flags duplicate labels once', () => {
    expect(validateLayout([
      seat('L1', 'sleeper', 'lower', 0, 0),
      seat('L1', 'sleeper', 'lower', 0, 1),
      seat('L1', 'sleeper', 'upper', 0, 0),
    ])).toEqual(['Duplicate label "L1"']);
  });
  it('flags two seats in one cell, but allows the same cell on another deck', () => {
    expect(validateLayout([
      seat('L1', 'sleeper', 'lower', 0, 0),
      seat('L2', 'sleeper', 'lower', 0, 0),
    ])).toEqual(['Two seats in lower deck row 0, column 0']);
    expect(validateLayout([
      seat('L1', 'sleeper', 'lower', 0, 0),
      seat('U1', 'sleeper', 'upper', 0, 0),
    ])).toEqual([]);
  });
  it('accepts an empty layout', () => {
    expect(validateLayout([])).toEqual([]);
  });
});

describe('describeLayout', () => {
  const many = (n: number, deck: Seat['deck']) =>
    Array.from({ length: n }, (_, i) => ({ deck, kind: deck === 'main' ? ('seater' as const) : ('sleeper' as const) }));

  it('reads like the owner says it: sleepers by deck, then seats', () => {
    expect(describeLayout([...many(4, 'lower'), ...many(4, 'upper'), ...many(20, 'main')])).toBe(
      '8 sleepers (4 lower, 4 upper) + 20 seats',
    );
  });
  it('leaves out a kind the bus does not have, and counts one as one', () => {
    expect(describeLayout(many(36, 'main'))).toBe('36 seats');
    expect(describeLayout([...many(1, 'lower')])).toBe('1 sleeper (1 lower, 0 upper)');
    expect(describeLayout([...many(2, 'upper'), ...many(1, 'main')])).toBe('2 sleepers (0 lower, 2 upper) + 1 seat');
  });
  it('says so when there are no seats', () => {
    expect(describeLayout([])).toBe('No seats yet');
  });
});

describe('nextFreeLabel', () => {
  it('takes the lowest free number for the deck letter', () => {
    expect(nextFreeLabel([], 'main')).toBe('S1');
    expect(nextFreeLabel([{ label: 'L1' }, { label: 'L3' }], 'lower')).toBe('L2');
    expect(nextFreeLabel([{ label: 'U1' }, { label: 'U2' }], 'upper')).toBe('U3');
  });
  it('skips a number already used by a renamed seat on another deck', () => {
    expect(nextFreeLabel([{ label: 'S1' }], 'main')).toBe('S2');
    expect(nextFreeLabel([{ label: 's1' }], 'main')).toBe('S2');
  });
});
