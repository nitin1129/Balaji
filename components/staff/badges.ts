'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { BADGE_POLL_MS } from '@/lib/domain/chat';
import type { NavKey } from './nav';

/* One poller for the staff shell's counts (the sidebar badges and the bell), shared by every
   component that shows one: GET /api/badges every 30 s while the page is seen, at once when it comes
   back into view, and after navigating. Stops when nothing shows a count any more. */

export type Badges = { nav: Partial<Record<NavKey, number>>; notices: number };

let state: Badges = { nav: {}, notices: 0 };
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
let running = false;
let stopped = false;

const emit = () => listeners.forEach((l) => l());

async function refresh(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const res = await fetch('/api/badges', { cache: 'no-store', credentials: 'same-origin' });
    if (res.status === 401) {
      stopped = true;
      return;
    }
    if (res.ok) {
      const data = (await res.json()) as Badges;
      state = { nav: data.nav ?? {}, notices: Number(data.notices) || 0 };
      emit();
    }
  } catch {
    // offline: keep the last counts
  } finally {
    running = false;
  }
}

function schedule() {
  clearTimeout(timer);
  if (stopped || listeners.size === 0 || document.visibilityState !== 'visible') return;
  timer = setTimeout(async () => {
    await refresh();
    schedule();
  }, BADGE_POLL_MS);
}

function onVisible() {
  if (document.visibilityState === 'visible') void refresh().then(schedule);
  else clearTimeout(timer);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    stopped = false;
    document.addEventListener('visibilitychange', onVisible);
    void refresh().then(schedule);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    }
  };
}

const EMPTY: Badges = { nav: {}, notices: 0 };

/** The live counts. `refreshOn` (the path): fetch again when it changes. */
export function useBadges(refreshOn?: string): Badges {
  const value = useSyncExternalStore(
    subscribe,
    () => state,
    () => EMPTY,
  );
  useEffect(() => {
    if (refreshOn !== undefined && listeners.size > 0) void refresh();
  }, [refreshOn]);
  return value;
}

/** Set the bell's count at once (after marking notices read), before the next poll. */
export function setNoticeCount(n: number): void {
  state = { ...state, notices: Math.max(0, n) };
  emit();
}

/** Fetch the counts again now (after reading a chat, say). */
export function refreshBadges(): void {
  void refresh();
}
