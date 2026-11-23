'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState, useTransition } from 'react';
import SeatMap from '@/components/seatmap/SeatMap';
import { aisleColumns, pairDoubles, rowNumber, type MapSeat } from '@/components/seatmap/geometry';
import {
  DECKS,
  MAX_ROWS,
  cleanLabel,
  labelProblem,
  nextFreeLabel,
  seatHeight,
  seatSummary,
  validateLayout,
  type BusType,
  type Deck,
  type DeckSizes,
  type SeatKind,
} from '@/lib/domain/layout';
import { saveLayoutAction } from '@/lib/server/bus-actions';
import type { BusSeat } from '@/lib/server/buses';
import Button from '../Button';
import { Segmented, Switch } from '../Field';
import { toast } from '../Toast';
import { useFormGuard } from '../formGuard';

/* The bus page's layout editor and its seat inspector. Choose what to add (seat, berth or double
   berth) and press an empty place; press a seat to rename it, hold it as quota, move it or remove it;
   Rows +/- per deck. Nothing is stored until Save; the server checks everything again and refuses
   to remove a seat with bookings or move it to the other deck. A failed save keeps every edit.
   A saved layout that breaks the rules (a migrated berth overlapping another) opens with its
   problems listed and the seats concerned ringed, so it can be repaired here.

   `aside` is the rest of the page's right column (details, photos, delete): the inspector sits on
   top of it on wide screens, and on phones it follows the map and stays in view while a seat is
   chosen. */

type EditorSeat = MapSeat & {
  uid: string;
  id?: number;
  isQuota: boolean;
  isDouble: boolean;
  hasBookings: boolean;
};

type AddKind = 'seat' | 'berth' | 'double';

const SAVE_FAILED = 'Not saved. Check the connection and try again.';
const DECK_NAME: Record<Deck, string> = { lower: 'Lower deck', upper: 'Upper deck' };

let fresh = 0;

/** Saved seats as the editor holds them; a seat that was on screen keeps its uid (focus and selection stay put). */
function fromSaved(saved: BusSeat[], before: EditorSeat[] = []): EditorSeat[] {
  return saved.map((s) => {
    const same = before.find((b) => (b.id !== undefined && b.id === s.id) || b.label === s.label);
    return { ...s, uid: same?.uid ?? `id${s.id}` };
  });
}

/** What is compared to tell whether there is anything to save. */
const fingerprint = (seats: EditorSeat[]) =>
  JSON.stringify(
    seats
      .map((s) => [s.id ?? s.uid, s.label, s.kind, s.deck, s.row, s.col, s.isQuota, s.isDouble])
      .sort((a, b) => String(a[3]).localeCompare(String(b[3])) || Number(a[4]) - Number(b[4]) || Number(a[5]) - Number(b[5])),
  );

/** The decks the editor starts with: as the seats need them; a deck with nothing on it starts the usual size. */
function startDecks(saved: DeckSizes, busType: BusType): DeckSizes {
  return {
    lower: saved.lower.rows > 0 ? { ...saved.lower } : busType === 'seater' ? { rows: 10, cols: 5 } : { rows: 12, cols: 4 },
    upper: saved.upper.rows > 0 || busType === 'seater' ? { ...saved.upper } : { rows: 12, cols: 4 },
  };
}

/** Labels of the seats that are part of a problem: a repeated label, an overlap, off the deck, a seat upstairs. */
function troubled(seats: EditorSeat[], decks: DeckSizes): string[] {
  const out = new Set<string>();
  const labels = new Map<string, number>();
  for (const s of seats) labels.set(s.label, (labels.get(s.label) ?? 0) + 1);
  const cells = new Map<string, EditorSeat>();
  for (const s of seats) {
    if ((labels.get(s.label) ?? 0) > 1 || labelProblem(s.label)) out.add(s.label);
    if (s.kind === 'seater' && s.deck !== 'lower') out.add(s.label);
    if (s.row + seatHeight(s) > decks[s.deck].rows || s.col >= decks[s.deck].cols) out.add(s.label);
    for (let r = s.row; r < s.row + seatHeight(s); r++) {
      const key = `${s.deck}:${r}:${s.col}`;
      const other = cells.get(key);
      if (other && other !== s) {
        out.add(s.label);
        out.add(other.label);
      } else cells.set(key, s);
    }
  }
  return [...out];
}

function localProblems(seats: EditorSeat[], decks: DeckSizes): string[] {
  const out: string[] = [];
  for (const s of seats) {
    const p = labelProblem(s.label);
    if (p && !out.includes(p)) out.push(p);
  }
  return [...out, ...validateLayout(seats, decks)];
}

const isFree = (seats: EditorSeat[], deck: Deck, row: number, col: number, except?: string) =>
  !seats.some((s) => s.uid !== except && s.deck === deck && s.col === col && row >= s.row && row < s.row + seatHeight(s));

export default function LayoutEditor({
  busId,
  busType,
  initialSeats,
  initialDecks,
  aside,
}: {
  busId: number;
  busType: BusType;
  initialSeats: BusSeat[];
  initialDecks: DeckSizes;
  aside?: React.ReactNode;
}) {
  const router = useRouter();
  const ids = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const problemsRef = useRef<HTMLDivElement>(null);
  const [seats, setSeats] = useState<EditorSeat[]>(() => fromSaved(initialSeats));
  const [decks, setDecks] = useState<DeckSizes>(() => startDecks(initialDecks, busType));
  const [saved, setSaved] = useState(() => ({ seats: fromSaved(initialSeats), print: fingerprint(fromSaved(initialSeats)) }));
  const [addKind, setAddKind] = useState<AddKind>(busType === 'seater' ? 'seat' : 'berth');
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [movingUid, setMovingUid] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; at: 'map' | 'inspector' } | null>(null);
  const [serverProblems, setServerProblems] = useState<string[]>([]);
  const [pending, startTransition] = useTransition();

  const dirty = fingerprint(seats) !== saved.print;
  const problems = useMemo(() => localProblems(seats, decks), [seats, decks]);
  const flagged = useMemo(() => troubled(seats, decks), [seats, decks]);
  const shownProblems = problems.length ? problems : serverProblems;
  const selected = seats.find((s) => s.uid === selectedUid) ?? null;
  const moving = seats.find((s) => s.uid === movingUid) ?? null;
  const partners = useMemo(() => pairDoubles(seats), [seats]);
  const shownDecks = DECKS.filter((d) => decks[d].rows > 0);

  // leaving with unsaved changes asks first (in-app links too); Ctrl+S in the editor saves
  const editorRef = useRef<HTMLElement>(null);
  useFormGuard({ dirty, root: editorRef, submit: () => save() });

  // after a change made from the inspector, put focus back on that place in the map
  const focusAfter = useRef<string | null>(null);
  useEffect(() => {
    const cell = focusAfter.current;
    if (!cell) return;
    focusAfter.current = null;
    rootRef.current?.querySelector<HTMLElement>(`[data-cell="${cell}"]`)?.focus({ preventScroll: true });
  });

  // after a failed save, the list of problems takes focus once it is drawn
  const focusProblems = useRef(false);
  useEffect(() => {
    if (!focusProblems.current || !serverProblems.length) return;
    focusProblems.current = false;
    problemsRef.current?.focus();
  }, [serverProblems]);

  function change(next: EditorSeat[]) {
    setSeats(next);
    setServerProblems([]);
  }

  /** Say what the last press did, or why it did nothing, next to where it was pressed. */
  function say(message: string | null, at: 'map' | 'inspector' = 'map') {
    setNotice(message ? { text: message, at } : null);
  }

  /** A double berth's other half, when the two still sit side by side. */
  const partnerOf = (seat: EditorSeat) => {
    const join = partners.get(seat.label);
    return join ? seats.find((s) => s.label === join.partner && s.deck === seat.deck) : undefined;
  };

  function addAt(deck: Deck, row: number, col: number) {
    if (moving) return moveTo(moving, deck, row, col);
    const size = decks[deck];
    if (addKind === 'seat') {
      if (deck !== 'lower') return say('Seats go on the lower deck only. Choose Berth or Double berth to add here.');
      const seat: EditorSeat = {
        uid: `new${++fresh}`,
        label: nextFreeLabel(seats, 'seater', deck),
        kind: 'seater',
        deck,
        row,
        col,
        isQuota: false,
        isDouble: false,
        hasBookings: false,
      };
      change([...seats, seat]);
      setSelectedUid(seat.uid);
      return say(`${seat.label} added. Press Save to keep it.`);
    }
    const fits = (c: number) =>
      c >= 0 && c < size.cols && row + 1 < size.rows && isFree(seats, deck, row, c) && isFree(seats, deck, row + 1, c);
    if (addKind === 'berth') {
      if (!fits(col)) return say('A berth is two rows long. Choose a place with room behind it, or add a row.');
      const seat: EditorSeat = {
        uid: `new${++fresh}`,
        label: nextFreeLabel(seats, 'sleeper', deck),
        kind: 'sleeper',
        deck,
        row,
        col,
        isQuota: false,
        isDouble: false,
        hasBookings: false,
      };
      change([...seats, seat]);
      setSelectedUid(seat.uid);
      return say(`${seat.label} added. Press Save to keep it.`);
    }
    // a double berth: two halves side by side, here and to the right, or to the left
    const aisles = aisleColumns(
      seats.filter((s) => s.deck === deck),
      size,
    );
    const pair = [col, col - 1].find((c) => fits(c) && fits(c + 1) && !aisles.includes(c) && !aisles.includes(c + 1));
    if (pair === undefined) return say('A double berth needs two places side by side, each two rows long.');
    const first: EditorSeat = {
      uid: `new${++fresh}`,
      label: nextFreeLabel(seats, 'sleeper', deck),
      kind: 'sleeper',
      deck,
      row,
      col: pair,
      isQuota: false,
      isDouble: true,
      hasBookings: false,
    };
    const second: EditorSeat = { ...first, uid: `new${++fresh}`, label: nextFreeLabel([...seats, first], 'sleeper', deck), col: pair + 1 };
    change([...seats, first, second]);
    setSelectedUid(pair === col ? first.uid : second.uid);
    say(`Double berth ${first.label} and ${second.label} added. Press Save to keep it.`);
  }

  function moveTo(seat: EditorSeat, deck: Deck, row: number, col: number) {
    if (seat.kind === 'seater' && deck !== 'lower') return say('Seats go on the lower deck only. Choose a place on the lower deck.');
    if (seat.hasBookings && deck !== seat.deck) return say(`${seat.label} has bookings, so it can't move to the other deck`);
    const h = seatHeight(seat);
    if (row + h > decks[deck].rows || !isFree(seats, deck, row, col, seat.uid) || (h === 2 && !isFree(seats, deck, row + 1, col, seat.uid))) {
      return say('A berth is two rows long. Choose a place with room behind it.');
    }
    // a half of a double berth moved away from its other half: both become single berths
    const partner = partnerOf(seat);
    change(
      seats.map((s) =>
        s.uid === seat.uid ? { ...s, deck, row, col, isDouble: false } : partner && s.uid === partner.uid ? { ...s, isDouble: false } : s,
      ),
    );
    setMovingUid(null);
    say(`${seat.label} moved. Press Save to keep it.`);
  }

  function update(uid: string, patch: Partial<EditorSeat>) {
    change(seats.map((s) => (s.uid === uid ? { ...s, ...patch } : s)));
  }

  function remove(seat: EditorSeat, from: 'map' | 'inspector') {
    if (seat.hasBookings) return say(`${seat.label} has bookings, so it can't be removed`, from === 'inspector' ? 'inspector' : 'map');
    const partner = partnerOf(seat);
    change(seats.filter((s) => s.uid !== seat.uid).map((s) => (partner && s.uid === partner.uid ? { ...s, isDouble: false } : s)));
    setSelectedUid(null);
    setMovingUid(null);
    say(`${seat.label} removed. Press Save to keep the change.`);
    // from the map, the deck keeps focus on the place by itself; from the inspector, send it back there
    if (from === 'inspector') focusAfter.current = `${seat.deck}:${seat.row}:${seat.col}`;
  }

  function choose(_label: string, seat: MapSeat) {
    const uid = (seat as EditorSeat).uid;
    if (movingUid) {
      setMovingUid(null);
      say(null);
    }
    setSelectedUid(uid === selectedUid ? null : uid);
    if (notice?.at === 'inspector') say(null);
  }

  function onSeatKey(event: React.KeyboardEvent<HTMLButtonElement>, seat: MapSeat) {
    const s = seat as EditorSeat;
    if ((event.key === 'Delete' || event.key === 'Backspace') && s.uid === selectedUid) {
      event.preventDefault();
      remove(s, 'map');
    }
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Escape') return;
    // only in the editor and the inspector, not in the details form or photos beside them
    if (!(event.target as HTMLElement).closest('.bp-editor, .bp-inspector')) return;
    if (movingUid) {
      setMovingUid(null);
      say('Move cancelled.');
    } else if (selectedUid) setSelectedUid(null);
    else return;
    event.stopPropagation();
  }

  function startMove() {
    if (!selected) return;
    if (movingUid) {
      setMovingUid(null);
      return say('Move cancelled.');
    }
    setMovingUid(selected.uid);
    say(`Choose an empty place for ${selected.label}. Press Escape to cancel.`);
  }

  // rows: a deck that takes seats steps one row at a time; a berth deck one berth row (two rows)
  const takesSeats = (deck: Deck) => deck === 'lower' && (busType !== 'sleeper' || seats.some((s) => s.deck === 'lower' && s.kind === 'seater'));
  // the latest sizes, so two quick presses add two rows rather than one
  const decksNow = useRef(decks);
  decksNow.current = decks;
  function resize(deck: Deck, by: 1 | -1) {
    const step = takesSeats(deck) ? 1 : 2;
    const rows = decksNow.current[deck].rows + by * step;
    if (rows > MAX_ROWS || rows < step) return;
    const used = Math.max(0, ...seats.filter((s) => s.deck === deck).map((s) => s.row + seatHeight(s)));
    if (rows < used) {
      return say(`The last row of the ${deck} deck has seats. Move or remove them first.`);
    }
    decksNow.current = { ...decksNow.current, [deck]: { ...decksNow.current[deck], rows } };
    setDecks(decksNow.current);
    say(null);
  }

  function discard() {
    setSeats(saved.seats);
    setDecks(startDecks(initialDecks, busType));
    setSelectedUid(null);
    setMovingUid(null);
    setServerProblems([]);
    say('Changes discarded.');
  }

  function save() {
    if (pending || !dirty) return;
    if (problems.length) {
      problemsRef.current?.focus();
      return;
    }
    setMovingUid(null);
    startTransition(async () => {
      let result: Awaited<ReturnType<typeof saveLayoutAction>> | undefined;
      try {
        result = await saveLayoutAction(
          busId,
          seats.map(({ id, label, kind, deck, row, col, isQuota, isDouble }) => ({ id, label, kind, deck, row, col, isQuota, isDouble })),
          decks,
        );
      } catch {
        result = undefined;
      }
      if (!result) {
        // the request never came back (connection, server): keep every edit on screen
        setServerProblems([SAVE_FAILED]);
        toast('Layout not saved. Your changes are still here.', 'error');
        focusProblems.current = true;
        return;
      }
      if (!result.ok) {
        setServerProblems(result.problems);
        toast('Layout not saved. Your changes are still here.', 'error');
        focusProblems.current = true;
        return;
      }
      const next = fromSaved(result.seats, seats);
      setSeats(next);
      setSaved({ seats: next, print: fingerprint(next) });
      setSelectedUid((uid) => (uid && next.some((s) => s.uid === uid) ? uid : null));
      setServerProblems([]);
      say(null);
      toast('Layout saved');
      router.refresh();
    });
  }

  const what = (s: { kind: SeatKind }) => (s.kind === 'sleeper' ? 'berth' : 'seat');
  const selectedPartner = selected ? partnerOf(selected) : undefined;
  const labelError = selected
    ? (labelProblem(selected.label) ??
      (seats.some((s) => s.uid !== selected.uid && s.label === selected.label) ? `Another seat is already ${selected.label}` : null))
    : null;

  return (
    <div className="bp-cols" ref={rootRef} onKeyDown={onKeyDown}>
      <section className="st-panel bp-editor" aria-labelledby={`${ids}-h`} id="bp-layout" ref={editorRef}>
        <div className="st-panel__head">
          <h2 className="st-panel__title" id={`${ids}-h`}>
            Seat layout
          </h2>
          <p className="st-panel__meta">{seatSummary(seats)}</p>
        </div>
        <div className="st-panel__body bp-editor__body">
          <div className="bp-tools">
            <Segmented<AddKind>
              name={`${ids}-add`}
              legend="Add"
              value={addKind}
              options={[
                { value: 'seat', label: 'Seat' },
                { value: 'berth', label: 'Berth' },
                { value: 'double', label: 'Double berth' },
              ]}
              onChange={(v) => {
                setAddKind(v);
                say(null);
              }}
            />
            <p className="bp-hint">
              {moving ? 'Press an empty place to move the seat there.' : `Press an empty place to add a ${addKind === 'double' ? 'double berth' : addKind}.`}
            </p>
          </div>

          <p className="bp-notice" role="status" aria-live="polite">
            {notice?.at === 'map' ? notice.text : null}
          </p>

          {shownProblems.length ? (
            <div className="st-callout st-callout--danger bp-problems" ref={problemsRef} tabIndex={-1} role="alert">
              {shownProblems[0] === SAVE_FAILED && shownProblems.length === 1 ? (
                <p className="bp-problems__title">{SAVE_FAILED}</p>
              ) : (
                <>
                  <p className="bp-problems__title">{shownProblems.length === 1 ? 'Fix this to save' : `Fix these ${shownProblems.length} things to save`}</p>
                  <ul className="bp-problems__list">
                    {shownProblems.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          ) : null}

          <SeatMap
            seats={seats}
            decks={decks}
            mode="edit"
            selected={selectedUid ? [selectedUid] : []}
            flagged={flagged}
            onSeatClick={choose}
            onSeatKey={onSeatKey}
            onCellClick={addAt}
            spotLabel={moving ? `Move ${moving.label} here` : `Add a ${addKind === 'double' ? 'double berth' : addKind} here`}
            className={moving ? 'is-moving' : undefined}
            ghost={moving?.uid}
          />

          <div className="bp-rows">
            {shownDecks.map((d) => {
              const step = takesSeats(d) ? 1 : 2;
              const rows = decks[d].rows;
              const shown = step === 2 ? Math.ceil(rows / 2) : rows;
              const unit = step === 2 ? (shown === 1 ? 'berth row' : 'berth rows') : shown === 1 ? 'row' : 'rows';
              return (
                <div className="bp-rows__deck" role="group" aria-label={`${DECK_NAME[d]} rows`} key={d}>
                  <span className="bp-rows__name">{DECK_NAME[d]}</span>
                  <div className="bx-stepper">
                    <button
                      type="button"
                      className="bx-stepper__btn"
                      onClick={() => resize(d, -1)}
                      disabled={rows <= step}
                      aria-label={`One ${step === 2 ? 'berth row' : 'row'} fewer on the ${d} deck`}
                    >
                      <span aria-hidden="true">−</span>
                    </button>
                    <output className="bp-rows__value" aria-live="polite">
                      {shown} {unit}
                    </output>
                    <button
                      type="button"
                      className="bx-stepper__btn"
                      onClick={() => resize(d, 1)}
                      disabled={rows + step > MAX_ROWS}
                      aria-label={`One ${step === 2 ? 'berth row' : 'row'} more on the ${d} deck`}
                    >
                      <span aria-hidden="true">+</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

        </div>
        <div className="bp-savebar" data-dirty={dirty || pending || undefined}>
          <p className="bp-savebar__state" data-dirty={dirty || undefined}>
            {pending ? 'Saving' : dirty ? 'Unsaved changes' : 'All changes saved'}
          </p>
          {dirty && !pending ? (
            <Button variant="ghost" onClick={discard}>
              Discard
            </Button>
          ) : null}
          <Button variant="primary" onClick={save} loading={pending} disabled={!dirty || problems.length > 0}>
            {pending ? 'Saving' : 'Save layout'}
          </Button>
        </div>
      </section>

      <div className="bp-side">
        <section className="st-panel bp-inspector" data-open={selected ? true : undefined} aria-labelledby={`${ids}-ins`}>
          <div className="st-panel__head">
            <h2 className="st-panel__title" id={`${ids}-ins`}>
              {selected ? `${selected.kind === 'sleeper' ? 'Berth' : 'Seat'} ${selected.label || ''}` : 'Seat'}
            </h2>
            {selected ? (
              <button type="button" className="bp-done" onClick={() => setSelectedUid(null)}>
                Done
              </button>
            ) : null}
          </div>
          <div className="st-panel__body bp-inspector__body">
            {selected ? (
              <>
                <p className="bp-where">
                  {DECK_NAME[selected.deck]}, row {rowNumber(selected)}
                  {selectedPartner ? `, double berth with ${selectedPartner.label}` : ''}
                </p>
                {selected.hasBookings ? (
                  <p className="bp-booked">Has bookings: it can be renamed or moved on this deck, not removed.</p>
                ) : null}
                <div className="bp-inspector__fields">
                <div className="st-field" data-invalid={labelError ? true : undefined}>
                  <label className="st-field__label" htmlFor={`${ids}-label`}>
                    Label
                  </label>
                  <input
                    id={`${ids}-label`}
                    className="st-input st-input--short"
                    value={selected.label}
                    maxLength={8}
                    autoCapitalize="characters"
                    autoComplete="off"
                    spellCheck={false}
                    aria-invalid={labelError ? true : undefined}
                    aria-describedby={labelError ? `${ids}-label-error` : `${ids}-label-hint`}
                    onChange={(e) => update(selected.uid, { label: cleanLabel(e.target.value) })}
                  />
                  {labelError ? (
                    <p className="st-field__error" id={`${ids}-label-error`}>
                      {labelError}
                    </p>
                  ) : (
                    <p className="st-field__hint" id={`${ids}-label-hint`}>
                      Up to 8 letters, digits or -. Shown on tickets.
                    </p>
                  )}
                </div>
                <Switch
                  id={`${ids}-quota`}
                  label={`Quota ${what(selected)}`}
                  hint="Held back for the conductor to sell on the road."
                  checked={selected.isQuota}
                  onChange={(on) => update(selected.uid, { isQuota: on })}
                />
                </div>
                <p className="bp-notice" role="status" aria-live="polite">
                  {notice?.at === 'inspector' ? notice.text : null}
                </p>
                <div className="bp-inspector__actions">
                  <Button variant="secondary" onClick={startMove} aria-pressed={movingUid === selected.uid}>
                    {movingUid === selected.uid ? 'Cancel move' : 'Move'}
                  </Button>
                  <Button
                    variant="danger"
                    onClick={() => remove(selected, 'inspector')}
                    // still pressable, so it can say why it does nothing
                    aria-disabled={selected.hasBookings || undefined}
                  >
                    Remove {selected.label || what(selected)}
                  </Button>
                </div>
              </>
            ) : (
              <>
                <p className="bp-inspector__empty">
                  Choose a seat or berth on the map to rename it, hold it as quota, move it or remove it.
                </p>
                <p className="bp-keys">
                  On a keyboard: arrow keys move around a deck, Enter chooses, Delete removes the chosen seat, Escape lets go.
                </p>
              </>
            )}
          </div>
        </section>
        {aside}
      </div>
    </div>
  );
}
