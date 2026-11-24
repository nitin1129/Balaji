'use client';

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Deck as DeckName, DeckSize } from '@/lib/domain/layout';
import SeatGlyph from './SeatGlyph';
import { aisleColumns, nextItem, openCells, pairDoubles, seatName, sideOf, type ArrowKey, type MapSeat, type NavItem } from './geometry';

/* One deck drawn as the long body of a bus, front at the top: a rounded nose, the driver's cab
   (steering wheel front right and the door gap front left on the lower deck), then the seats on a
   plain floor, the aisle left as floor. Arrow keys move between seats (one Tab stop per deck). In
   edit mode the empty places a seat could go show as faint dashed spots; when a spot or seat that
   had focus is replaced (a seat added or removed from the keyboard), focus stays on that place. */

const TITLE: Record<DeckName, string> = { lower: 'Lower deck', upper: 'Upper deck' };
const ARROWS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "6 berths, 24 seats" */
export function deckCount(seats: MapSeat[]): string {
  const berths = seats.filter((s) => s.kind === 'sleeper').length;
  const chairs = seats.length - berths;
  const parts = [berths ? plural(berths, 'berth', 'berths') : '', chairs ? plural(chairs, 'seat', 'seats') : ''].filter(Boolean);
  return parts.join(', ') || 'Empty';
}

/** The key a seat goes by: its uid in the editor (labels change while typing), its label otherwise. */
export const seatKey = (seat: MapSeat) => `seat:${seat.uid ?? seat.label}`;

const Wheel = () => (
  <svg className="sm-wheel" viewBox="0 0 28 28" aria-hidden="true" focusable="false">
    <circle cx="14" cy="14" r="11" />
    <circle cx="14" cy="14" r="3" />
    <path d="M14 17v8M11.2 12.6 3.6 9.8M16.8 12.6l7.6-2.8" />
  </svg>
);

export default function Deck({
  deck,
  size,
  seats,
  mode,
  selected,
  flagged,
  showState,
  onSeatClick,
  onBlockedClick,
  onSeatKey,
  onCellClick,
  spotLabel = 'Add here',
  ghost,
  titleId,
  panelProps,
  hidden,
}: {
  deck: DeckName;
  size: DeckSize;
  /** This deck's seats only. */
  seats: MapSeat[];
  mode: 'view' | 'edit';
  /** Uids (editor) or labels drawn as chosen. */
  selected: Set<string>;
  /** Labels drawn as part of a layout problem. */
  flagged: Set<string>;
  /** Say each seat's state to screen readers (a trip's map), not on a bare layout. */
  showState: boolean;
  onSeatClick?: (label: string, seat: MapSeat) => void;
  /** A seat that cannot be chosen was pressed (the public map says why). */
  onBlockedClick?: (label: string, seat: MapSeat) => void;
  /** Keys other than the arrows, pressed on a seat (the editor: Delete, Escape). */
  onSeatKey?: (event: React.KeyboardEvent<HTMLButtonElement>, seat: MapSeat) => void;
  onCellClick?: (deck: DeckName, row: number, col: number) => void;
  /** What pressing an empty spot does, for screen readers: "Add here", "Move here". */
  spotLabel?: string;
  /** A seat being moved (its uid): the places it covers count as open, so it can shift by a row. */
  ghost?: string;
  titleId: string;
  /** Tab panel wiring when the decks are tabs (phones). */
  panelProps?: React.HTMLAttributes<HTMLElement>;
  /** Not the current tab: hidden on phones; on wider screens the CSS shows every deck side by side. */
  hidden?: boolean;
}) {
  const aisles = useMemo(() => aisleColumns(seats, size), [seats, size]);
  const joins = useMemo(() => pairDoubles(seats), [seats]);
  // the back-row aisle (a 2+2 bus's fifth seat) only opens on a deck that takes seats
  const takesSeats = deck === 'lower' && seats.some((s) => s.kind === 'seater');
  const spots = useMemo(
    () =>
      mode === 'edit'
        ? openCells(
            ghost ? seats.filter((s) => s.uid !== ghost) : seats,
            size,
            { backRowAisle: takesSeats },
          )
        : [],
    [mode, seats, size, takesSeats, ghost],
  );

  // what the arrow keys move between, front to back, left to right: only what can take focus
  const items = useMemo<NavItem[]>(() => {
    const list: NavItem[] = onSeatClick
      ? seats.map((s) => ({ key: seatKey(s), row: s.row, col: s.col, height: s.kind === 'sleeper' ? 2 : 1 }))
      : [];
    if (onCellClick) for (const c of spots) list.push({ key: `spot:${c.row}:${c.col}`, row: c.row, col: c.col, height: 1 });
    return list.sort((a, b) => a.row - b.row || a.col - b.col);
  }, [seats, spots, onSeatClick, onCellClick]);

  const [active, setActive] = useState<string | null>(null);
  const current = active && items.some((i) => i.key === active) ? active : (items[0]?.key ?? null);
  const refs = useRef(new Map<string, HTMLButtonElement | null>());
  const setRef = (key: string) => (el: HTMLButtonElement | null) => {
    if (el) refs.current.set(key, el);
    else refs.current.delete(key);
  };

  // the place that last had focus: when its button is replaced (a spot filled, a seat removed) and
  // focus fell back to the page, put it on whatever now covers that place
  const lastFocus = useRef<NavItem | null>(null);
  function focused(key: string) {
    setActive(key);
    lastFocus.current = items.find((i) => i.key === key) ?? null;
  }
  useLayoutEffect(() => {
    const last = lastFocus.current;
    if (!last || items.some((i) => i.key === last.key)) return;
    const now = document.activeElement;
    // focus went somewhere on purpose (the label field, a button): leave it there
    if (now && now !== document.body && now.isConnected) return;
    const cover = items.find((i) => i.col === last.col && last.row >= i.row && last.row < i.row + i.height);
    if (!cover) return;
    lastFocus.current = cover;
    setActive(cover.key);
    refs.current.get(cover.key)?.focus({ preventScroll: true });
  }, [items]);

  function onKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, key: string, seat?: MapSeat) {
    if (!ARROWS.has(event.key)) {
      if (seat && onSeatKey) onSeatKey(event, seat);
      return;
    }
    const next = nextItem(items, key, event.key as ArrowKey);
    event.preventDefault();
    if (!next) return;
    setActive(next);
    const el = refs.current.get(next);
    el?.focus();
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  const style = { '--sm-rows': size.rows, '--sm-cols': size.cols } as React.CSSProperties;

  return (
    <section className="sm-deck" data-deck={deck} hidden={hidden} {...panelProps} aria-labelledby={titleId}>
      <header className="sm-deck__head">
        <h3 className="sm-deck__title" id={titleId}>
          {TITLE[deck]}
        </h3>
        <p className="sm-deck__count">{deckCount(seats)}</p>
      </header>
      <div className="sm-scroll">
        <div className={`sm-body sm-body--${deck}`} style={style}>
          <div className="sm-cab" aria-hidden="true">
            {deck === 'lower' ? (
              <>
                <span className="sm-door">Door</span>
                <Wheel />
              </>
            ) : (
              <span className="sm-front">Front</span>
            )}
          </div>
          {deck === 'lower' ? <span className="sm-door-gap" aria-hidden="true" /> : null}
          <div className="sm-grid" role="group" aria-labelledby={titleId}>
            {seats.map((seat) => {
              const key = seatKey(seat);
              const join = joins.get(seat.label);
              const isSelected = selected.has(seat.uid ?? seat.label);
              const isFlagged = flagged.has(seat.label);
              const state = seat.state ?? 'free';
              const name = seat.ariaLabel ?? seatName(seat, {
                side: sideOf(seat.col, aisles, size.cols),
                join,
                selected: isSelected,
                showState,
                flagged: isFlagged,
              });
              return (
                <SeatGlyph
                  key={key}
                  ref={setRef(key)}
                  seat={seat}
                  name={name}
                  join={join}
                  selected={isSelected}
                  flagged={isFlagged}
                  cell={`${deck}:${seat.row}:${seat.col}`}
                  blocked={seat.blocked ?? (mode === 'view' && (state === 'booked' || state === 'held' || state === 'partly' || state === 'quota'))}
                  tabIndex={key === current ? 0 : -1}
                  onClick={onSeatClick ? () => onSeatClick(seat.label, seat) : undefined}
                  onBlockedClick={onBlockedClick ? () => onBlockedClick(seat.label, seat) : undefined}
                  onKeyDown={(e) => onKeyDown(e, key, seat)}
                  onFocus={() => focused(key)}
                />
              );
            })}
            {spots.map((c) => {
              const key = `spot:${c.row}:${c.col}`;
              const where = `${deck} deck, row ${c.row + 1}, column ${c.col + 1}`;
              return onCellClick ? (
                <button
                  key={key}
                  ref={setRef(key)}
                  type="button"
                  className="sm-spot"
                  data-cell={`${deck}:${c.row}:${c.col}`}
                  style={{ gridRow: c.row + 1, gridColumn: c.col + 1 }}
                  aria-label={`Empty place, ${where}. ${spotLabel}`}
                  tabIndex={key === current ? 0 : -1}
                  onClick={() => onCellClick(deck, c.row, c.col)}
                  onKeyDown={(e) => onKeyDown(e, key)}
                  onFocus={() => focused(key)}
                />
              ) : (
                <span key={key} className="sm-spot" style={{ gridRow: c.row + 1, gridColumn: c.col + 1 }} aria-hidden="true" />
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
