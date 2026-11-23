import { describe, expect, it } from 'vitest';
import { MAX_FARE_ROWS, parseFaresInput, parseSurchargeInput } from '@/lib/server/fare-input';

describe('parseFaresInput', () => {
  it('reads the rows and stop ids the grid sends', () => {
    const out = parseFaresInput({ rows: [{ fromSeq: 0, toSeq: 1, seatClass: 'seater', amountPaise: 50000 }], stopIds: [4, 5] });
    expect(out).toEqual({ ok: true, rows: [{ fromSeq: 0, toSeq: 1, seatClass: 'seater', amountPaise: 50000 }], stopIds: [4, 5] });
  });

  it('refuses more rows than any route can have, instead of saving only some of them', () => {
    const row = { fromSeq: 0, toSeq: 1, seatClass: 'seater', amountPaise: 50000 };
    expect(parseFaresInput({ rows: Array.from({ length: MAX_FARE_ROWS }, () => row) }).ok).toBe(true);
    const tooMany = parseFaresInput({ rows: Array.from({ length: MAX_FARE_ROWS + 1 }, () => row) });
    expect(tooMany).toEqual({ ok: false, errors: { form: expect.stringMatching(/too many fares/i) } });
  });

  it('more stop ids than a route can have is refused, not cut short', () => {
    expect(parseFaresInput({ rows: [], stopIds: Array.from({ length: 40 }, (_, i) => i + 1) }).ok).toBe(true);
    expect(parseFaresInput({ rows: [], stopIds: Array.from({ length: 41 }, (_, i) => i + 1) })).toEqual({
      ok: false,
      errors: { form: expect.stringMatching(/reload/i) },
    });
  });

  it('a route of 40 stops in every class fits', () => {
    expect(MAX_FARE_ROWS).toBe(((40 * 39) / 2) * 3);
  });
});

describe('parseSurchargeInput', () => {
  const base = { name: 'Pongal', percent: 20, dateFrom: null, dateTo: null, isActive: true };

  it('blank route, bus and days mean every route, every bus and every day', () => {
    const out = parseSurchargeInput({ ...base, routeId: null, busId: undefined, weekdays: null });
    expect(out).toMatchObject({ ok: true, input: { routeId: null, busId: null, weekdays: null } });
    const empty = parseSurchargeInput({ ...base, routeId: '', busId: '' });
    expect(empty).toMatchObject({ ok: true, input: { routeId: null, busId: null, weekdays: null } });
  });

  it('keeps a chosen route, bus and days', () => {
    const out = parseSurchargeInput({ ...base, routeId: 3, busId: 7, weekdays: 65 });
    expect(out).toMatchObject({ ok: true, input: { routeId: 3, busId: 7, weekdays: 65 } });
  });

  it('a route, bus or days sent but unreadable is an error, never widened to all of them', () => {
    const out = parseSurchargeInput({ ...base, routeId: 'abc', busId: -2, weekdays: 'weekends' });
    expect(out).toEqual({
      ok: false,
      errors: { routeId: expect.any(String), busId: expect.any(String), weekdays: expect.any(String) },
    });
    expect(parseSurchargeInput({ ...base, routeId: 1.5 }).ok).toBe(false);
    expect(parseSurchargeInput({ ...base, busId: {} }).ok).toBe(false);
    expect(parseSurchargeInput({ ...base, weekdays: Number.NaN }).ok).toBe(false);
  });
});
