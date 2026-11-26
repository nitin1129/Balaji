'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { DECKS, type Deck as DeckName, type DeckSizes } from '@/lib/domain/layout';
import Deck, { deckCount } from './Deck';
import { onDeck, pairDoubles, type MapSeat, type SeatState } from './geometry';

/* The seat map: a bus's decks drawn the way Indian booking sites lay them out (front at the top,
   driver front right, door front left), in Bus Radio's own look. Lower and upper decks sit side by
   side when there is room and become tabs when there is not (phones). Used read-only for previews,
   with onSeatClick for choosing seats (the public map, later), and in edit mode by the layout editor.

   Props:
   - seats: each seat's place (SeatSpec) plus, on a trip, its state and a ready-made price ("₹850").
   - decks: each deck's size; a deck with 0 rows is left out (a seater bus has no upper deck).
   - mode: 'view' draws the seats; 'edit' also shows dashed spots where a seat could be added.
   - selected: labels (or, for seats that carry one, uids) drawn as chosen (filled red).
   - onSeatClick(label, seat): makes seats buttons (arrow keys move between them); booked or held
     ones stay reachable but do nothing in view mode. Required in edit mode, so every seat the
     arrow keys reach can take focus.
   - onSeatKey(event, seat): edit mode, keys other than the arrows pressed on a seat (Delete...).
   - onCellClick: edit mode only, makes the empty spots buttons; spotLabel says what they do.
   - flagged: labels drawn as part of a layout problem (edit mode).
   - ghost: the uid of a seat being moved (edit mode): its own places count as open spots.
   - legend: show the key under the map (on by default). */

export type SeatMapSeat = MapSeat;
export type { SeatState };

type CommonProps = {
  seats: MapSeat[];
  decks: DeckSizes;
  selected?: string[];
  legend?: boolean;
  className?: string;
};

export type SeatMapProps = CommonProps &
  (
    | {
        mode: 'view';
        onSeatClick?: (label: string, seat: MapSeat) => void;
        /** A seat that cannot be chosen was pressed: say why (the public map). */
        onBlockedClick?: (label: string, seat: MapSeat) => void;
        onSeatKey?: never;
        onCellClick?: never;
        spotLabel?: never;
        /** Seats to mark (the desk: a picked seat someone else just took). */
        flagged?: string[];
        ghost?: never;
      }
    | {
        mode: 'edit';
        onSeatClick: (label: string, seat: MapSeat) => void;
        onBlockedClick?: never;
        onSeatKey?: (event: React.KeyboardEvent<HTMLButtonElement>, seat: MapSeat) => void;
        onCellClick?: (deck: DeckName, row: number, col: number) => void;
        spotLabel?: string;
        flagged?: string[];
        ghost?: string;
      }
  );

/** Below this width the decks are tabs: two 4-column decks side by side need about this much. */
const SIDE_BY_SIDE = 540;

const TAB_NAME: Record<DeckName, string> = { lower: 'Lower deck', upper: 'Upper deck' };

const STATE_KEY: { state: SeatState; label: string }[] = [
  { state: 'booked', label: 'Booked' },
  { state: 'held', label: 'On hold' },
  { state: 'partly', label: 'Part booked' },
  { state: 'quota', label: 'Quota' },
];

export default function SeatMap(props: SeatMapProps) {
  const { seats, decks, mode, selected, onSeatClick, onBlockedClick, onSeatKey, onCellClick, spotLabel, flagged, ghost, legend = true, className } = props;
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const shown = DECKS.filter((d) => decks[d].rows > 0);
  const byDeck = useMemo(() => Object.fromEntries(DECKS.map((d) => [d, onDeck(seats, d)])) as Record<DeckName, MapSeat[]>, [seats]);
  const chosen = useMemo(() => new Set(selected ?? []), [selected]);
  const problems = useMemo(() => new Set(flagged ?? []), [flagged]);
  const showState = seats.some((s) => s.state !== undefined);

  const [tab, setTab] = useState<DeckName>(shown[0] ?? 'lower');
  const activeTab = shown.includes(tab) ? tab : (shown[0] ?? 'lower');
  const tabbed = shown.length > 1;

  // the look switches by CSS container query; this only decides whether the decks are announced as tabs
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < SIDE_BY_SIDE));
    ro.observe(el);
    return () => ro.disconnect();
    // the root element changes when the map goes from empty to drawn
  }, [shown.length > 0]);
  const asTabs = tabbed && narrow;

  const tabRefs = useRef(new Map<DeckName, HTMLButtonElement | null>());
  function onTabKey(event: React.KeyboardEvent<HTMLButtonElement>) {
    const i = shown.indexOf(activeTab);
    const to =
      event.key === 'ArrowRight' ? shown[(i + 1) % shown.length] : event.key === 'ArrowLeft' ? shown[(i - 1 + shown.length) % shown.length] : null;
    if (!to) return;
    event.preventDefault();
    setTab(to);
    tabRefs.current.get(to)?.focus();
  }

  if (shown.length === 0) {
    return (
      <div className={`sm sm--empty ${className ?? ''}`.trim()} ref={rootRef}>
        <p className="sm-empty">No seats yet.</p>
      </div>
    );
  }

  const kinds = {
    seat: seats.some((s) => s.kind === 'seater'),
    berth: seats.some((s) => s.kind === 'sleeper' && !s.isDouble),
    double: pairDoubles(seats).size > 0,
  };
  const states = STATE_KEY.filter((k) => seats.some((s) => s.state === k.state || (k.state === 'quota' && s.isQuota)));

  return (
    <div className={`sm ${className ?? ''}`.trim()} ref={rootRef} data-tabbed={tabbed || undefined} data-prices={seats.some((s) => s.price) || undefined}>
      {tabbed ? (
        <div className="sm-tabs" role={asTabs ? 'tablist' : undefined} aria-label={asTabs ? 'Decks' : undefined} aria-hidden={asTabs ? undefined : true}>
          {shown.map((d) => (
            <button
              key={d}
              ref={(el) => {
                tabRefs.current.set(d, el);
              }}
              type="button"
              className="sm-tab"
              id={`${id}-tab-${d}`}
              role={asTabs ? 'tab' : undefined}
              aria-selected={asTabs ? d === activeTab : undefined}
              aria-pressed={asTabs ? undefined : d === activeTab}
              aria-controls={`${id}-panel-${d}`}
              tabIndex={asTabs ? (d === activeTab ? 0 : -1) : -1}
              onClick={() => setTab(d)}
              onKeyDown={onTabKey}
            >
              {TAB_NAME[d]}{' '}
              <span className="sm-tab__count">{deckCount(byDeck[d])}</span>
            </button>
          ))}
        </div>
      ) : null}
      <div className="sm-decks">
        {shown.map((d) => (
          <Deck
            key={d}
            deck={d}
            size={decks[d]}
            seats={byDeck[d]}
            mode={mode}
            selected={chosen}
            flagged={problems}
            showState={showState}
            onSeatClick={onSeatClick}
            onBlockedClick={onBlockedClick}
            onSeatKey={onSeatKey}
            onCellClick={mode === 'edit' ? onCellClick : undefined}
            spotLabel={spotLabel}
            ghost={ghost}
            titleId={`${id}-title-${d}`}
            hidden={tabbed && d !== activeTab}
            panelProps={{ id: `${id}-panel-${d}`, ...(asTabs ? { role: 'tabpanel' } : {}) }}
          />
        ))}
      </div>
      {legend ? (
        <ul className="sm-legend" aria-label="Key">
          {kinds.seat ? (
            <li>
              <span className="sm-key sm-key--seat" aria-hidden="true" />
              Seat
            </li>
          ) : null}
          {kinds.berth ? (
            <li>
              <span className="sm-key sm-key--berth" aria-hidden="true" />
              Berth
            </li>
          ) : null}
          {kinds.double ? (
            <li>
              <span className="sm-key sm-key--double" aria-hidden="true" />
              Double berth, sold as two
            </li>
          ) : null}
          {onSeatClick && mode === 'view' ? (
            <li>
              <span className="sm-key sm-key--seat" data-state="selected" aria-hidden="true" />
              Selected
            </li>
          ) : null}
          {states.map((k) => (
            <li key={k.state}>
              <span className="sm-key sm-key--seat" data-state={k.state} aria-hidden="true" />
              {k.label}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
