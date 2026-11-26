/* Chat rules with no database or server imports: the chat panel (a client component), the route
   handler and the tests all read these. */

/** Questions the team and agents can tap to send, so the usual first questions take one press. */
export const SUGGESTED_QUESTIONS: string[] = [
  'Where will you board?',
  'How many sleeper and how many seater?',
  'Which date do you travel?',
  'Names and ages of everyone travelling?',
  'Is this number on WhatsApp?',
];

/** The longest message, in characters. */
export const MAX_MESSAGE = 1000;

/** How often an open chat asks for new messages: every 4 s while seen, every 20 s while the tab is hidden. */
export const POLL_MS = { open: 4000, hidden: 20000 } as const;

/** How often the sidebar badges and the bell count are refreshed. */
export const BADGE_POLL_MS = 30000;

/** The customer's thread (the customer and whoever owns the enquiry), or the agent and the trip's conductor. */
export type ThreadKind = 'customer' | 'conductor';

export const THREAD_KINDS: readonly ThreadKind[] = ['customer', 'conductor'];

export function isThreadKind(v: unknown): v is ThreadKind {
  return v === 'customer' || v === 'conductor';
}

/** Any thread: an enquiry's (ThreadKind), or `trip`, one agent and a trip's conductor. */
export type AnyThreadKind = ThreadKind | 'trip';

/** Where an agent's chat with a trip's conductor lives. */
export function tripChatHref(tripId: number): string {
  return `/agent/trips/${tripId}/chat`;
}

/** What decides who may use a trip thread: its agent, and the trip's conductor now (null: none yet). */
export type TripThreadContext = { agentId: number; conductorId: number | null };

/**
 * Who may use a trip thread (an agent and the bus's conductor, about one trip):
 *  - the thread's own agent writes while the trip has a conductor (reads while it has none);
 *  - the trip's conductor writes (a conductor taken off the trip no longer sees it);
 *  - admin reads; nobody else, not another agent, not another conductor.
 */
export function tripThreadAccess(ctx: TripThreadContext, viewer: { id: number; role: string }): ThreadAccess {
  if (!viewer || typeof viewer.id !== 'number') return null;
  switch (viewer.role) {
    case 'agent':
      return viewer.id === ctx.agentId ? (ctx.conductorId !== null ? 'write' : 'read') : null;
    case 'conductor':
      return ctx.conductorId !== null && viewer.id === ctx.conductorId ? 'write' : null;
    case 'admin':
      return 'read';
    default:
      return null;
  }
}

/**
 * A message as it may be stored: plain text, trimmed, line breaks kept (at most two in a row),
 * other control characters removed, not blank and at most MAX_MESSAGE characters. Markup stays text.
 */
export function cleanMessage(raw: unknown): { ok: true; body: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') return { ok: false, error: 'Type a message first.' };
  const body = raw
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex -- removing control characters is the point
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (body.length === 0) return { ok: false, error: 'Type a message first.' };
  if (body.length > MAX_MESSAGE) return { ok: false, error: `Keep it under ${MAX_MESSAGE} characters (this one is ${body.length}).` };
  return { ok: true, body };
}

/** A number from the polling query (`?after=12`): a whole number from 0, else 0. */
export function afterId(raw: string | null | undefined): number {
  if (!raw || !/^\d{1,15}$/.test(raw)) return 0;
  const n = Number(raw);
  return Number.isSafeInteger(n) ? n : 0;
}

/** A badge count as shown: "9+" past nine. */
export function badgeText(n: number): string {
  return n > 9 ? '9+' : String(n);
}

/** The poll delay for a document that is or is not visible. */
export function pollDelay(visible: boolean): number {
  return visible ? POLL_MS.open : POLL_MS.hidden;
}

/** What decides who may use an enquiry's threads. */
export type ThreadContext = {
  customerId: number;
  /** Who claimed the enquiry, and their role (an agent owns it; anyone else keeps it on the team side). */
  claimedBy: number | null;
  claimerRole: string | null;
  route: 'agents' | 'team';
  /** When the agents' window ends and the team queue has it. */
  teamAt: Date;
  /** The trip's conductor. */
  conductorId: number | null;
};

export type ThreadAccess = 'write' | 'read' | null;

/**
 * Who may use a thread (step 6, "Threads"):
 *  - customer thread: the customer; the claiming agent; the team once it is on the team side (sent
 *    straight to the team, past the agents' window, or claimed by the team or admin), hidden from
 *    the team while an agent owns it; admin writes on the team side and reads an agent's.
 *  - conductor thread: the claiming agent and the trip's conductor write (the conductor reads it
 *    once no agent owns the enquiry any more); admin reads; nobody else.
 */
export function threadAccess(ctx: ThreadContext, kind: ThreadKind, viewer: { id: number; role: string }, now: Date): ThreadAccess {
  if (!viewer || typeof viewer.id !== 'number') return null;
  const agentOwned = ctx.claimedBy !== null && ctx.claimerRole === 'agent';
  const teamSide = !agentOwned && (ctx.route === 'team' || now.getTime() >= ctx.teamAt.getTime() || ctx.claimedBy !== null);
  if (kind === 'customer') {
    switch (viewer.role) {
      case 'customer':
        return viewer.id === ctx.customerId ? 'write' : null;
      case 'agent':
        return agentOwned && viewer.id === ctx.claimedBy ? 'write' : null;
      case 'team':
        return teamSide ? 'write' : null;
      case 'admin':
        return agentOwned ? 'read' : 'write';
      default:
        return null;
    }
  }
  switch (viewer.role) {
    case 'agent':
      return agentOwned && viewer.id === ctx.claimedBy ? 'write' : null;
    case 'conductor':
      return ctx.conductorId !== null && viewer.id === ctx.conductorId ? (agentOwned ? 'write' : 'read') : null;
    case 'admin':
      return 'read';
    default:
      return null;
  }
}

/** Who may send a payment screenshot: the customer in their thread, the agent in the conductor thread (forwarding one). */
export function maySendScreenshot(kind: AnyThreadKind, role: string): boolean {
  return (kind === 'customer' && role === 'customer') || (kind === 'conductor' && role === 'agent');
}

/** Who sees the suggested questions: the people answering a customer (team, admin, agent). */
export function showsSuggestions(kind: AnyThreadKind, role: string): boolean {
  return kind === 'customer' && (role === 'team' || role === 'admin' || role === 'agent');
}
