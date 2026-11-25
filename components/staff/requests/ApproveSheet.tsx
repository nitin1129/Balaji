'use client';

import { useEffect, useId, useRef, useState } from 'react';
import SeatMap from '@/components/seatmap/SeatMap';
import type { MapSeat } from '@/components/seatmap/geometry';
import { AlertIcon, CheckIcon, CloseIcon } from '@/components/icons';
import { approveChoicesAction, decideRequestAction, type RequestErrors } from '@/lib/server/request-actions';
import type { ApproveChoices, RequestCard } from '@/lib/server/requests';
import Button from '../Button';
import { isGone } from './gone';

/* Approving a request: L3 is booked only where it is free, so the passenger needs a second seat for
   the rest of the way. The sheet shows the bus with only the seats free for that rest pressable, a
   seat free for all of it already picked, and one tab per piece when the rest comes in two (one
   seat may cover both). On a phone it rises from the bottom; on a wide screen it sits centred. */

const OFFLINE = 'Not saved. Check the connection and try again.';
const CLASS_WORDS = { seater: 'seat', sleeper_lower: 'lower berth', sleeper_upper: 'upper berth' } as const;

/** `label`: the seats given for the rest ('' when it was already covered); `holdExpiresAt`: the hold's new end (ISO). */
export type SheetOutcome = { ok: true; label: string; holdExpiresAt: string | null } | { ok: false; gone: string };

export default function ApproveSheet({ card, onClose, onDone }: { card: RequestCard | null; onClose: () => void; onDone: (outcome: SheetOutcome) => void }) {
  const uid = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const [choices, setChoices] = useState<ApproveChoices | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [picks, setPicks] = useState<(string | null)[]>([]);
  const [active, setActive] = useState(0);
  const [errors, setErrors] = useState<RequestErrors>({});
  const [busy, setBusy] = useState(false);
  const alertRef = useRef<HTMLDivElement>(null);

  // open and close with the card
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (card && !d.open) d.showModal();
    if (!card && d.open) d.close();
  }, [card]);

  // read the seats for the rest of the way each time it opens
  useEffect(() => {
    if (!card) return;
    let live = true;
    setChoices(null);
    setLoadError(null);
    setErrors({});
    setActive(0);
    (async () => {
      let r: Awaited<ReturnType<typeof approveChoicesAction>>;
      try {
        r = await approveChoicesAction(card.id);
      } catch {
        r = { ok: false, errors: { form: 'Could not load the seats. Check the connection and try again.' } };
      }
      if (!live) return;
      if (!r.ok) {
        setLoadError(r.errors.form ?? 'Could not load the seats.');
        return;
      }
      setChoices(r.choices);
      setPicks(r.choices.remainder.map(() => r.choices.suggest));
    })();
    return () => {
      live = false;
    };
  }, [card]);

  if (!card) return <dialog ref={ref} className="rq-sheet" aria-labelledby={`${uid}-title`} onClose={onClose} />;

  const pieces = choices?.remainder ?? card.remainder;
  const piece = pieces[active];
  const picked = picks[active] ?? null;
  // seats added while the request waited may already cover the rest: nothing to pick then
  const coveredAll = choices !== null && pieces.length === 0;
  const covered = (choices?.covered ?? card.covered ?? []).map((c) => `${c.label} for ${c.fromCity} to ${c.toCity}`).join(' and ');
  const allPicked = coveredAll || (pieces.length > 0 && pieces.every((_, i) => picks[i]));
  const labels = [...new Set(picks.filter((p): p is string => Boolean(p)))];

  const mapSeats: MapSeat[] = (choices?.seats ?? []).map((s) => {
    const ok = s.free[active] ?? false;
    return {
      label: s.label,
      kind: s.kind,
      deck: s.deck,
      row: s.row,
      col: s.col,
      isDouble: s.isDouble,
      isQuota: s.quota,
      state: ok ? 'free' : 'booked',
      blocked: !ok,
      ariaLabel: `${s.label}, ${CLASS_WORDS[s.seatClass]}, ${ok ? `free from ${piece?.fromCity} to ${piece?.toCity}` : 'not free for this part'}${picked === s.label ? ', picked' : ''}`,
    };
  });

  function choose(label: string) {
    setErrors({});
    const next = [...picks];
    next[active] = label;
    setPicks(next);
    // two pieces: go on to the next one still to pick
    const open = next.findIndex((p, i) => !p && i !== active);
    if (open >= 0) setActive(open);
  }

  async function approve() {
    if (!allPicked || busy) return;
    setBusy(true);
    setErrors({});
    let r: Awaited<ReturnType<typeof decideRequestAction>>;
    try {
      r = await decideRequestAction(card!.id, { approve: true, extra: pieces.map((p, i) => ({ label: picks[i], fromSeq: p.fromSeq, toSeq: p.toSeq })) });
    } catch {
      r = { ok: false, errors: { form: OFFLINE } };
    }
    setBusy(false);
    if (r.ok) {
      onDone({ ok: true, label: labels.join(' and '), holdExpiresAt: r.holdExpiresAt });
      return;
    }
    const message = r.errors.form ?? r.errors.seats ?? Object.values(r.errors)[0] ?? 'Not saved.';
    if (isGone(message)) {
      onDone({ ok: false, gone: message });
      return;
    }
    setErrors(r.errors);
    window.setTimeout(() => alertRef.current?.focus(), 0);
  }

  const problem = errors.seats ?? errors.form;
  const rest = pieces.map((p) => `${p.fromCity} to ${p.toCity}`).join(' and ');

  return (
    <dialog ref={ref} className="rq-sheet" aria-labelledby={`${uid}-title`} aria-describedby={`${uid}-text`} onClose={onClose}>
      <div className="rq-sheet__inner">
        <header className="rq-sheet__head">
          <div>
            <h2 className="rq-sheet__title" id={`${uid}-title`}>
              Approve {card.seatLabel} for {card.passenger.name}
            </h2>
            <p className="rq-sheet__text" id={`${uid}-text`}>
              {coveredAll
                ? `${card.seatLabel} covers ${card.free.fromCity} to ${card.free.toCity}. The rest of the way is already covered by ${covered}.`
                : `${card.seatLabel} covers ${card.free.fromCity} to ${card.free.toCity}. Pick a seat for ${rest}, at no extra fare.`}
            </p>
          </div>
          <button type="button" className="st-iconbtn rq-sheet__close" onClick={() => ref.current?.close()}>
            <CloseIcon />
            <span className="sr-only">Close</span>
          </button>
        </header>

        {pieces.length > 1 ? (
          <div className="rq-pieces" role="group" aria-label="Parts of the way">
            {pieces.map((p, i) => (
              <button key={p.fromSeq} type="button" className="rq-piece" aria-pressed={i === active} onClick={() => setActive(i)}>
                <span className="rq-piece__part">
                  {p.fromCity} to {p.toCity}
                </span>
                <span className="rq-piece__seat">{picks[i] ?? 'Pick a seat'}</span>
              </button>
            ))}
          </div>
        ) : null}

        <div className="rq-sheet__body">
          {loadError ? (
            <div className="dk-alert" role="alert">
              <AlertIcon />
              <p>{loadError}</p>
            </div>
          ) : !choices ? (
            <div className="rq-sheet__loading" aria-busy="true">
              <span className="rq-skel" />
              <span className="rq-skel rq-skel--short" />
              <span className="sr-only">Loading the seats</span>
            </div>
          ) : coveredAll ? (
            <p className="rq-sheet__none">Already covered by {covered}. Approve to keep {card.seatLabel} for its free run.</p>
          ) : mapSeats.some((s) => !s.blocked) ? (
            <SeatMap className="rq-sm" seats={mapSeats} decks={choices.decks} mode="view" selected={picked ? [picked] : []} legend={false} onSeatClick={(label) => choose(label)} />
          ) : (
            <p className="rq-sheet__none">
              No seat is free from {piece?.fromCity} to {piece?.toCity}. Decline the request instead, so the team can offer another seat.
            </p>
          )}
          {problem ? (
            <div className="dk-alert" role="alert" tabIndex={-1} ref={alertRef}>
              <AlertIcon />
              <p>{problem}</p>
            </div>
          ) : null}
        </div>

        <footer className="rq-sheet__foot">
          <p className="rq-sheet__summary">
            {coveredAll ? (
              <>No second seat needed</>
            ) : allPicked ? (
              <>
                {labels.join(' and ')} for {rest}
              </>
            ) : (
              <>Pick a seat for {piece ? `${piece.fromCity} to ${piece.toCity}` : 'the rest of the way'}</>
            )}
          </p>
          <div className="rq-sheet__actions">
            <Button variant="ghost" onClick={() => ref.current?.close()} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" icon={CheckIcon} loading={busy} disabled={!allPicked || !choices} onClick={approve}>
              {allPicked && labels.length ? `Approve with ${labels.join(' and ')}` : 'Approve'}
            </Button>
          </div>
        </footer>
      </div>
    </dialog>
  );
}
