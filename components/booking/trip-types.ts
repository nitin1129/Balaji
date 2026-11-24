import type { MapSeat } from '@/components/seatmap/geometry';
import type { PickState } from '@/lib/domain/seat-pick';

/* The trip page's data as the browser gets it: every price and time already in words, made on the
   server (India time, en-IN rupees), so the browser's own clock and locale can never change them. */

/** One seat as the customer's map draws it. `state` is the true state; `mapState` is how it is drawn. */
export type PickerSeat = MapSeat & {
  label: string;
  /** For picking: free and partly free can be asked for; booked, held and quota never. */
  pick: PickState;
  /** "Lower berth", "Upper berth", "Seat". */
  classLabel: string;
  farePaise: number | null;
  /** "₹950", for free and partly free seats. */
  price?: string;
  /** Partly free only: "Free from Trichy". */
  note?: string;
};

/** A boarding or drop point the customer can choose: a stop in their city. */
export type PointOption = {
  seq: number;
  point: string;
  city: string;
  /** "9:30 PM" India time. */
  time: string;
  /** "Wed, 25 Nov". */
  day: string;
};

export type TripPart = {
  tripId: number;
  fromSeq: number;
  toSeq: number;
  fromCity: string;
  toCity: string;
  /** "Includes +20% Pongal rush", or null. */
  surchargeNote: string | null;
};

export type Step = 'seats' | 'points' | 'details';

export const STEPS: { id: Step; title: string }[] = [
  { id: 'seats', title: 'Select seats' },
  { id: 'points', title: 'Boarding & drop' },
  { id: 'details', title: 'Your details' },
];

export const isStep = (v: unknown): v is Step => v === 'seats' || v === 'points' || v === 'details';

/** The trip page's address, with the choice so far: /trip/12?from=0&to=3&seats=L1,U3&step=points. */
export function tripHref(part: Pick<TripPart, 'tripId' | 'fromSeq' | 'toSeq'>, picked: string[], step: Step): string {
  const p = new URLSearchParams({ from: String(part.fromSeq), to: String(part.toSeq) });
  if (picked.length) p.set('seats', picked.join(','));
  if (step !== 'seats') p.set('step', step);
  return `/trip/${part.tripId}?${p.toString().replace(/%2C/g, ',')}`;
}
