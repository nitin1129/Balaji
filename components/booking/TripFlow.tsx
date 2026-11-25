'use client';

import { useRouter } from 'next/navigation';
import { createContext, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import type { DeckSizes } from '@/lib/domain/layout';
import { inr, keepPickable, MAX_SEATS, midSentence, seatsNotice, togglePick } from '@/lib/domain/seat-pick';
import BoardingDropPicker from './BoardingDropPicker';
import PriceSummary, { totalOf, type SummaryAction } from './PriceSummary';
import SeatPicker, { type ClassFare, type SeatNotice } from './SeatPicker';
import { STEPS, tripHref, type PickerSeat, type PointOption, type Step, type TripPart } from './trip-types';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The live choice, for step 3's form (rendered on the server, so it cannot get it as props). */
export type TripChoice = { part: { tripId: number; from: number; to: number }; seats: PickerSeat[]; totalPaise: number; step: Step };
export const TripChoiceContext = createContext<TripChoice | null>(null);

/** Step 3's form, when there is one: the summary's and the dock's "Send enquiry" submit it. */
export const ENQUIRY_FORM_ID = 'bk-enq';
/** Signed out, step 3 shows this link instead: "Send enquiry" follows it (to log in and come back). */
export const ENQUIRY_LOGIN_ID = 'bk-enq-login';
export const ENQUIRY_GATE_ID = 'bk-enq-gate';

function sendEnquiry() {
  const form = document.getElementById(ENQUIRY_FORM_ID);
  if (form instanceof HTMLFormElement) form.requestSubmit();
  else if (document.getElementById(ENQUIRY_LOGIN_ID)) document.getElementById(ENQUIRY_LOGIN_ID)!.click();
  // staff: no form, so take them to the note that says why
  else document.getElementById(ENQUIRY_GATE_ID)?.focus();
}

/** The point last changed, so focus can go back to it when the page comes back for the new part. */
let lastPoint: { which: 'from' | 'to'; seq: number } | null = null;

/** What a press on a seat that cannot be picked says. */
function whyNot(seat: PickerSeat): string {
  if (seat.pick === 'quota') return `${seat.label} is kept for passengers who board on the way. Pick another seat.`;
  if (seat.pick === 'held') return `${seat.label} is on hold for someone right now. It may free up in a few minutes.`;
  return `${seat.label} is booked for your part of the trip. Pick another seat.`;
}

/**
 * The trip page's three steps, like the booking sites people know: Select seats, Boarding & drop,
 * Your details. The choice lives in the address (?from=&to=&seats=&step=), kept up to date as it
 * changes, so a sign-in on the way (Task 3's enquiry) can bring the customer straight back to it.
 * Changing the boarding or drop point asks the server for the map of the new part.
 */
export default function TripFlow({
  part,
  seats,
  decks,
  fares,
  board,
  drop,
  initialPicked,
  initialStep,
  startNotice = null,
  maxSeats = MAX_SEATS,
  details,
}: {
  part: TripPart;
  seats: PickerSeat[];
  decks: DeckSizes;
  fares: ClassFare[];
  board: PointOption[];
  drop: PointOption[];
  initialPicked: string[];
  initialStep: Step;
  /** About seats the address asked for that were not kept (taken since, or past the sixth): said once, after load. */
  startNotice?: string | null;
  /** The most seats one enquiry may ask for (Settings: enquiryMaxSeats). */
  maxSeats?: number;
  /** Step 3's content (the enquiry form comes in here). */
  details: React.ReactNode;
}) {
  const router = useRouter();
  const [picked, setPicked] = useState<string[]>(initialPicked);
  const [step, setStep] = useState<Step>(initialPicked.length ? initialStep : 'seats');
  const [notice, setNoticeNow] = useState<SeatNotice>(null);
  const again = useRef<number | null>(null);
  /** Shows a note in the live region. The same words twice are cleared first, so they are read out again. */
  function setNotice(next: SeatNotice) {
    if (again.current !== null) window.clearTimeout(again.current);
    again.current = null;
    if (next && notice && next.text === notice.text) {
      setNoticeNow(null);
      again.current = window.setTimeout(() => {
        again.current = null;
        setNoticeNow(next);
      }, 120);
      return;
    }
    setNoticeNow(next);
  }

  // a note about the address's seats goes into the live region after it is on the page, so it is heard
  useEffect(() => {
    if (startNotice) setNoticeNow({ tone: 'warn', text: startNotice });
    return () => {
      if (again.current !== null) window.clearTimeout(again.current);
    };
    // once, on arrival
  }, []);
  const [pending, startTransition] = useTransition();
  const panelTitle = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  const byLabel = useMemo(() => new Map(seats.map((s) => [s.label, s])), [seats]);
  const chosen = useMemo(() => picked.map((l) => byLabel.get(l)).filter((s): s is PickerSeat => Boolean(s)), [picked, byLabel]);
  const boardAt = board.find((o) => o.seq === part.fromSeq) ?? null;
  const dropAt = drop.find((o) => o.seq === part.toSeq) ?? null;

  // a new part came back from the server: keep the picked seats that are still free for it
  const lastSeats = useRef(seats);
  useEffect(() => {
    if (lastSeats.current === seats) return;
    lastSeats.current = seats;
    const { kept, dropped } = keepPickable(picked, seats.map((s) => ({ label: s.label, state: s.pick })));
    if (dropped.length) {
      setPicked(kept);
      setNotice({ tone: 'warn', text: seatsNotice({ taken: dropped, extra: [] })! });
      if (kept.length === 0) setStep('seats');
    }
    // only when the map itself changes, not on every pick
  }, [seats]);

  // the address follows the choice (no reload): reload, share, or sign in and come back to it
  useEffect(() => {
    const href = tripHref(part, picked, step);
    if (window.location.pathname + window.location.search !== href) window.history.replaceState(window.history.state, '', href);
  }, [part, picked, step]);

  // a step changed by the customer: take focus (and the eye) to its heading
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    const el = panelTitle.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [step]);

  // back from the server after a point change: focus the point that was chosen, where it was
  useEffect(() => {
    if (!lastPoint) return;
    const el = document.getElementById(`bk-${lastPoint.which === 'from' ? 'board' : 'drop'}-${lastPoint.seq}`);
    lastPoint = null;
    el?.focus({ preventScroll: true });
  }, [seats]);

  function go(to: Step) {
    if (to === step) return;
    moved.current = true;
    setStep(to);
  }

  function toggle(seat: PickerSeat) {
    const r = togglePick(picked, { label: seat.label, state: seat.pick }, maxSeats);
    if (r.refused === 'max') {
      setNotice({
        tone: 'warn',
        text: `That’s ${maxSeats === 1 ? '1 seat' : `${maxSeats} seats`}, the most for one enquiry. Take one off to pick ${seat.label}, or tell us about a bigger group in your details.`,
      });
      return;
    }
    if (r.refused === 'taken') {
      setNotice({ tone: 'info', text: whyNot(seat) });
      return;
    }
    setPicked(r.picked);
    const added = r.picked.length > picked.length;
    setNotice(
      added && seat.note
        ? { tone: 'info', text: `${seat.label} is ${midSentence(seat.note)}. The conductor decides on it, and we pass your request on.` }
        : null,
    );
    if (r.picked.length === 0) setStep('seats');
  }

  function remove(seat: PickerSeat) {
    const next = picked.filter((l) => l !== seat.label);
    setPicked(next);
    if (next.length === 0) setStep('seats');
    setNotice(null);
  }

  function changePoint(which: 'from' | 'to', seq: number) {
    if (pending) return;
    const next = which === 'from' ? { ...part, fromSeq: seq } : { ...part, toSeq: seq };
    if (next.fromSeq >= next.toSeq) return;
    setNotice(null);
    lastPoint = { which, seq };
    startTransition(() => router.replace(tripHref(next, picked, 'points'), { scroll: false }));
  }

  const total = totalOf(chosen);
  const action: SummaryAction =
    step === 'seats'
      ? {
          label: 'Continue to boarding & drop',
          disabled: chosen.length === 0,
          hint: chosen.length === 0 ? 'Pick at least one seat first.' : undefined,
          onClick: () => {
            if (chosen.length === 0) {
              setNotice({ tone: 'info', text: 'Pick at least one seat on the map first.' });
              return;
            }
            go('points');
          },
        }
      : step === 'points'
        ? { label: 'Continue to your details', disabled: pending, onClick: () => (pending ? undefined : go('details')) }
        : { label: 'Send enquiry', onClick: sendEnquiry };
  const choice = useMemo<TripChoice>(
    () => ({ part: { tripId: part.tripId, from: part.fromSeq, to: part.toSeq }, seats: chosen, totalPaise: total.paise, step }),
    [part.tripId, part.fromSeq, part.toSeq, chosen, total.paise, step],
  );
  const reach = (s: Step) => s === 'seats' || chosen.length > 0;
  const current = STEPS.findIndex((s) => s.id === step);

  return (
    <div className="bk-tf" data-step={step}>
      <div className="bk-tf__main">
        <nav className="bk-stepper" aria-label="Steps">
          <ol>
            {STEPS.map((s, i) => (
              <li key={s.id} className="bk-stepper__item" data-done={i < current || undefined}>
                <button
                  type="button"
                  className="bk-stepper__btn"
                  aria-current={s.id === step ? 'step' : undefined}
                  aria-disabled={!reach(s.id) || undefined}
                  onClick={() => (reach(s.id) ? go(s.id) : setNotice({ tone: 'info', text: 'Pick at least one seat on the map first.' }))}
                >
                  <span className="bk-stepper__n" aria-hidden="true">
                    {i + 1}
                  </span>
                  <span className="bk-stepper__t">{s.title}</span>
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <section className="bk-tf__panel" aria-labelledby="bk-tf-title">
          <h2 className="bk-tf__title" id="bk-tf-title" tabIndex={-1} ref={panelTitle}>
            {step === 'seats' ? 'Select seats' : step === 'points' ? 'Boarding & drop' : 'Your details'}
          </h2>
          {step === 'seats' ? (
            <SeatPicker seats={seats} decks={decks} picked={picked} fares={fares} maxSeats={maxSeats} notice={notice} onToggle={toggle} onBlocked={(s) => setNotice({ tone: 'info', text: whyNot(s) })} />
          ) : step === 'points' ? (
            <>
              <BoardingDropPicker board={board} drop={drop} fromSeq={part.fromSeq} toSeq={part.toSeq} pending={pending} onChange={changePoint} />
              <p className={`bk-sp__note${notice ? ` bk-sp__note--${notice.tone}` : ''}`} role="status" aria-live="polite">
                {pending ? 'Checking the seats for your new stop…' : (notice?.text ?? null)}
              </p>
            </>
          ) : (
            <TripChoiceContext.Provider value={choice}>{details}</TripChoiceContext.Provider>
          )}
        </section>
      </div>

      <aside className="bk-tf__side" aria-label="Your trip so far">
        <PriceSummary seats={chosen} board={boardAt} drop={dropAt} surchargeNote={part.surchargeNote} action={action} onRemove={remove} />
      </aside>

      {/* phones: the choice and the next step stay in reach at the bottom */}
      {chosen.length ? (
        <div className="bk-tdock" role="region" aria-label="Your seats">
          <div className="bk-tdock__in">
            <p className="bk-tdock__sum">
              <span className="bk-tdock__total">{inr(total.paise)}</span>
              <span className="bk-tdock__seats">
                {plural(chosen.length, 'seat')}: {chosen.map((s) => s.label).join(', ')}
              </span>
            </p>
            {action ? (
              <button type="button" className="bk-btn bk-tdock__go" onClick={action.onClick} aria-disabled={action.disabled || undefined}>
                {step === 'details' ? 'Send enquiry' : 'Continue'}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
