'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertIcon, CheckIcon, CloseIcon, InfoIcon } from '@/components/icons';

/* Short confirmations after an action ("Bus saved"), and failures that are not tied to a field.
   Call toast() from any client component; the one <Toaster /> in the staff shell shows them.
   Successes and notes leave on their own after 5 s (paused while hovered or focused); errors stay
   until dismissed. Announced politely, errors assertively. */

export type ToastTone = 'success' | 'error' | 'info';
type ToastItem = { id: number; message: string; tone: ToastTone };

const EVENT = 'staff:toast';
const STAY_MS = 5000;
let nextId = 1;

/** Show a toast in the staff shell. */
export function toast(message: string, tone: ToastTone = 'success'): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<ToastItem>(EVENT, { detail: { id: nextId++, message, tone } }));
}

const ICON = { success: CheckIcon, error: AlertIcon, info: InfoIcon } as const;

function ToastCard({ item, onDone }: { item: ToastItem; onDone: (id: number) => void }) {
  const [paused, setPaused] = useState(false);
  const left = useRef(STAY_MS);
  const IconEl = ICON[item.tone];

  useEffect(() => {
    if (item.tone === 'error' || paused) return;
    const started = Date.now();
    const timer = window.setTimeout(() => onDone(item.id), left.current);
    return () => {
      window.clearTimeout(timer);
      left.current = Math.max(1000, left.current - (Date.now() - started));
    };
  }, [item, paused, onDone]);

  return (
    <li
      className={`st-toast st-toast--${item.tone}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <span className="st-toast__icon">
        <IconEl />
      </span>
      <p className="st-toast__text">{item.message}</p>
      <button className="st-toast__close" type="button" onClick={() => onDone(item.id)}>
        <CloseIcon />
        <span className="sr-only">Dismiss</span>
      </button>
    </li>
  );
}

export default function Toaster() {
  const [items, setItems] = useState<ToastItem[]>([]);
  const done = useCallback((id: number) => setItems((all) => all.filter((t) => t.id !== id)), []);

  useEffect(() => {
    const add = (event: Event) => {
      const detail = (event as CustomEvent<ToastItem>).detail;
      if (!detail?.message) return;
      // keep the last three; older ones give way
      setItems((all) => [...all, detail].slice(-3));
    };
    window.addEventListener(EVENT, add);
    return () => window.removeEventListener(EVENT, add);
  }, []);

  const polite = items.filter((t) => t.tone !== 'error');
  const urgent = items.filter((t) => t.tone === 'error');

  return (
    <div className="st-toasts">
      <ol className="st-toasts__list" aria-live="assertive" aria-relevant="additions" aria-label="Errors">
        {urgent.map((t) => (
          <ToastCard key={t.id} item={t} onDone={done} />
        ))}
      </ol>
      <ol className="st-toasts__list" aria-live="polite" aria-relevant="additions" aria-label="Notifications">
        {polite.map((t) => (
          <ToastCard key={t.id} item={t} onDone={done} />
        ))}
      </ol>
    </div>
  );
}
