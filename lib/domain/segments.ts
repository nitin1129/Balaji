// Seat state for one seat on one trip, for the stretch of the route a passenger
// asks about. Ranges are half-open stop indexes: [from, to).

export type Leg = {
  fromSeq: number;
  toSeq: number;
  kind: 'booked' | 'hold' | 'request';
  expiresAt?: Date | null;
};

export type SeatState = {
  state: 'free' | 'booked' | 'held' | 'partly';
  freeFrom?: number;
  freeTo?: number;
};

type Range = { from: number; to: number };

export function overlaps(a: Range, b: Range): boolean {
  return a.from < b.to && b.from < a.to;
}

// A booking never expires. A hold or request with no expiry stays until released;
// one whose expiry has passed (or is exactly now) no longer counts.
function isActive(leg: Leg, now: Date): boolean {
  if (leg.kind === 'booked') return true;
  return leg.expiresAt == null || leg.expiresAt.getTime() > now.getTime();
}

export function seatState(legs: Leg[], ask: Range, now: Date): SeatState {
  const active = legs.filter(
    (leg) => isActive(leg, now) && overlaps({ from: leg.fromSeq, to: leg.toSeq }, ask),
  );
  if (active.length === 0) return { state: 'free' };

  // Walk the unit steps of the ask, tracking the longest run with nothing on it.
  let best: Range | null = null;
  let runStart: number | null = null;
  const closeRun = (end: number) => {
    if (runStart === null) return;
    if (best === null || end - runStart > best.to - best.from) best = { from: runStart, to: end };
    runStart = null;
  };
  for (let step = ask.from; step < ask.to; step++) {
    const taken = active.some((leg) => leg.fromSeq <= step && step < leg.toSeq);
    if (taken) closeRun(step);
    else if (runStart === null) runStart = step;
  }
  closeRun(ask.to);

  if (best !== null) {
    const gap: Range = best;
    return { state: 'partly', freeFrom: gap.from, freeTo: gap.to };
  }
  return { state: active.some((leg) => leg.kind === 'booked') ? 'booked' : 'held' };
}
