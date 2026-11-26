// Server only. The `server-only` package is not installed in this app (nothing is added for it), so
// this note stands in for `import 'server-only'`: never import this module from a client component.
import { db as appDb } from '@/lib/db/client';
import { sweepExpired } from '@/lib/server/holds';
import { logError } from '@/lib/server/log';
import { sweepNotices } from '@/lib/server/notifications';

/* Staff pages make run-out holds permanent before they read seats or bookings. A page load does a
   small batch (20, oldest first); the cron route does the rest. Reads already treat a run-out hold as
   gone, so a page never waits on a big sweep, and a failed sweep never stops the page. A desk passes
   its trip: that trip is swept first, so its own holds are tidied even when older ones wait elsewhere. */

export const PAGE_SWEEP_LIMIT = 20;

export async function sweepFirst(now: Date = new Date(), tripId?: number): Promise<void> {
  try {
    if (tripId) await sweepExpired(now, appDb, PAGE_SWEEP_LIMIT, { tripId });
    await sweepExpired(now, appDb, PAGE_SWEEP_LIMIT);
    // enquiries past the agents' window move to the team, escalated seat requests: notices, once each
    await sweepNotices(now);
  } catch (error) {
    logError('Sweeping run-out holds failed', error);
  }
}
