'use client';

import { useEffect, useRef } from 'react';

/**
 * Run `tick` again and again: every `visibleMs` while the page is seen, every `hiddenMs` while the
 * tab is hidden, at once when the page comes back into view, and never after unmount. A tick that
 * returns false stops the loop (signed out, the thread is gone). Ticks never overlap.
 */
export function usePoll(tick: (visible: boolean) => Promise<boolean | void>, visibleMs: number, hiddenMs: number, enabled = true): void {
  const tickRef = useRef(tick);
  useEffect(() => {
    tickRef.current = tick;
  }, [tick]);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let running = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const visible = () => document.visibilityState === 'visible';

    const schedule = () => {
      if (stopped) return;
      clearTimeout(timer);
      timer = setTimeout(run, visible() ? visibleMs : hiddenMs);
    };
    const run = async () => {
      if (stopped || running) return;
      running = true;
      try {
        const keep = await tickRef.current(visible());
        if (keep === false) stopped = true;
      } catch {
        // a dropped connection: try again on the next beat
      } finally {
        running = false;
      }
      schedule();
    };
    const onVisible = () => {
      if (visible()) {
        clearTimeout(timer);
        void run();
      } else schedule();
    };

    schedule();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, visibleMs, hiddenMs]);
}
