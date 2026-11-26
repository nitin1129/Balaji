import { istDateKey } from '@/lib/format';

/* Enquiry routing rules (spec section 6), pure so the server and the tests share them.

   An enquiry goes to the agents of its boarding or drop city first. If none of them claims it by
   `team_at` it falls to the ticket team's queue. `team_at` is the time it was sent plus
   enquiryClaimMinutes (15), or plus enquiryClaimMinutesSoon (5) when the customer boards today or
   tomorrow, India time. It is fixed when the enquiry is sent, so changing the setting only moves
   new enquiries. */

const MIN = 60_000;
const DAY_MS = 86_400_000;

export type ClaimWindow = { enquiryClaimMinutes: number; enquiryClaimMinutesSoon: number };
export type Route = 'agents' | 'team';

/** Boarding today or tomorrow in India: the shorter agent window, and the team answers these first. */
export function isUrgent(boardAt: Date, now: Date): boolean {
  const day = istDateKey(boardAt);
  return day === istDateKey(now) || day === istDateKey(new Date(now.getTime() + DAY_MS));
}

/** When an enquiry sent at `createdAt` moves to the team queue if no agent has claimed it. */
export function teamAt(createdAt: Date, boardAt: Date, s: ClaimWindow): Date {
  const minutes = isUrgent(boardAt, createdAt) ? s.enquiryClaimMinutesSoon : s.enquiryClaimMinutes;
  return new Date(createdAt.getTime() + Math.max(0, minutes) * MIN);
}

/** "Chat with our team", or no agent for either city: straight to the team. Otherwise the agents first. */
export function routeFor(hasAgents: boolean, asked: Route): Route {
  return asked === 'team' || !hasAgents ? 'team' : 'agents';
}

/** Still with the agents: routed to them, nobody has claimed it, and the window is open. */
export function inAgentWindow(e: { route: Route; teamAt: Date; claimedBy: number | null }, now: Date): boolean {
  return e.route === 'agents' && e.claimedBy === null && now.getTime() < e.teamAt.getTime();
}

/** Where an open enquiry stands: with the agents, or in the team queue (routed there, or the window passed). */
export function sideOf(e: { route: Route; teamAt: Date; claimedBy: number | null }, now: Date): 'agents' | 'team' {
  return inAgentWindow(e, now) ? 'agents' : 'team';
}

/** Two cities are the same city: case and spaces do not count ("  trichy " is "Trichy"). */
export function sameCity(a: string, b: string): boolean {
  return tidyCity(a).toLowerCase() === tidyCity(b).toLowerCase();
}

/** A city as it is stored: trimmed, single spaces, each word capitalised ("  trichy " -> "Trichy"). */
export function tidyCity(raw: string): string {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .replace(/(^|[\s-])(\p{L})/gu, (_, sep: string, c: string) => sep + c.toUpperCase());
}

export type Orderable = { id: number; urgent: boolean; boardAt: Date; createdAt: Date };

/** The queue's order: urgent first, then the soonest boarding, then the oldest enquiry. */
export function queueOrder(a: Orderable, b: Orderable): number {
  return (
    Number(b.urgent) - Number(a.urgent) ||
    a.boardAt.getTime() - b.boardAt.getTime() ||
    a.createdAt.getTime() - b.createdAt.getTime() ||
    a.id - b.id
  );
}

/** "12 min left", "Less than a minute left", or null when the window has closed. For the agent's countdown. */
export function windowLeft(teamAtValue: Date, now: Date): string | null {
  const ms = teamAtValue.getTime() - now.getTime();
  if (ms <= 0) return null;
  const minutes = Math.floor(ms / MIN);
  if (minutes < 1) return 'Less than a minute left';
  if (minutes < 60) return `${minutes} min left`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h ${minutes % 60} min left`;
}

/** A commission rate in basis points as people read it: 250 -> "2.5 %". */
export function bpsWords(bps: number): string {
  const pct = bps / 100;
  return `${Number.isInteger(pct) ? pct : pct.toFixed(2).replace(/0$/, '')} %`;
}

/** A percent as typed ("2.5", "2,5 %") to basis points, or null when it is not a rate from 0 to 50 %. */
export function percentToBps(raw: string): number | null {
  const t = String(raw ?? '').replace('%', '').replace(',', '.').trim();
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(t)) return null;
  const bps = Math.round(Number(t) * 100);
  return bps >= 0 && bps <= 5000 ? bps : null;
}
