import { describe, expect, it } from 'vitest';
import {
  BOOKING_STATUSES,
  HOLD_LIMITS,
  STAFF_MAX_SEATS,
  cleanUtr,
  escalatesAt,
  holdEndsAt,
  legSteps,
  newBookingCode,
  remainderOf,
  sellWindow,
} from '@/lib/domain/booking';

const MIN = 60_000;
const HOUR = 60 * MIN;
const T = new Date('2027-03-09T10:00:00Z');

describe('booking rules', () => {
  it('names the statuses and the limits', () => {
    expect(BOOKING_STATUSES).toEqual(['held', 'confirmed', 'released', 'expired', 'cancelled']);
    expect(STAFF_MAX_SEATS).toBe(10);
    expect(HOLD_LIMITS).toEqual({ min: 5, max: 120, default: 20 });
  });

  it('lists the stop steps a leg covers, half-open', () => {
    expect(legSteps(1, 4)).toEqual([1, 2, 3]);
    expect(legSteps(0, 1)).toEqual([0]);
    expect(legSteps(2, 2)).toEqual([]);
  });

  it('ends a hold some minutes from now', () => {
    expect(holdEndsAt(T, 20).getTime()).toBe(T.getTime() + 20 * MIN);
  });

  it('escalates after 10 minutes, or 3 when boarding is within 6 hours', () => {
    expect(escalatesAt(T, new Date(T.getTime() + 8 * HOUR)).getTime()).toBe(T.getTime() + 10 * MIN);
    expect(escalatesAt(T, new Date(T.getTime() + 5 * HOUR + 59 * MIN)).getTime()).toBe(T.getTime() + 3 * MIN);
    expect(escalatesAt(T, new Date(T.getTime() + 6 * HOUR)).getTime()).toBe(T.getTime() + 3 * MIN);
  });

  it('makes booking codes from the plain alphabet', () => {
    for (let i = 0; i < 200; i++) expect(newBookingCode()).toMatch(/^BR-[2-9A-HJ-NP-Z]{6}$/);
    expect(newBookingCode(() => 0)).toBe('BR-222222');
    expect(newBookingCode((n) => n - 1)).toBe('BR-ZZZZZZ');
  });

  it('finds the part of an ask outside the free run', () => {
    expect(remainderOf({ from: 0, to: 3 }, { from: 1, to: 2 })).toEqual([
      { from: 0, to: 1 },
      { from: 2, to: 3 },
    ]);
    expect(remainderOf({ from: 0, to: 3 }, { from: 1, to: 3 })).toEqual([{ from: 0, to: 1 }]);
    expect(remainderOf({ from: 0, to: 3 }, { from: 0, to: 3 })).toEqual([]);
  });

  it('cleans a UPI reference: 12 digits, spaces allowed, blank is none', () => {
    expect(cleanUtr('4123 4567 8901')).toEqual({ ok: true, utr: '412345678901' });
    const short = cleanUtr('12345');
    expect(short.ok).toBe(false);
    if (!short.ok) expect(short.error).toContain('A UPI reference is 12 digits');
    expect(cleanUtr('   ')).toEqual({ ok: true, utr: null });
    expect(cleanUtr(null)).toEqual({ ok: true, utr: null });
    expect(cleanUtr(undefined)).toEqual({ ok: true, utr: null });
    expect(cleanUtr('41234567890a').ok).toBe(false);
    expect(cleanUtr(412345678901).ok).toBe(false);
  });

  it('opens the sale until boarding for admin and team, until the drop for the conductor', () => {
    const board = new Date(T.getTime() + HOUR);
    const drop = new Date(T.getTime() + 5 * HOUR);
    const between = new Date(T.getTime() + 2 * HOUR);
    expect(sellWindow('team', board, drop, T)).toBe(true);
    expect(sellWindow('admin', board, drop, T)).toBe(true);
    expect(sellWindow('team', board, drop, between)).toBe(false);
    expect(sellWindow('admin', board, drop, between)).toBe(false);
    expect(sellWindow('conductor', board, drop, between)).toBe(true);
    expect(sellWindow('conductor', board, drop, drop)).toBe(false);
    expect(sellWindow('team', board, drop, board)).toBe(false);
  });

  it('closes admin and team sales a cutoff before boarding, never the conductor’s', () => {
    const board = new Date(T.getTime() + HOUR);
    const drop = new Date(T.getTime() + 5 * HOUR);
    const inside = new Date(board.getTime() - 20 * MIN);
    expect(sellWindow('team', board, drop, inside, 30)).toBe(false);
    expect(sellWindow('admin', board, drop, inside, 30)).toBe(false);
    expect(sellWindow('team', board, drop, new Date(board.getTime() - 31 * MIN), 30)).toBe(true);
    expect(sellWindow('conductor', board, drop, inside, 30)).toBe(true);
    expect(sellWindow('team', board, drop, inside, 0)).toBe(true);
  });

  it('escalates by the minutes and hours it is given', () => {
    const rules = { minutes: 25, urgentMinutes: 7, urgentHours: 2 };
    expect(escalatesAt(T, new Date(T.getTime() + 3 * HOUR), rules).getTime()).toBe(T.getTime() + 25 * MIN);
    expect(escalatesAt(T, new Date(T.getTime() + 2 * HOUR), rules).getTime()).toBe(T.getTime() + 7 * MIN);
  });
});
