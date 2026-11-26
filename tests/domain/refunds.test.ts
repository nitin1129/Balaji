import { describe, expect, it } from 'vitest';
import { DEFAULT_TIERS, checkTiers, refundFor, tierLines } from '@/lib/domain/refunds';

const H = 3_600_000;
const board = new Date('2026-12-10T15:00:00Z');
const before = (ms: number) => new Date(board.getTime() - ms);

describe('refundFor', () => {
  it('follows the tiers by hours before boarding', () => {
    expect(refundFor(100000, board, before(72 * H), DEFAULT_TIERS).percent).toBe(90);
    expect(refundFor(100000, board, before(48 * H), DEFAULT_TIERS).percent).toBe(90);
    expect(refundFor(100000, board, before(48 * H - 60_000), DEFAULT_TIERS).percent).toBe(50);
    expect(refundFor(100000, board, before(2 * H), DEFAULT_TIERS).percent).toBe(10);
  });

  it('gives nothing back after boarding, with negative hours', () => {
    const r = refundFor(100000, board, new Date(board.getTime() + 30 * 60_000), DEFAULT_TIERS);
    expect(r.percent).toBe(0);
    expect(r.refundPaise).toBe(0);
    expect(r.hoursBefore).toBeLessThan(0);
    expect(refundFor(100000, board, board, DEFAULT_TIERS).percent).toBe(0);
  });

  it('rounds the refund down to the rupee', () => {
    expect(refundFor(125000, board, before(72 * H), DEFAULT_TIERS).refundPaise).toBe(112500);
    expect(refundFor(99999, board, before(72 * H), DEFAULT_TIERS).refundPaise).toBe(89900);
  });

  it('counts whole hours before boarding', () => {
    expect(refundFor(1000, board, before(47 * H + 59 * 60_000), DEFAULT_TIERS).hoursBefore).toBe(47);
  });
});

describe('checkTiers', () => {
  it('refuses rising hours, a missing 0 h tier and 101 %', () => {
    expect(checkTiers([{ minHours: 24, percent: 50 }, { minHours: 48, percent: 90 }, { minHours: 0, percent: 0 }]).ok).toBe(false);
    expect(checkTiers([{ minHours: 48, percent: 90 }, { minHours: 24, percent: 50 }]).ok).toBe(false);
    expect(checkTiers([{ minHours: 48, percent: 101 }, { minHours: 0, percent: 10 }]).ok).toBe(false);
    expect(checkTiers(DEFAULT_TIERS).ok).toBe(true);
  });
});

describe('tierLines', () => {
  it('reads each tier in words', () => {
    expect(tierLines(DEFAULT_TIERS)).toEqual(['48 h or more: 90 % back', '24 to 48 h: 50 % back', 'Under 24 h: 10 % back', 'After boarding: nothing back']);
  });
});
