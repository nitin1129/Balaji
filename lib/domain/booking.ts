// A booking's rules that the browser and the server share: its statuses, the limits, the steps a
// seat leg covers, when a hold ends and a request escalates, booking codes, UPI references and who
// may sell when. No database and no Node-only modules here (the desk imports it).

export const BOOKING_STATUSES = ['held', 'confirmed', 'released', 'expired', 'cancelled'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];
export type BookingChannel = 'admin' | 'team' | 'conductor';

/** Seats in one staff booking: a family or a group at the counter (customers stay at 6). */
export const STAFF_MAX_SEATS = 10;

/** The hold time an admin may set, in minutes. */
export const HOLD_LIMITS = { min: 5, max: 120, default: 20 } as const;

const MIN = 60_000;

/**
 * The stop steps a leg covers: a leg from stop 1 to stop 4 sits on steps 1, 2 and 3 (half-open, so a
 * leg ending at a stop and one starting there never share a step). One `seat_leg_steps` row each.
 */
export function legSteps(fromSeq: number, toSeq: number): number[] {
  const out: number[] = [];
  for (let s = fromSeq; s < toSeq; s++) out.push(s);
  return out;
}

/** When a hold placed now runs out. */
export function holdEndsAt(now: Date, minutes: number): Date {
  return new Date(now.getTime() + minutes * MIN);
}

/** Boarding this close (or closer) makes a seat request escalate sooner. */
const SOON_MS = 6 * 60 * MIN;

/**
 * When a seat request the conductor has not answered is also shown to the admin and the ticket team:
 * 10 minutes after it was made, or 3 minutes when boarding is within 6 hours.
 */
export function escalatesAt(createdAt: Date, boardAt: Date): Date {
  const soon = boardAt.getTime() - createdAt.getTime() <= SOON_MS;
  return new Date(createdAt.getTime() + (soon ? 3 : 10) * MIN);
}

/** No 0/O or 1/I: a code read out over the phone or typed from a UPI note stays unambiguous. */
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/** A random whole number from 0 to n - 1, from the platform's secure random source. */
function secureRandom(n: number): number {
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const buf = new Uint32Array(1);
  for (;;) {
    globalThis.crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % n;
  }
}

/** "BR-7K4Q2M": printed on tickets and in UPI notes. Never opens the ticket (that is the token). */
export function newBookingCode(rand: (n: number) => number = secureRandom): string {
  let code = 'BR-';
  for (let i = 0; i < 6; i++) code += CODE_ALPHABET[rand(CODE_ALPHABET.length)];
  return code;
}

type Run = { from: number; to: number };

/** The parts of the asked run that the free run does not cover: none, one before, one after, or both. */
export function remainderOf(ask: Run, free: Run): Run[] {
  const out: Run[] = [];
  if (ask.from < free.from) out.push({ from: ask.from, to: Math.min(free.from, ask.to) });
  if (free.to < ask.to) out.push({ from: Math.max(free.to, ask.from), to: ask.to });
  return out;
}

export const UTR_WRONG = 'A UPI reference is 12 digits. Check it and type it again.';

/** The UPI reference (UTR) typed on "Payment received": optional, 12 digits, spaces allowed. */
export function cleanUtr(raw: unknown): { ok: true; utr: string | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined) return { ok: true, utr: null };
  if (typeof raw !== 'string') return { ok: false, error: UTR_WRONG };
  const digits = raw.replace(/[\s-]/g, '');
  if (digits === '') return { ok: true, utr: null };
  if (!/^\d{12}$/.test(digits)) return { ok: false, error: UTR_WRONG };
  return { ok: true, utr: digits };
}

/**
 * Whether someone in this role may still sell a part of a trip: admin and team until the bus leaves
 * the boarding stop; the trip's own conductor also on board, until it reaches the drop stop.
 */
export function sellWindow(role: 'admin' | 'team' | 'conductor', boardAt: Date, dropAt: Date, now: Date): boolean {
  const until = role === 'conductor' ? dropAt : boardAt;
  return until.getTime() > now.getTime();
}
