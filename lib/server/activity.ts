import { db as appDb, type DbOrTx } from '@/lib/db/client';
import { activityLog } from '@/lib/db/schema';

/**
 * Note a change in the activity log: who (or null for Bus Radio itself), what was done (`create`, `update`, `disable`...),
 * to which kind of thing (`bus`, `trip`, `user`...) and its id. `data` is any JSON-friendly
 * detail. Pass the transaction as `database` when the change itself runs in one, so the
 * entry is kept or rolled back with it.
 *
 * MariaDB keeps json columns as text: whoever reads `data` back must accept a string too.
 */
export async function logActivity(
  /** Null for Bus Radio itself (a hold running out). */
  userId: number | null,
  action: string,
  entity: string,
  entityId: number | null,
  data?: unknown,
  database: DbOrTx = appDb,
): Promise<void> {
  await database.insert(activityLog).values({
    userId,
    action,
    entity,
    entityId,
    data: data === undefined ? null : data,
  });
}

/** Read a `data` value back from the log, whether the driver gave an object or a string. */
export function parseActivityData(value: unknown): unknown {
  if (typeof value !== 'string') return value ?? null;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}
