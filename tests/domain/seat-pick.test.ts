import { describe, expect, it } from 'vitest';
import { boardingDateKey, partFare } from '@/lib/domain/pricing';
import { formatRupees } from '@/lib/format';
import { parseTripId, parseStopSeq } from '@/lib/domain/trip-params';
import { canPick, inr, readSeatsParam, seatsNotice, keepPickable, MAX_SEATS, midSentence, parseSeatsParam, partlyNote, seatsParam, togglePick, tripTitle, type PickSeat } from '@/lib/domain/seat-pick';

const seat = (label: string, state: PickSeat['state'], extra: Partial<PickSeat> = {}): PickSeat => ({ label, state, ...extra });

describe('picking seats', () => {
  it('lets a customer pick free and partly free seats only, never booked, held or quota ones', () => {
    expect(canPick(seat('L1', 'free'))).toBe(true);
    expect(canPick(seat('L2', 'partly'))).toBe(true);
    expect(canPick(seat('L3', 'booked'))).toBe(false);
    expect(canPick(seat('L4', 'held'))).toBe(false);
    expect(canPick(seat('S4', 'quota'))).toBe(false);
  });

  it('adds and removes a seat, and refuses a seventh kindly', () => {
    const all = ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7'].map((l) => seat(l, 'free'));
    let picked: string[] = [];
    for (const s of all.slice(0, MAX_SEATS)) {
      const r = togglePick(picked, s);
      expect(r.refused).toBeNull();
      picked = r.picked;
    }
    expect(picked).toHaveLength(6);
    const seventh = togglePick(picked, all[6]);
    expect(seventh.picked).toEqual(picked);
    expect(seventh.refused).toBe('max');
    // taking one off is always fine
    expect(togglePick(picked, all[2]).picked).toEqual(['L1', 'L2', 'L4', 'L5', 'L6']);
    // a seat that cannot be picked is refused, and says why
    expect(togglePick([], seat('L9', 'booked')).refused).toBe('taken');
    expect(togglePick([], seat('S4', 'quota')).refused).toBe('taken');
  });

  it('reads seats from the address: known, pickable seats only, each once, at most six, in map order', () => {
    const map = [seat('L1', 'free'), seat('L2', 'booked'), seat('U1', 'partly'), seat('S1', 'free'), seat('S2', 'free')];
    expect(parseSeatsParam('u1, l1,L1,L2,ZZ', map)).toEqual(['L1', 'U1']);
    expect(parseSeatsParam(undefined, map)).toEqual([]);
    expect(parseSeatsParam('', map)).toEqual([]);
    const many = Array.from({ length: 9 }, (_, i) => seat(`S${i + 1}`, 'free'));
    expect(parseSeatsParam(many.map((s) => s.label).join(','), many)).toHaveLength(MAX_SEATS);
    expect(seatsParam(['L1', 'U1'])).toBe('L1,U1');
  });

  it('names the seats it could not keep from the address: taken ones, and any past the sixth', () => {
    const map = [seat('L1', 'free'), seat('L2', 'booked'), ...Array.from({ length: 8 }, (_, i) => seat(`S${i + 1}`, 'free'))];
    expect(readSeatsParam('L2,L1,S1,S2,S3,S4,S5,S6,S7,ZZ', map)).toEqual({
      picked: ['L1', 'S1', 'S2', 'S3', 'S4', 'S5'],
      taken: ['L2'],
      extra: ['S6', 'S7'],
    });
    expect(readSeatsParam('L1', map)).toEqual({ picked: ['L1'], taken: [], extra: [] });
    expect(seatsNotice({ taken: ['L2'], extra: [] })).toBe('L2 is not free for this part of the trip any more, so we took it off.');
    expect(seatsNotice({ taken: [], extra: ['S6', 'S7'] })).toBe('We kept the first 6 seats. S6 and S7 were left off.');
    expect(seatsNotice({ taken: ['L2', 'L3'], extra: ['S7'] })).toBe(
      'L2 and L3 are not free for this part of the trip any more, so we took them off. We kept the first 6 seats. S7 was left off.',
    );
    expect(seatsNotice({ taken: [], extra: [] })).toBeNull();
  });

  it('keeps the picked seats still pickable after the part changes, and names the ones dropped', () => {
    const map = [seat('L1', 'free'), seat('L2', 'booked'), seat('U1', 'partly')];
    expect(keepPickable(['L1', 'L2', 'U1', 'GONE'], map)).toEqual({ kept: ['L1', 'U1'], dropped: ['L2', 'GONE'] });
  });

  it('says where a partly free seat is free, naming a second stop in the same city by its point', () => {
    // Chennai Koyambedu 0, Chennai Perungalathur 1, Trichy 2, Dindigul 3, Madurai 4
    const names = ['Chennai', 'Perungalathur', 'Trichy', 'Dindigul', 'Madurai'];
    const nameOf = (seq: number) => names[seq];
    const part = { fromSeq: 0, toSeq: 4 };
    expect(partlyNote({ freeFrom: 2, freeTo: 4 }, part, nameOf)).toBe('Free from Trichy');
    expect(partlyNote({ freeFrom: 0, freeTo: 1 }, part, nameOf)).toBe('Free until Perungalathur');
    expect(partlyNote({ freeFrom: 2, freeTo: 3 }, part, nameOf)).toBe('Free Trichy to Dindigul');
    expect(midSentence('Free from Trichy')).toBe('free from Trichy');
  });
});

describe('the trip address', () => {
  it('reads any trip id a database can hold, and only whole numbers', () => {
    expect(parseTripId('5')).toBe(5);
    expect(parseTripId('10000')).toBe(10_000);
    expect(parseTripId('4294967295')).toBe(4_294_967_295);
    for (const bad of ['', 'abc', '-1', '3.5', '1e3', '0x10', '12345678901', ' 7']) expect(parseTripId(bad)).toBeNaN();
  });

  it('reads stop positions as small whole numbers', () => {
    expect(parseStopSeq('0')).toBe(0);
    expect(parseStopSeq('39')).toBe(39);
    for (const bad of ['', 'x', '-1', '1.5', '12345']) expect(parseStopSeq(bad)).toBeNaN();
  });
});

describe('rupees in the browser', () => {
  it('says a total the same way the server says a price', () => {
    for (const paise of [0, 5_000, 95_000, 190_000, 1_234_500, 12_345_600, 99_999_999]) expect(inr(paise)).toBe(formatRupees(paise));
  });
});

describe('pricing a part of a route', () => {
  const stops = [
    { seq: 0, minutesFromStart: 0 },
    { seq: 1, minutesFromStart: 330 },
    { seq: 2, minutesFromStart: 480 },
  ];
  const rows = [{ fromSeq: 0, toSeq: 2, seatClass: 'seater' as const, amountPaise: 50_000 }];
  const rule = { id: 1, percent: 20, dateFrom: '2026-11-26', dateTo: '2026-11-26', weekdays: null, routeId: null, busId: null, isActive: true };

  it('dates a trip by the India day the passenger boards', () => {
    // left Chennai 21:30 IST on the 25th; Trichy is 5 h 30 later, 03:00 on the 26th
    expect(boardingDateKey(new Date('2026-11-25T16:00:00Z'), 0)).toBe('2026-11-25');
    expect(boardingDateKey(new Date('2026-11-25T16:00:00Z'), 330)).toBe('2026-11-26');
  });

  it('prices a class for a part with the surcharge of the boarding date', () => {
    const departAt = new Date('2026-11-25T16:00:00Z');
    expect(partFare({ rows, stops, from: 1, to: 2, cls: 'seater', rules: [rule], departAt, routeId: 1, busId: 1 })).toEqual({
      amountPaise: 19_200,
      percent: 20,
      ruleId: 1,
    });
    expect(partFare({ rows, stops, from: 0, to: 1, cls: 'seater', rules: [rule], departAt, routeId: 1, busId: 1 })).toEqual({
      amountPaise: 34_000,
      percent: 0,
      ruleId: null,
    });
    expect(partFare({ rows, stops, from: 0, to: 2, cls: 'sleeper_upper', rules: [rule], departAt, routeId: 1, busId: 1 })).toBeNull();
  });
});

describe('tripTitle', () => {
  it('asks to pick seats only when the date is on sale', () => {
    expect(tripTitle('Chennai', 'Madurai', 'Thu, 26 Nov', true)).toBe('Chennai to Madurai, Thu, 26 Nov: pick seats');
    expect(tripTitle('Chennai', 'Madurai', 'Thu, 26 Nov', false)).toBe('Chennai to Madurai, Thu, 26 Nov');
  });
});
