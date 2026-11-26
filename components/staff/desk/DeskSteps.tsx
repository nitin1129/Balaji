import { CheckIcon } from '@/components/icons';

/* Where a booking is on the desk, the same five steps for everyone: pick seats on the map, fill in
   the passengers and the contact, hold the seats (the timer runs), take the payment, confirm (the
   ticket is issued). Steps before the current one are done; nothing here is a button, it only says
   where you are. */

export const DESK_STEPS = ['Seats', 'Passengers', 'Hold', 'Payment', 'Confirm'] as const;
/** 1 to 5, or 6 once the ticket is issued (every step done). */
export type DeskStep = 1 | 2 | 3 | 4 | 5 | 6;

/** `upTo` 3: a desk that stops at the hold (the payment is taken elsewhere) shows only its own steps. */
export default function DeskSteps({ step, upTo = 5 }: { step: DeskStep; upTo?: 3 | 5 }) {
  const steps = DESK_STEPS.slice(0, upTo);
  const current = Math.min(step, steps.length);
  return (
    <ol
      className="dk-steps"
      style={{ '--dk-steps-n': steps.length } as React.CSSProperties}
      aria-label={step > steps.length ? 'Booking steps, all done' : `Booking steps, step ${current} of ${steps.length}`}
    >
      {steps.map((name, i) => {
        const n = i + 1;
        const state = n < step ? 'done' : n === step ? 'now' : 'next';
        return (
          <li key={name} className="dk-step" data-state={state} aria-current={state === 'now' ? 'step' : undefined}>
            <span className="dk-step__mark" aria-hidden="true">
              {state === 'done' ? <CheckIcon /> : n}
            </span>
            <span className="dk-step__name">
              {name}
              {state === 'done' ? <span className="sr-only">, done</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
