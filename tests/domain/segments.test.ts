import { describe, expect, it } from 'vitest';
import { overlaps, seatState } from '@/lib/domain/segments';

// stops: 0 Chennai, 1 Trichy, 2 Madurai
const now = new Date('2026-11-20T10:00:00Z');

describe('seatState', () => {
  it('is free when nothing is on the seat', () => {
    expect(seatState([], { from: 0, to: 2 }, now)).toEqual({ state: 'free' });
  });

  it('is free when the only leg ends where the ask begins', () => {
    expect(seatState([{ fromSeq: 0, toSeq: 1, kind: 'booked' }], { from: 1, to: 2 }, now)).toEqual({ state: 'free' });
  });

  it('is partly free when a leg takes only the start of the ask', () => {
    expect(seatState([{ fromSeq: 0, toSeq: 1, kind: 'booked' }], { from: 0, to: 2 }, now)).toEqual({
      state: 'partly',
      freeFrom: 1,
      freeTo: 2,
    });
  });

  it('is booked when a booked leg covers the whole ask', () => {
    expect(seatState([{ fromSeq: 0, toSeq: 2, kind: 'booked' }], { from: 1, to: 2 }, now)).toEqual({ state: 'booked' });
  });

  it('is held when a live hold covers the whole ask', () => {
    const legs = [{ fromSeq: 0, toSeq: 2, kind: 'hold' as const, expiresAt: new Date('2026-11-20T10:05:00Z') }];
    expect(seatState(legs, { from: 0, to: 2 }, now)).toEqual({ state: 'held' });
  });

  it('ignores a hold that has already expired', () => {
    const legs = [{ fromSeq: 0, toSeq: 2, kind: 'hold' as const, expiresAt: new Date('2026-11-20T09:59:00Z') }];
    expect(seatState(legs, { from: 0, to: 2 }, now)).toEqual({ state: 'free' });
  });

  it('is booked when a hold and a booking together cover the ask', () => {
    const legs = [
      { fromSeq: 0, toSeq: 1, kind: 'hold' as const, expiresAt: null },
      { fromSeq: 1, toSeq: 2, kind: 'booked' as const },
    ];
    expect(seatState(legs, { from: 0, to: 2 }, now)).toEqual({ state: 'booked' });
  });

  it('reports the earliest of equally long free gaps', () => {
    // stops 0..4, legs at [1,2) and [3,4): gaps [0,1) and [2,3) are equal
    const legs = [
      { fromSeq: 1, toSeq: 2, kind: 'booked' as const },
      { fromSeq: 3, toSeq: 4, kind: 'booked' as const },
    ];
    expect(seatState(legs, { from: 0, to: 4 }, now)).toEqual({ state: 'partly', freeFrom: 0, freeTo: 1 });
  });
});

describe('overlaps', () => {
  it('treats ranges that only touch as not overlapping', () => {
    expect(overlaps({ from: 0, to: 1 }, { from: 1, to: 2 })).toBe(false);
  });
});
