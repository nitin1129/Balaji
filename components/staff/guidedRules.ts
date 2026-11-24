/* When a submit on a guided add page may create the record (components/staff/Guided.tsx). Pure,
   so it is tested on its own (tests/guided.test.ts).

   Continue and Create sit in the same place in the bar. A double-click on Continue at the step
   before the ticket would otherwise press Create a moment later, and the record would be made
   without anyone reading the ticket. So a submit creates only when it comes from Create itself
   (or from Enter or Ctrl+S, which have no Continue submitter), on the last step, and not within
   ARRIVAL_GRACE_MS of arriving there through Continue. */

export const ARRIVAL_GRACE_MS = 500;

export type SubmitWho = 'continue' | 'create' | 'other';

export function mayCreate({ isLast, who, arrivedAt, now }: { isLast: boolean; who: SubmitWho; arrivedAt: number | null; now: number }): boolean {
  if (!isLast || who === 'continue') return false;
  if (arrivedAt !== null && now - arrivedAt < ARRIVAL_GRACE_MS) return false;
  return true;
}

/** Which bar button sent a submit: its `data-guided` mark, or neither (Enter in a field). */
export function submitWho(submitter: Element | null | undefined): SubmitWho {
  const mark = submitter instanceof HTMLElement ? submitter.dataset.guided : undefined;
  return mark === 'continue' ? 'continue' : mark === 'create' ? 'create' : 'other';
}
