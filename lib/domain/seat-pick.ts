// The customer's seat choice on the trip page: which seats can be picked, the limit of six, and how
// the choice travels in the address (?seats=L1,U3) so a sign-in can bring it back. No database here.

export type PickState = 'free' | 'booked' | 'held' | 'partly' | 'quota';
export type PickSeat = { label: string; state: PickState };

/** At most this many seats in one enquiry: the ceiling, and the default until the admin sets fewer (Settings: enquiryMaxSeats). */
export const MAX_SEATS = 6;

/**
 * Free seats, and partly free ones (the conductor decides those, so they go in as a request). Booked,
 * held and quota seats never: quota is kept for the conductor's roadside passengers.
 */
export function canPick(seat: PickSeat): boolean {
  return seat.state === 'free' || seat.state === 'partly';
}

export type Refusal = 'max' | 'taken' | null;

/** Adds or removes one seat. Taking one off always works; adding a seventh, or a seat that is taken, is refused. */
export function togglePick(picked: string[], seat: PickSeat, max = MAX_SEATS): { picked: string[]; refused: Refusal } {
  if (picked.includes(seat.label)) return { picked: picked.filter((l) => l !== seat.label), refused: null };
  if (!canPick(seat)) return { picked, refused: 'taken' };
  if (picked.length >= max) return { picked, refused: 'max' };
  return { picked: [...picked, seat.label], refused: null };
}

/** The seats in the address, kept only when they are on this map and pickable: each once, map order, at most six. */
export function parseSeatsParam(value: string | null | undefined, map: PickSeat[], max = MAX_SEATS): string[] {
  const asked = new Set(
    String(value ?? '')
      .split(',')
      .map((l) => l.trim().toUpperCase())
      .filter(Boolean),
  );
  return map
    .filter((s) => asked.has(s.label.toUpperCase()) && canPick(s))
    .map((s) => s.label)
    .slice(0, max);
}

/**
 * The seats in the address, read for the page: the ones kept (as parseSeatsParam), the known ones that
 * are not pickable for this part (`taken`), and pickable ones past the sixth (`extra`), so both can be named.
 */
export function readSeatsParam(value: string | null | undefined, map: PickSeat[], max = MAX_SEATS): { picked: string[]; taken: string[]; extra: string[] } {
  const asked = new Set(
    String(value ?? '')
      .split(',')
      .map((l) => l.trim().toUpperCase())
      .filter(Boolean),
  );
  const mentioned = map.filter((s) => asked.has(s.label.toUpperCase()));
  const pickable = mentioned.filter(canPick).map((s) => s.label);
  return {
    picked: pickable.slice(0, max),
    taken: mentioned.filter((s) => !canPick(s)).map((s) => s.label),
    extra: pickable.slice(max),
  };
}

const listed = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/** What to say about seats from the address that were not kept; null when there is nothing to say. */
export function seatsNotice({ taken, extra }: { taken: string[]; extra: string[] }, max = MAX_SEATS): string | null {
  const parts: string[] = [];
  if (taken.length) {
    const one = taken.length === 1;
    parts.push(`${listed(taken)} ${one ? 'is' : 'are'} not free for this part of the trip any more, so we took ${one ? 'it' : 'them'} off.`);
  }
  if (extra.length) parts.push(`We kept the first ${max === 1 ? 'seat' : `${max} seats`}. ${listed(extra)} ${extra.length === 1 ? 'was' : 'were'} left off.`);
  return parts.length ? parts.join(' ') : null;
}

export const seatsParam = (picked: string[]) => picked.join(',');

/** After the boarding or drop point changes: the picked seats that can still be picked, and the ones that cannot. */
export function keepPickable(picked: string[], map: PickSeat[]): { kept: string[]; dropped: string[] } {
  const byLabel = new Map(map.map((s) => [s.label, s]));
  const kept: string[] = [];
  const dropped: string[] = [];
  for (const label of picked) {
    const seat = byLabel.get(label);
    if (seat && canPick(seat)) kept.push(label);
    else dropped.push(label);
  }
  return { kept, dropped };
}

/**
 * "Free from Trichy", "Free until Trichy", "Free Trichy to Dindigul": where a partly free seat is free,
 * from its stop positions. `nameOf` names a stop: its city, or its point when the city alone would not
 * tell it apart (a second stop in the boarding or drop city: "Free until Perungalathur").
 */
export function partlyNote(
  seat: { freeFrom: number; freeTo: number },
  part: { fromSeq: number; toSeq: number },
  nameOf: (seq: number) => string,
): string {
  if (seat.freeFrom > part.fromSeq && seat.freeTo === part.toSeq) return `Free from ${nameOf(seat.freeFrom)}`;
  if (seat.freeFrom === part.fromSeq && seat.freeTo < part.toSeq) return `Free until ${nameOf(seat.freeTo)}`;
  return `Free ${nameOf(seat.freeFrom)} to ${nameOf(seat.freeTo)}`;
}

/** "Free from Trichy" as it reads mid-sentence: "free from Trichy" (names keep their capitals). */
export const midSentence = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** "₹1,23,450": the same words formatRupees gives, worked out by hand so the browser's own locale data never matters. */
export function inr(paise: number): string {
  const whole = String(Math.round(Math.abs(paise) / 100));
  const last = whole.slice(-3);
  const rest = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${paise < 0 ? '-' : ''}₹${rest ? `${rest},${last}` : last}`;
}

/** The trip page's title: it asks to pick seats only when the date is on sale. */
export function tripTitle(fromCity: string, toCity: string, dateWords: string, onSale: boolean): string {
  return `${fromCity} to ${toCity}, ${dateWords}${onSale ? ': pick seats' : ''}`;
}
