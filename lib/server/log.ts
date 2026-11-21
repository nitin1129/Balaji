import { DrizzleQueryError } from 'drizzle-orm';

/* Server errors go to the log without secrets. A failed query's error carries its SQL and the
   values it was sent (Drizzle puts `params` in the message; mysql2 adds `sql` with the values
   filled in), and those values can be a password hash, a phone number or an email. So only the
   kind of error and the database's own codes are kept, never the query, its values or extra fields. */

export type SafeErrorPart = {
  name: string;
  message?: string;
  code?: string;
  errno?: number;
  sqlState?: string;
  sqlMessage?: string;
};

/** The error and its causes, outermost first, reduced to what is safe to log. */
export function safeError(error: unknown): SafeErrorPart[] {
  const parts: SafeErrorPart[] = [];
  let e: unknown = error;
  for (let depth = 0; depth < 5 && e !== undefined; depth++) {
    if (e === null || typeof e !== 'object') {
      parts.push({ name: e === null ? 'null' : typeof e });
      break;
    }
    const err = e as Record<string, unknown> & { name?: unknown; message?: unknown; cause?: unknown };
    // the class's name says more than `name` (Drizzle's query error leaves it as plain "Error")
    const kind = e.constructor?.name;
    const part: SafeErrorPart = { name: kind && kind !== 'Object' ? kind : typeof err.name === 'string' ? err.name : 'object' };
    if (typeof err.code === 'string') part.code = err.code;
    if (typeof err.errno === 'number') part.errno = err.errno;
    if (typeof err.sqlState === 'string') part.sqlState = err.sqlState;
    if (typeof err.sqlMessage === 'string') part.sqlMessage = err.sqlMessage;
    // an ordinary error's message is kept; one that carries anything more (query, params, sql) is not
    const extra = Object.keys(err).filter((k) => k !== 'cause');
    if (!(e instanceof DrizzleQueryError) && extra.length === 0 && typeof err.message === 'string') part.message = err.message;
    parts.push(part);
    e = err.cause;
  }
  return parts;
}

/** console.error with the error made safe first. */
export function logError(label: string, error: unknown): void {
  console.error(label, safeError(error));
}
