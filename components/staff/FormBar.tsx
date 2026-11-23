'use client';

import { CheckIcon } from '@/components/icons';
import { useSaveKeyLabel } from './formGuard';

/* The action bar at the foot of a form: it stays at the bottom of the screen while the form is
   longer than the screen, so Save is always in reach. On the left it says how the form stands
   (saving, saved, unsaved changes, or what is still needed), with the Ctrl+S hint on a keyboard
   computer; on the right Cancel and the primary action (passed as children, primary last). */

export type BarState = 'idle' | 'dirty' | 'saving' | 'saved';

export default function FormBar({
  state,
  idle,
  float = 'always',
  flag,
  children,
}: {
  state: BarState;
  /** 'need': the idle line says what is missing after a Continue pressed too early (amber). */
  flag?: 'need';
  /** 'dirty' (edit forms): it rests at the form's foot and only follows the screen while there is something to save. */
  float?: 'always' | 'dirty' | 'never';
  /** What it says when nothing has changed yet, like "All changes saved" or "Fill in the details". */
  idle: string;
  children: React.ReactNode;
}) {
  const keys = useSaveKeyLabel();
  return (
    <div className="fp-bar" data-state={state} data-float={float} data-flag={flag}>
      <p className="fp-bar__state" role="status">
        {state === 'saving' ? (
          <>
            <span className="st-btn__spinner" aria-hidden="true" />
            <span className="fp-bar__words">Saving</span>
          </>
        ) : state === 'saved' ? (
          <>
            <CheckIcon />
            <span className="fp-bar__words">Saved</span>
          </>
        ) : state === 'dirty' ? (
          <>
            <span className="fp-bar__dot" aria-hidden="true" />
            <span className="fp-bar__words">Unsaved changes</span>
          </>
        ) : (
          <span className="fp-bar__words">{idle}</span>
        )}
      </p>
      {keys && state === 'dirty' ? (
        <span className="fp-bar__keys" aria-hidden="true">
          <kbd>{keys}</kbd> to save
        </span>
      ) : null}
      <div className="fp-bar__actions">{children}</div>
    </div>
  );
}

/** How a form's bar stands, from its own flags. */
export function barState({ pending, saved, dirty }: { pending: boolean; saved: boolean; dirty: boolean }): BarState {
  if (pending) return 'saving';
  if (dirty) return 'dirty';
  if (saved) return 'saved';
  return 'idle';
}
