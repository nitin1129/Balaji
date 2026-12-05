import { listenerDrift } from '@/lib/domain/listener-drift';

/*
 * Who is on the radio right now: each open radio page checks in every 30 seconds (while it is on
 * screen or playing), and a page heard from in the last 70 seconds counts. Kept in this server's
 * memory, not the database: a restart starts the count again from zero within a minute.
 */

const WINDOW_MS = 70_000;
const MAX_TRACKED = 50_000;
const ID = /^[a-z0-9]{12,48}$/;

const g = globalThis as unknown as { __busListeners?: Map<string, number> };
const seen: Map<string, number> = (g.__busListeners ??= new Map());

function prune(now: number) {
  for (const [id, at] of seen) if (now - at > WINDOW_MS) seen.delete(id);
}

/** A radio page checked in. Returns false for an id that is not one of ours. */
export function checkIn(id: unknown, now: number = Date.now()): boolean {
  if (typeof id !== 'string' || !ID.test(id)) return false;
  if (!seen.has(id) && seen.size >= MAX_TRACKED) prune(now);
  if (!seen.has(id) && seen.size >= MAX_TRACKED) return false;
  seen.set(id, now);
  return true;
}

/** The real number of radio pages open (or playing) right now. */
export function liveCount(now: number = Date.now()): number {
  prune(now);
  return seen.size;
}

/** What everyone but an admin sees: the real count plus the time's 3-digit drift. */
export function shownCount(now: number = Date.now()): number {
  return liveCount(now) + listenerDrift(now);
}

/** Tests only. */
export function _resetListeners() {
  seen.clear();
}
