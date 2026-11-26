'use client';

import SeatMap from '@/components/seatmap/SeatMap';
import type { DeckSizes } from '@/lib/domain/layout';
import { MAX_SEATS } from '@/lib/domain/seat-pick';
import { InfoIcon } from './icons';
import type { PickerSeat } from './trip-types';

export type SeatNotice = { tone: 'info' | 'warn'; text: string } | null;

/** One class's fare for this part, for the key over the map: "Lower berth ₹1,100". */
export type ClassFare = { label: string; price: string };

/**
 * Step 1: the bus drawn deck by deck (lower and upper side by side when there is room, tabs on
 * phones), a price on every seat that can be asked for, a key, and one line that answers the last
 * press (a seat that is taken, the limit of six).
 */
export default function SeatPicker({
  seats,
  decks,
  picked,
  fares,
  maxSeats = MAX_SEATS,
  notice,
  onToggle,
  onBlocked,
}: {
  seats: PickerSeat[];
  decks: DeckSizes;
  picked: string[];
  fares: ClassFare[];
  /** The most seats one enquiry may ask for (Settings: enquiryMaxSeats). */
  maxSeats?: number;
  notice: SeatNotice;
  onToggle: (seat: PickerSeat) => void;
  onBlocked: (seat: PickerSeat) => void;
}) {
  const has = {
    seat: seats.some((s) => s.kind === 'seater'),
    berth: seats.some((s) => s.kind === 'sleeper'),
    double: seats.some((s) => s.isDouble),
    booked: seats.some((s) => s.pick === 'booked'),
    quota: seats.some((s) => s.pick === 'quota'),
    held: seats.some((s) => s.pick === 'held'),
    partly: seats.some((s) => s.pick === 'partly'),
  };
  const free = seats.filter((s) => s.pick === 'free').length;
  // the key's swatches take the shape of the bus's seats: a berth on a sleeper-only bus
  const swatch = has.seat || !has.berth ? 'sm-key sm-key--seat' : 'sm-key sm-key--berth';

  return (
    <div className="bk-sp">
      <div className="bk-sp__top">
        <p className="bk-sp__lead">
          <strong>{free === 0 ? 'No seats free' : `${free} ${free === 1 ? 'seat' : 'seats'} free`}</strong> for your part of the trip. Pick up to {maxSeats}.
        </p>
        {fares.length ? (
          <ul className="bk-sp__fares" aria-label="Fares for your trip">
            {fares.map((f) => (
              <li key={f.label}>
                <span className="bk-sp__fare-k">{f.label}</span>
                <span className="bk-sp__fare-v">{f.price}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <p className="bk-seatnote">
        <InfoIcon />
        <span>
          <strong>Your seat choice is a preference.</strong> Final seat numbers are confirmed by our team or the conductor and may change depending on availability.
        </span>
      </p>

      <SeatMap
        className="bk-sm"
        seats={seats}
        decks={decks}
        mode="view"
        selected={picked}
        legend={false}
        onSeatClick={(_, seat) => onToggle(seat as PickerSeat)}
        onBlockedClick={(_, seat) => onBlocked(seat as PickerSeat)}
      />

      <p className={`bk-sp__note${notice ? ` bk-sp__note--${notice.tone}` : ''}`} role="status" aria-live="polite">
        {notice ? (
          <>
            <InfoIcon />
            <span>{notice.text}</span>
          </>
        ) : null}
      </p>

      <ul className="bk-key" aria-label="Key to the seat map">
        <li>
          <span className={swatch} aria-hidden="true" />
          Free, price on the seat
        </li>
        <li>
          <span className={swatch} data-state="selected" aria-hidden="true" />
          Your pick
        </li>
        {has.partly ? (
          <li>
            <span className={swatch} data-state="partly" aria-hidden="true" />
            Free part of the way, conductor decides
          </li>
        ) : null}
        {has.partly ? (
          <li>
            <span className={swatch} data-state="selected-partly" aria-hidden="true" />
            Your pick, part of the way
          </li>
        ) : null}
        {has.held ? (
          <li>
            <span className={swatch} data-state="held" aria-hidden="true" />
            On hold
          </li>
        ) : null}
        {has.booked ? (
          <li>
            <span className={swatch} data-state="booked" aria-hidden="true" />
            Booked
          </li>
        ) : null}
        {has.quota ? (
          <li>
            <span className={swatch} data-state="quota" aria-hidden="true" />
            Reserved, not sold online
          </li>
        ) : null}
        {/* the swatches above are seats on a bus with seats; one with berths too gets the berth shape here */}
        {has.seat && has.berth ? (
          <li>
            <span className="sm-key sm-key--berth" aria-hidden="true" />
            Sleeper berth
          </li>
        ) : null}
        {has.double ? (
          <li>
            <span className="sm-key sm-key--double" aria-hidden="true" />
            Double berth, sold as two
          </li>
        ) : null}
      </ul>
    </div>
  );
}
