import { describe, expect, it } from 'vitest';
import { continuityProblems, daySegments, mondayOf, nextDeparture, mirrorFarePair, type PlanLeg } from '@/lib/domain/plan';

// 2099-03-02 is a Monday; India is UTC+5:30, so 07:00 IST is 01:30 UTC
const ist = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+05:30`);

const leg = (id: number, from: string, to: string, depart: Date, minutes: number, status: PlanLeg['status'] = 'scheduled'): PlanLeg => ({
  id,
  fromCity: from,
  toCity: to,
  departAt: depart,
  arriveAt: new Date(depart.getTime() + minutes * 60_000),
  status,
});

describe('continuityProblems', () => {
  it('is quiet when each trip leaves from where the last one ended, with time to turn round', () => {
    const plan = [leg(1, 'Chennai', 'Vellore', ist('2099-03-02', '07:00'), 180), leg(2, 'Vellore', 'Trichy', ist('2099-03-02', '11:00'), 300)];
    expect(continuityProblems(plan)).toEqual([]);
  });

  it('flags a trip that leaves from a different city than where the bus ended up', () => {
    const plan = [leg(1, 'Chennai', 'Vellore', ist('2099-03-02', '07:00'), 180), leg(2, 'Chennai', 'Trichy', ist('2099-03-02', '13:00'), 300)];
    const [p] = continuityProblems(plan);
    expect(p).toMatchObject({ kind: 'elsewhere', tripId: 2, afterTripId: 1 });
    expect(p.message).toBe('Ends in Vellore at 10:00 AM on Mon, 2 Mar; next trip leaves Chennai at 1:00 PM');
  });

  it('flags a turnaround shorter than the minimum, 30 minutes unless told', () => {
    const plan = [leg(1, 'Chennai', 'Vellore', ist('2099-03-02', '07:00'), 180), leg(2, 'Vellore', 'Chennai', ist('2099-03-02', '10:10'), 180)];
    const [p] = continuityProblems(plan);
    expect(p).toMatchObject({ kind: 'turnaround', tripId: 2, afterTripId: 1, gapMin: 10 });
    expect(p.message).toBe('Only 10 min in Vellore between arriving at 10:00 AM and leaving at 10:10 AM on Mon, 2 Mar');
    expect(continuityProblems(plan, 10)).toEqual([]);
  });

  it('compares cities without minding case or spaces, skips cancelled trips and sorts by time', () => {
    const plan = [
      leg(3, 'vellore ', 'Trichy', ist('2099-03-02', '12:00'), 300),
      leg(2, 'Bengaluru', 'Mysuru', ist('2099-03-02', '10:30'), 60, 'cancelled'),
      leg(1, 'Chennai', 'VELLORE', ist('2099-03-02', '07:00'), 180),
    ];
    expect(continuityProblems(plan)).toEqual([]);
  });

  it('judges each trip against the one just before it, across midnight', () => {
    const plan = [leg(1, 'Chennai', 'Madurai', ist('2099-03-02', '21:30'), 510), leg(2, 'Trichy', 'Chennai', ist('2099-03-03', '08:00'), 300)];
    expect(continuityProblems(plan).map((p) => p.message)).toEqual(['Ends in Madurai at 6:00 AM on Tue, 3 Mar; next trip leaves Trichy at 8:00 AM']);
  });
});

describe('nextDeparture', () => {
  it('is the arrival plus the turnaround, rounded up to five minutes, in India time', () => {
    expect(nextDeparture(ist('2099-03-02', '10:02'))).toEqual({ istDate: '2099-03-02', departTime: '10:35' });
    expect(nextDeparture(ist('2099-03-02', '10:00'), 45)).toEqual({ istDate: '2099-03-02', departTime: '10:45' });
    expect(nextDeparture(ist('2099-03-02', '23:50'))).toEqual({ istDate: '2099-03-03', departTime: '00:20' });
  });
});

describe('mondayOf', () => {
  it('is the Monday of the week a day is in (weeks run Monday to Sunday)', () => {
    expect(mondayOf('2099-03-02')).toBe('2099-03-02');
    expect(mondayOf('2099-03-08')).toBe('2099-03-02');
    expect(mondayOf('2099-03-04')).toBe('2099-03-02');
    expect(mondayOf('2099-03-09')).toBe('2099-03-09');
  });
});

describe('mirrorFarePair', () => {
  it('turns stop a to b into the same pair the other way along a route of n stops', () => {
    expect(mirrorFarePair({ fromSeq: 0, toSeq: 1 }, 3)).toEqual({ fromSeq: 1, toSeq: 2 });
    expect(mirrorFarePair({ fromSeq: 0, toSeq: 2 }, 3)).toEqual({ fromSeq: 0, toSeq: 2 });
    expect(mirrorFarePair({ fromSeq: 1, toSeq: 2 }, 3)).toEqual({ fromSeq: 0, toSeq: 1 });
  });
});

describe('daySegments', () => {
  it('cuts a night trip into its part on each India day', () => {
    const night = leg(1, 'Chennai', 'Madurai', ist('2099-03-02', '21:30'), 510);
    const morning = leg(2, 'Madurai', 'Trichy', ist('2099-03-03', '07:00'), 180);
    expect(daySegments([night, morning], '2099-03-02')).toMatchObject([{ startMin: 1290, endMin: 1440, fromYesterday: false, intoTomorrow: true }]);
    expect(daySegments([night, morning], '2099-03-03')).toMatchObject([
      { trip: { id: 1 }, startMin: 0, endMin: 360, fromYesterday: true, intoTomorrow: false },
      { trip: { id: 2 }, startMin: 420, endMin: 600, fromYesterday: false, intoTomorrow: false },
    ]);
    expect(daySegments([night], '2099-03-04')).toEqual([]);
  });
});
