'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { deleteBusAction, type DeleteBusResult } from '@/lib/server/bus-actions';
import Button from '../Button';
import { toast } from '../Toast';

/* The danger zone at the foot of the bus page. Two steps, no pop-up: the first press asks right
   here, the second deletes. Only a bus that never ran can go; the server refuses one with trips,
   a schedule, a conductor or a surcharge and says why. */

export default function DeleteBus({ busId, code }: { busId: number; code: string }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const askRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLDivElement>(null);

  // after the question opens or closes, focus goes to its safe choice, or back to the first button
  const moveFocus = useRef(false);
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    if (asking) confirmRef.current?.querySelector<HTMLElement>('[data-keep]')?.focus();
    else askRef.current?.focus();
  }, [asking, error]);

  function ask(open: boolean) {
    moveFocus.current = true;
    setAsking(open);
  }

  async function confirm() {
    if (pending) return;
    setPending(true);
    setError(null);
    let result: DeleteBusResult | undefined;
    try {
      result = await deleteBusAction(busId);
    } catch {
      result = { ok: false, error: 'Not deleted. Check the connection and try again.' };
    }
    if (!result) return;
    if (!result.ok) {
      setPending(false);
      setError(result.error);
      ask(false);
      return;
    }
    toast(`${result.code} deleted`);
    router.push('/admin/buses');
  }

  return (
    <section className="st-panel bp-danger" aria-labelledby="bp-h-danger">
      <div className="st-panel__head">
        <h2 className="st-panel__title" id="bp-h-danger">
          Delete bus
        </h2>
      </div>
      <div className="st-panel__body bp-danger__body">
        <p className="bp-danger__text">
          Only a bus that never ran can be deleted. A bus with trips stays: switch off In service instead.
        </p>
        {error ? (
          <p className="st-callout st-callout--danger" role="alert">
            {error}
          </p>
        ) : null}
        {asking ? (
          <div
            className="bp-confirm"
            role="group"
            aria-labelledby="bp-confirm-q"
            ref={confirmRef}
            onKeyDown={(e) => {
              if (e.key !== 'Escape' || pending) return;
              ask(false);
            }}
          >
            <p id="bp-confirm-q" className="bp-confirm__q">
              Delete {code} with its seats and photos? This can&apos;t be undone.
            </p>
            <div className="bp-confirm__row">
              <Button variant="danger" className="st-btn--danger-solid" onClick={confirm} loading={pending}>
                {pending ? 'Deleting' : `Delete ${code}`}
              </Button>
              <Button
                data-keep
                variant="ghost"
                onClick={() => ask(false)}
                disabled={pending}
              >
                Keep it
              </Button>
            </div>
          </div>
        ) : (
          <button
            ref={askRef}
            type="button"
            className="st-btn st-btn--danger st-btn--md"
            onClick={() => {
              setError(null);
              // the safe choice takes focus, so a stray Enter keeps the bus
              ask(true);
            }}
          >
            <span className="st-btn__label">Delete {code}</span>
          </button>
        )}
      </div>
    </section>
  );
}
