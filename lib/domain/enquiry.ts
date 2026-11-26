// An enquiry's rules that the browser and the server share: what a passenger needs, the stages a
// customer sees on My trips, and when they may still cancel. No database here.

// one status type, the schema's (a type-only import: nothing from the database code reaches the browser)
import type { EnquiryStatus } from '@/lib/db/schema';

export type { EnquiryStatus };
export type Gender = 'female' | 'male' | 'other';

export const GENDERS: { id: Gender; label: string }[] = [
  { id: 'female', label: 'Female' },
  { id: 'male', label: 'Male' },
  { id: 'other', label: 'Other' },
];

export const MAX_NAME = 80;
export const MIN_AGE = 1;
export const MAX_AGE = 120;

export const NAME_MISSING = 'Type the passenger’s name';
export const AGE_WRONG = `Type an age from ${MIN_AGE} to ${MAX_AGE}`;
export const GENDER_MISSING = 'Choose female, male or other';

/** "  Meena    R " -> "Meena R". */
export const tidyName = (name: string) => name.trim().replace(/\s+/g, ' ');

export type PassengerErrors = Partial<Record<'name' | 'age' | 'gender', string>>;
export type Passenger = { name: string; age: number; gender: Gender };

/** One passenger as typed (age may be text): tidied, or what is wrong with each field. */
export function checkPassenger(input: unknown): { ok: true; value: Passenger } | { ok: false; errors: PassengerErrors } {
  const p = input !== null && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const errors: PassengerErrors = {};

  const name = typeof p.name === 'string' ? tidyName(p.name) : '';
  if (!name || !/\p{L}/u.test(name)) errors.name = NAME_MISSING;
  else if (name.length > MAX_NAME) errors.name = `Keep the name to ${MAX_NAME} letters`;

  const rawAge = typeof p.age === 'string' ? p.age.trim() : p.age;
  const age = typeof rawAge === 'string' && /^\d{1,3}$/.test(rawAge) ? Number(rawAge) : rawAge;
  if (typeof age !== 'number' || !Number.isInteger(age) || age < MIN_AGE || age > MAX_AGE) errors.age = AGE_WRONG;

  const gender = GENDERS.find((g) => g.id === p.gender)?.id;
  if (!gender) errors.gender = GENDER_MISSING;

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { name, age: age as number, gender: gender! } };
}

/* ---------- the stages on My trips ---------- */

export type StageId = 'sent' | 'claimed' | 'seats_held' | 'payment_check' | 'ticketed';

export const STAGES: { id: StageId; title: string; waiting: string }[] = [
  { id: 'sent', title: 'Enquiry sent', waiting: 'Sending' },
  { id: 'claimed', title: 'Picked up by an agent or our team', waiting: 'Waiting for an agent or our team to pick it up' },
  { id: 'seats_held', title: 'Seats held for you', waiting: 'They hold your seats on the bus for a short while' },
  { id: 'payment_check', title: 'Payment check', waiting: 'You pay by UPI while the seats are held, and they check it' },
  { id: 'ticketed', title: 'Ticket issued', waiting: 'Your ticket opens here as soon as it is issued' },
];

/**
 * The line under a held enquiry: "Seats held until 9:41 PM. Pay before then to keep them." Once the
 * time has passed: "The hold ran out. Our team will hold them again or call you."
 */
export function heldLine(until: Date, now: Date, time: (d: Date) => string): string {
  if (until.getTime() <= now.getTime()) return 'The hold ran out. Our team will hold them again or call you.';
  return `Seats held until ${time(until)}. Pay before then to keep them.`;
}

export type StepState = 'done' | 'current' | 'todo' | 'skipped';
export type Timeline = {
  steps: { id: StageId; title: string; waiting: string; state: StepState; at: Date | null }[];
  end: { kind: 'cancelled' | 'expired'; at: Date | null } | null;
};

const stageIndex = (kind: string) => STAGES.findIndex((s) => s.id === kind);

/**
 * Where an enquiry stands: the stages reached are done, the next one is what is being waited on.
 * A cancelled or expired enquiry keeps the stages it reached (from its events); the rest are skipped.
 */
export function enquiryTimeline(status: EnquiryStatus, events: { kind: string; at: Date }[]): Timeline {
  const lastAt = (kind: string) => {
    let found: Date | null = null;
    for (const e of events) if (e.kind === kind && (!found || e.at.getTime() >= found.getTime())) found = e.at;
    return found;
  };
  const closed = status === 'cancelled' || status === 'expired';
  // the furthest stage reached: by the status while open, by the events once closed
  const reached = closed ? Math.max(0, ...events.map((e) => stageIndex(e.kind))) : stageIndex(status);

  const steps = STAGES.map((s, i) => {
    const state: StepState = i <= reached ? 'done' : closed ? 'skipped' : i === reached + 1 ? 'current' : 'todo';
    return { ...s, state, at: i <= reached ? lastAt(s.id) : null };
  });
  return { steps, end: closed ? { kind: status, at: lastAt(status) } : null };
}

export type ChipTone = 'wait' | 'move' | 'good' | 'off';

/** The chip on a My trips card. */
export const STATUS_CHIP: Record<EnquiryStatus, { label: string; tone: ChipTone }> = {
  sent: { label: 'Sent', tone: 'wait' },
  claimed: { label: 'Picked up', tone: 'move' },
  seats_held: { label: 'Seats held', tone: 'move' },
  payment_check: { label: 'Payment check', tone: 'move' },
  ticketed: { label: 'Ticket issued', tone: 'good' },
  cancelled: { label: 'Cancelled', tone: 'off' },
  expired: { label: 'Closed', tone: 'off' },
};

/** A customer may cancel until the ticket is issued. */
export function canCancel(status: EnquiryStatus): boolean {
  return status === 'sent' || status === 'claimed' || status === 'seats_held' || status === 'payment_check';
}

/** Whether the customer cancelled it themselves (the cancelled event is theirs), or Bus Radio did. */
export function cancelledByCustomer(events: { kind: string; byUser: number | null }[], customerId: number): boolean {
  const cancelled = events.filter((e) => e.kind === 'cancelled');
  const last = cancelled[cancelled.length - 1];
  return Boolean(last) && last.byUser === customerId;
}

/** The quoted total in words: "₹1,850", or "₹1,100 plus 1 seat with fare on request". */
export function quoteWords(seats: { farePaise: number | null }[], rupees: (paise: number) => string): string {
  let paise = 0;
  let unpriced = 0;
  for (const s of seats) {
    if (s.farePaise === null) unpriced++;
    else paise += s.farePaise;
  }
  return unpriced ? `${rupees(paise)} plus ${unpriced} ${unpriced === 1 ? 'seat' : 'seats'} with fare on request` : rupees(paise);
}
