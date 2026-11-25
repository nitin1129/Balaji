import { db as appDb } from '@/lib/db/client';
import { sweepExpired } from '@/lib/server/holds';
import { logError } from '@/lib/server/log';

/* Staff pages make run-out holds permanent before they read seats or bookings. A page load does a
   small batch (20, oldest first); the cron route does the rest. Reads already treat a run-out hold as
   gone, so a page never waits on a big sweep, and a failed sweep never stops the page. */

export const PAGE_SWEEP_LIMIT = 20;

export async function sweepFirst(now: Date = new Date()): Promise<void> {
  try {
    await sweepExpired(now, appDb, PAGE_SWEEP_LIMIT);
  } catch (error) {
    logError('Sweeping run-out holds failed', error);
  }
}
