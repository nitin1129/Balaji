'use client';

import { forwardRef } from 'react';
import type { Join, MapSeat } from './geometry';

/* One seat or berth, drawn with CSS (styles/staff/seatmap.css), never colour alone:
   - a seat is a small rounded square with its backrest bar on the front edge, towards the driver;
   - a berth is a tall rounded bed (one column, two rows) with a pillow at the head;
   - the two halves of a double berth share an edge and read as one bed for two;
   - booked: grey with a cross; held: dashed with a clock; partly booked: half filled; quota: a "Q";
   - flagged (the editor, a layout problem): a red dashed ring and "!" beside the label.
   With an onClick it is a button (aria-pressed when it can be selected); without, a labelled image. */

type Props = {
  seat: MapSeat;
  /** What a screen reader hears, from seatName(). */
  name: string;
  join?: Join;
  selected?: boolean;
  /** Reachable but does nothing when pressed (a booked or held seat on the public map). */
  blocked?: boolean;
  /** Part of a layout problem (the editor): drawn with a red dashed ring. */
  flagged?: boolean;
  /** "deck:row:col" of its front cell, so the editor can find it again after a change. */
  cell?: string;
  /** Roving tabindex: 0 for the one seat in the deck that takes Tab, -1 for the rest. */
  tabIndex?: number;
  onClick?: () => void;
  /** Pressing a blocked seat: it still does not select, but the page can say why. */
  onBlockedClick?: () => void;
  onKeyDown?: (event: React.KeyboardEvent<HTMLButtonElement>) => void;
  onFocus?: () => void;
};

const Cross = () => (
  <svg className="sm-mark sm-mark--cross" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
    <path d="M3 3l6 6M9 3l-6 6" />
  </svg>
);

const Clock = () => (
  <svg className="sm-mark sm-mark--clock" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
    <circle cx="6" cy="6" r="4.25" />
    <path d="M6 3.75V6l1.5 1" />
  </svg>
);

const SeatGlyph = forwardRef<HTMLButtonElement, Props>(function SeatGlyph(
  { seat, name, join, selected = false, blocked = false, flagged = false, cell, tabIndex, onClick, onBlockedClick, onKeyDown, onFocus },
  ref,
) {
  const state = seat.state ?? 'free';
  const quota = seat.isQuota || state === 'quota';
  const cls = [
    'sm-seat',
    `sm-seat--${seat.kind}`,
    join ? `sm-seat--join-${join.role}` : '',
    selected ? 'is-selected' : '',
    flagged ? 'is-flagged' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const style = {
    gridRow: `${seat.row + 1} / span ${seat.kind === 'sleeper' ? 2 : 1}`,
    gridColumn: `${seat.col + 1}`,
  };
  // a price shows on seats that can be asked for: free ones, and partly free ones the public map offers
  const showPrice = seat.price && (state === 'free' || (state === 'partly' && !blocked));

  const inner = (
    <>
      <span className="sm-shape" aria-hidden="true">
        <span className="sm-label">{seat.label}</span>
        {state === 'booked' ? <Cross /> : null}
        {state === 'held' ? <Clock /> : null}
        {quota ? <span className="sm-q">Q</span> : null}
        {showPrice && seat.kind === 'sleeper' ? <span className="sm-price">{seat.price}</span> : null}
      </span>
      {showPrice && seat.kind === 'seater' ? (
        <span className="sm-price sm-price--under" aria-hidden="true">
          {seat.price}
        </span>
      ) : null}
    </>
  );

  if (!onClick) {
    return (
      <span className={cls} data-state={state} style={style} role="img" aria-label={name}>
        {inner}
      </span>
    );
  }

  return (
    <button
      ref={ref}
      type="button"
      className={cls}
      data-state={state}
      data-cell={cell}
      style={style}
      aria-label={name}
      aria-pressed={selected}
      // booked and held seats stay reachable so a screen reader can hear them, but do nothing
      aria-disabled={blocked || undefined}
      tabIndex={tabIndex}
      onClick={blocked ? onBlockedClick : onClick}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
    >
      {inner}
    </button>
  );
});

export default SeatGlyph;
