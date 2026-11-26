'use client';

import Link from 'next/link';
import SeatMap from '@/components/seatmap/SeatMap';
import type { MapSeat } from '@/components/seatmap/geometry';
import { CloseIcon } from '@/components/icons';
import type { DeckSizes } from '@/lib/domain/layout';
import { formatIstTime, formatRupees } from '@/lib/format';
import type { DeskSeat } from '@/lib/server/desk';
import type { TripStop } from '@/lib/server/seatmap';

/* The desk's seat map: the shared SeatMap with the staff's states. A seat that can be sold is a
   button that picks it; any other seat still answers a press, in the panel under the map: who is on
   it and from where to where, until when a hold lasts, or why it can't be sold (kept for the
   conductor, the bus has left). */

const CLASS_WORDS = { seater: 'seat', sleeper_lower: 'lower berth', sleeper_upper: 'upper berth' } as const;

export type Inspect = { label: string } | null;

/** A stop's name: its city, with the point when the route stops twice in that city. */
export function stopName(stops: TripStop[], seq: number): string {
  const stop = stops.find((x) => x.seq === seq);
  if (!stop) return `stop ${seq + 1}`;
  return stops.filter((x) => x.city === stop.city).length > 1 ? `${stop.city}, ${stop.point}` : stop.city;
}

function stateWords(s: DeskSeat, name: (seq: number) => string): string {
  if (s.state === 'booked') return 'booked';
  if (s.state === 'held') return 'on hold';
  if (s.state === 'partly') return `free from ${name(s.freeFromSeq ?? 0)} to ${name(s.freeToSeq ?? 0)} only`;
  return s.quota ? 'quota, free' : 'free';
}

export default function DeskSeatMap({
  seats,
  decks,
  stops,
  picked,
  taken = [],
  inspect,
  bookingHref,
  quotaOwner,
  canSellQuota,
  onPick,
  onInspect,
}: {
  seats: DeskSeat[];
  decks: DeckSizes;
  stops: TripStop[];
  picked: string[];
  /** Picked seats someone else just took: marked on the map, and said so when pressed. */
  taken?: string[];
  inspect: Inspect;
  bookingHref: (id: number) => string;
  /** The conductor's name, for "Kept for Ravi" on a quota seat staff can't sell. */
  quotaOwner: string | null;
  /** The viewer is the trip's own conductor: a quota seat is his to sell, so no "kept for" note. */
  canSellQuota: boolean;
  onPick: (seat: DeskSeat) => void;
  onInspect: (inspect: Inspect) => void;
}) {
  const byLabel = new Map(seats.map((s) => [s.label, s]));
  const city = (seq: number) => stopName(stops, seq);
  const mapSeats: MapSeat[] = seats.map((s) => ({
    id: s.id,
    label: s.label,
    kind: s.kind,
    deck: s.deck,
    row: s.row,
    col: s.col,
    isDouble: s.isDouble,
    isQuota: s.quota,
    // a quota seat this person can't sell reads as kept, not free
    state: s.quota && !s.sellable && (s.state === 'free' || s.state === 'partly') ? 'quota' : s.state,
    price: s.sellable && s.farePaise !== null ? formatRupees(s.farePaise) : undefined,
    blocked: !s.sellable,
    ariaLabel: `${s.label}, ${CLASS_WORDS[s.seatClass]}, ${stateWords(s, city)}${s.sellable && s.farePaise !== null ? `, ${formatRupees(s.farePaise)}` : ''}${picked.includes(s.label) ? ', picked' : ''}${taken.includes(s.label) ? ', just taken by someone else' : ''}`,
  }));
  const seat = inspect ? byLabel.get(inspect.label) : undefined;

  return (
    <div className="dk-map">
      <SeatMap
        className="dk-sm"
        seats={mapSeats}
        decks={decks}
        mode="view"
        selected={picked}
        flagged={taken}
        onSeatClick={(label) => {
          const s = byLabel.get(label);
          if (!s) return;
          onPick(s);
          // a seat with people on other parts of the trip says who, even as it is picked
          onInspect(s.occupants.length ? { label } : null);
        }}
        onBlockedClick={(label) => onInspect(inspect?.label === label ? null : { label })}
      />

      <div className="dk-inspect" role="status" aria-live="polite">
        {seat ? (
          <div className="dk-inspect__card">
            <div className="dk-inspect__head">
              <p className="dk-inspect__title">
                {seat.label} <span className="dk-inspect__class">{CLASS_WORDS[seat.seatClass]}</span>
              </p>
              <button type="button" className="st-iconbtn" onClick={() => onInspect(null)}>
                <CloseIcon />
                <span className="sr-only">Close</span>
              </button>
            </div>
            {taken.includes(seat.label) ? (
              <p className="dk-inspect__taken" role="alert">
                Just taken by someone else while you were picking. Pick another seat.
              </p>
            ) : null}
            {seat.occupants.length ? (
              <ul className="dk-inspect__list">
                {seat.occupants.map((o, i) => (
                  <li key={i} className="dk-occ" data-kind={o.kind}>
                    <span className="dk-occ__what">
                      {o.kind === 'booked' ? 'Booked' : o.kind === 'hold' ? 'On hold' : 'Waiting for the conductor'}
                      {o.expiresAt ? `, until ${formatIstTime(new Date(o.expiresAt))}` : ''}
                    </span>
                    <span className="dk-occ__who">
                      {o.passenger ?? 'Sold before bookings were kept'}, {city(o.fromSeq)} to {city(o.toSeq)}
                    </span>
                    {o.bookingId && o.code ? (
                      <Link className="st-link dk-occ__code" href={bookingHref(o.bookingId)}>
                        {o.code}
                      </Link>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
            {seat.quota && !canSellQuota && !seat.sellable && seat.state !== 'booked' && seat.state !== 'held' ? (
              <p className="dk-inspect__note">Kept for the conductor{quotaOwner ? ` (${quotaOwner})` : ''}. Only the trip’s conductor sells it, on the road.</p>
            ) : null}
            {seat.state === 'partly' ? (
              <p className="dk-inspect__note">
                Free from {city(seat.freeFromSeq ?? 0)} to {city(seat.freeToSeq ?? 0)} only.
              </p>
            ) : null}
            {!seat.occupants.length && seat.state === 'free' && !seat.quota ? <p className="dk-inspect__note">Free for this part.</p> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
