import { describe, expect, it } from 'vitest';
import { checkRange, csvFileName, daysOf, median, percentile, rangeBounds, rangeFor, rangeLabel, readRange } from '@/lib/domain/reports';

// 1 Dec 2026, 00:10 in India
const DEC1 = new Date('2026-11-30T18:40:00Z');

describe('rangeFor', () => {
  it('uses India days', () => {
    expect(rangeFor('month', DEC1)).toEqual({ from: '2026-12-01', to: '2026-12-01' });
    expect(rangeFor('today', DEC1)).toEqual({ from: '2026-12-01', to: '2026-12-01' });
    expect(rangeFor('yesterday', DEC1)).toEqual({ from: '2026-11-30', to: '2026-11-30' });
    expect(rangeFor('last-month', DEC1)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(rangeFor('7d', DEC1)).toEqual({ from: '2026-11-25', to: '2026-12-01' });
  });
});

describe('checkRange', () => {
  it('refuses more than 366 days, a reversed range and bad dates', () => {
    expect(checkRange({ from: '2025-01-01', to: '2026-02-05' }).ok).toBe(false);
    expect(checkRange({ from: '2026-01-01', to: '2027-01-01' }).ok).toBe(true);
    expect(checkRange({ from: '2026-11-30', to: '2026-11-01' }).ok).toBe(false);
    expect(checkRange({ from: '2026-02-30', to: '2026-03-01' }).ok).toBe(false);
    expect(checkRange(null).ok).toBe(false);
  });

  it('reads a custom range before a preset, and falls back on a bad one', () => {
    expect(readRange({ from: '2026-11-01', to: '2026-11-30' }, DEC1).range).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    const bad = readRange({ from: '2020-01-01', to: '2026-11-30', range: 'today' }, DEC1);
    expect(bad.error).toBeTruthy();
    expect(bad.range).toEqual({ from: '2026-12-01', to: '2026-12-01' });
  });
});

describe('range helpers', () => {
  it('bounds a range by India midnights', () => {
    const b = rangeBounds({ from: '2026-11-01', to: '2026-11-01' });
    expect(b.start.toISOString()).toBe('2026-10-31T18:30:00.000Z');
    expect(b.end.toISOString()).toBe('2026-11-01T18:30:00.000Z');
  });

  it('lists days and names files', () => {
    expect(daysOf({ from: '2026-11-29', to: '2026-12-01' })).toEqual(['2026-11-29', '2026-11-30', '2026-12-01']);
    expect(csvFileName('takings', { from: '2026-11-01', to: '2026-11-30' })).toBe('busradio-takings-2026-11-01-to-2026-11-30.csv');
    expect(rangeLabel({ from: '2026-11-01', to: '2026-11-30' })).toBe('1 Nov to 30 Nov 2026');
  });

  it('finds the median and 90th percentile', () => {
    expect(median([10, 2, 6])).toBe(6);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90)).toBe(9);
    expect(percentile([], 90)).toBeNull();
  });
});
