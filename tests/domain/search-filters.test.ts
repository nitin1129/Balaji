import { describe, expect, it } from 'vitest';
import {
  EMPTY_FILTERS,
  activeCount,
  capFromSlider,
  sliderValueOf,
  carryParams,
  priceSlider,
  applyFilters,
  bandOf,
  facetCounts,
  filtersFromParams,
  filtersToParams,
  seatsLeft,
  sortTrips,
  type Listed,
} from '@/lib/domain/search-filters';

/** A trip leaving the boarding stop at an India time on 25 Nov. */
function trip(id: number, ist: string, over: Partial<Listed> & { isAc?: boolean; busType?: Listed['bus']['busType'] } = {}): Listed & { id: number } {
  const { isAc = true, busType = 'sleeper', ...rest } = over;
  return {
    id,
    departAt: new Date(`2026-11-25T${ist}:00+05:30`),
    durationMin: 480,
    fareFrom: 50_000,
    fromPoint: 'Koyambedu',
    toPoint: 'Mattuthavani',
    free: { seater: 0, sleeper_lower: 2, sleeper_upper: 3, singles: 1 },
    bus: { isAc, busType },
    ...rest,
  };
}

const ids = (list: { id: number }[]) => list.map((t) => t.id);

describe('bandOf', () => {
  it('puts a departure in its India time band', () => {
    expect(bandOf(new Date('2026-11-25T05:59:00+05:30'))).toBe('night');
    expect(bandOf(new Date('2026-11-25T06:00:00+05:30'))).toBe('morning');
    expect(bandOf(new Date('2026-11-25T12:00:00+05:30'))).toBe('afternoon');
    expect(bandOf(new Date('2026-11-25T18:00:00+05:30'))).toBe('evening');
    expect(bandOf(new Date('2026-11-25T23:59:00+05:30'))).toBe('evening');
  });
});

describe('applyFilters', () => {
  const list = [
    trip(1, '21:30', { isAc: true, busType: 'sleeper', fareFrom: 80_000 }),
    trip(2, '07:00', { isAc: false, busType: 'seater', fareFrom: 40_000, fromPoint: 'Guindy', free: { seater: 10, sleeper_lower: 0, sleeper_upper: 0, singles: 0 } }),
    trip(3, '14:00', { isAc: true, busType: 'seater_sleeper', fareFrom: null, free: { seater: 0, sleeper_lower: 0, sleeper_upper: 0, singles: 0 } }),
  ];

  it('keeps everything with no filters on', () => {
    expect(ids(applyFilters(list, EMPTY_FILTERS))).toEqual([1, 2, 3]);
  });

  it('matches any option inside a group and every group together', () => {
    expect(ids(applyFilters(list, { ...EMPTY_FILTERS, ac: ['nonac'] }))).toEqual([2]);
    // by the free seats of that kind, whatever the bus type: bus 3 has both kinds but none free
    expect(ids(applyFilters(list, { ...EMPTY_FILTERS, seat: ['sleeper'] }))).toEqual([1]);
    expect(ids(applyFilters(list, { ...EMPTY_FILTERS, seat: ['seater'] }))).toEqual([2]);
    expect(ids(applyFilters(list, { ...EMPTY_FILTERS, seat: ['seater'], ac: ['ac'] }))).toEqual([]);
    expect(ids(applyFilters(list, { ...EMPTY_FILTERS, seat: ['seater', 'sleeper'] }))).toEqual([1, 2]);
    expect(ids(applyFilters(list, { ...EMPTY_FILTERS, time: ['morning', 'evening'] }))).toEqual([1, 2]);
    expect(ids(applyFilters(list, { ...EMPTY_FILTERS, boarding: ['Guindy'] }))).toEqual([2]);
    expect(ids(applyFilters(list, { ...EMPTY_FILTERS, drop: ['Periyar'] }))).toEqual([]);
  });

  it('caps the price, leaving out buses with no fare yet', () => {
    expect(ids(applyFilters(list, { ...EMPTY_FILTERS, maxFare: 50_000 }))).toEqual([2]);
  });

  it('keeps only buses with free seats, or with a free single berth', () => {
    expect(ids(applyFilters(list, { ...EMPTY_FILTERS, available: true }))).toEqual([1, 2]);
    expect(ids(applyFilters(list, { ...EMPTY_FILTERS, singles: true }))).toEqual([1]);
  });
});

describe('facetCounts', () => {
  it('counts each option against the other groups, so a ticked option never zeroes its neighbours', () => {
    const list = [trip(1, '21:30', { isAc: true }), trip(2, '22:00', { isAc: false }), trip(3, '07:00', { isAc: false })];
    const c = facetCounts(list, { ...EMPTY_FILTERS, ac: ['ac'], time: ['evening'] });
    expect(c.ac).toEqual({ ac: 1, nonac: 1 });
    expect(c.time).toEqual({ night: 0, morning: 0, afternoon: 0, evening: 1 });
    expect(c.boarding).toEqual([{ value: 'Koyambedu', n: 1 }]);
  });
});

describe('sortTrips', () => {
  const list = [
    trip(1, '21:30', { fareFrom: 60_000, durationMin: 500 }),
    trip(2, '20:00', { fareFrom: null, durationMin: 420, free: { seater: 20, sleeper_lower: 0, sleeper_upper: 0, singles: 0 } }),
    trip(3, '22:00', { fareFrom: 45_000, durationMin: 470, free: { seater: 0, sleeper_lower: 1, sleeper_upper: 0, singles: 0 } }),
  ];

  it('sorts by departure, fare (no fare last), seats left or duration, never changing the list it was given', () => {
    expect(ids(sortTrips(list, 'earliest'))).toEqual([2, 1, 3]);
    expect(ids(sortTrips(list, 'cheapest'))).toEqual([3, 1, 2]);
    expect(ids(sortTrips(list, 'seats'))).toEqual([2, 1, 3]);
    expect(ids(sortTrips(list, 'fastest'))).toEqual([2, 3, 1]);
    expect(ids(list)).toEqual([1, 2, 3]);
  });

  it('adds up every free seat', () => {
    expect(seatsLeft(list[0])).toBe(5);
  });
});

describe('filters in the address', () => {
  it('round-trips through search params, and counts what is on', () => {
    const f = { ...EMPTY_FILTERS, ac: ['ac' as const], time: ['evening' as const], boarding: ['KK Nagar, Gate 2'], maxFare: 70_000, singles: true };
    const params = filtersToParams(f, 'cheapest');
    expect(filtersFromParams(params)).toEqual({ filters: f, sort: 'cheapest' });
    expect(activeCount(f)).toBe(5);
    expect(filtersFromParams(new URLSearchParams('ac=nope&time=dawn&max=-4&sort=random'))).toEqual({ filters: EMPTY_FILTERS, sort: 'earliest' });
  });
});

describe('the price slider', () => {
  it('snaps its top to whole ₹10 steps above the dearest bus, and reads the far right as any price', () => {
    const range = priceSlider([75_000, null, 95_500, 80_000]);
    expect(range).toEqual({ min: 75_000, max: 95_500, top: 96_000 });
    expect(capFromSlider(96_000, range!)).toBeNull();
    expect(capFromSlider(95_500, range!)).toBeNull();
    expect(capFromSlider(95_000, range!)).toBe(95_000);
    expect(capFromSlider(75_000, range!)).toBe(75_000);
  });

  it('puts the thumb on the step at or above a shared cap that is not on a step, never below it', () => {
    const range = priceSlider([75_000, 95_500])!;
    expect(sliderValueOf(null, range)).toBe(96_000);
    expect(sliderValueOf(84_500, range)).toBe(85_000);
    expect(sliderValueOf(85_000, range)).toBe(85_000);
    expect(sliderValueOf(10_000, range)).toBe(75_000);
    expect(sliderValueOf(200_000, range)).toBe(96_000);
  });

  it('is left out when there are fewer than two prices to choose between', () => {
    expect(priceSlider([50_000, 50_000, null])).toBeNull();
    expect(priceSlider([])).toBeNull();
  });
});

describe('carryParams', () => {
  const search = '?from=Chennai&to=Madurai&date=2026-11-25&ac=ac&bp=Guindy&dp=Periyar&max=60000&sort=cheapest&junk=1';

  it('keeps the filters and sort of a search, without its cities and date', () => {
    expect(carryParams(search).toString()).toBe('ac=ac&max=60000&bp=Guindy&dp=Periyar&sort=cheapest');
  });

  it('leaves the boarding and drop points behind when the cities change', () => {
    expect(carryParams(search, { points: false }).toString()).toBe('ac=ac&max=60000&sort=cheapest');
  });
});
