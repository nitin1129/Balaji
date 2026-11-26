// Where a customer's enquiry stands, in their words: the seven steps they see on Enquiries and the
// tracking page. Pure, so the pages and the tests share it. The enquiry's own status has five open
// values; two more steps come from what happened around it: the person handling it wrote to the
// customer (Contacting you), and a UPI pay request went out for the held seats (Waiting for payment).

import type { EnquiryStatus } from '@/lib/db/schema';

export type Stage = 'received' | 'processing' | 'contacting' | 'held' | 'awaiting_pay' | 'checking' | 'ticketed' | 'cancelled' | 'expired';
export type OpenStage = Exclude<Stage, 'cancelled' | 'expired'>;
export type StageTone = 'wait' | 'move' | 'act' | 'good' | 'off';

/** The steps in order, each with what the customer reads while it is the next one to come. */
export const STAGE_STEPS: { id: OpenStage; title: string; waiting: string }[] = [
  { id: 'received', title: 'Received', waiting: 'Sending your enquiry.' },
  { id: 'processing', title: 'Being processed', waiting: 'Waiting for someone to pick it up.' },
  { id: 'contacting', title: 'Contacting you', waiting: 'Expect a call, or a message in the chat, about your seats.' },
  { id: 'held', title: 'Seats held', waiting: 'They check seats with the bus and hold them for you.' },
  { id: 'awaiting_pay', title: 'Waiting for payment', waiting: 'A UPI payment request comes next, here and in the chat.' },
  { id: 'checking', title: 'Payment checked', waiting: 'Pay by UPI before the hold ends, then send the payment screenshot in the chat.' },
  { id: 'ticketed', title: 'Ticket issued', waiting: 'Your ticket opens here as soon as it is issued.' },
];

/** While a payment is being checked, the Payment checked step says so. */
const CHECKING_NOW = 'We are checking your payment. This usually takes a few minutes.';

/** The chip on a list row: what is true right now, in a few words. */
export const STAGE_CHIP: Record<Stage, { label: string; tone: StageTone }> = {
  received: { label: 'Received', tone: 'wait' },
  processing: { label: 'Being processed', tone: 'move' },
  contacting: { label: 'Contacting you', tone: 'move' },
  held: { label: 'Seats held', tone: 'move' },
  awaiting_pay: { label: 'Waiting for payment', tone: 'act' },
  checking: { label: 'Checking payment', tone: 'move' },
  ticketed: { label: 'Ticket issued', tone: 'good' },
  cancelled: { label: 'Cancelled', tone: 'off' },
  expired: { label: 'Expired', tone: 'off' },
};

export type StageFacts = {
  /** The agent or the ticket team has written to the customer in the enquiry's chat. */
  contacted: boolean;
  /** A UPI pay request is open for the held seats. */
  payAsked: boolean;
};

/** The step an enquiry is on now. */
export function stageOf(status: EnquiryStatus, facts: StageFacts): Stage {
  switch (status) {
    case 'sent':
      return 'received';
    case 'claimed':
      return facts.contacted ? 'contacting' : 'processing';
    case 'seats_held':
      return facts.payAsked ? 'awaiting_pay' : 'held';
    case 'payment_check':
      return 'checking';
    case 'ticketed':
      return 'ticketed';
    case 'cancelled':
      return 'cancelled';
    default:
      return 'expired';
  }
}

/** The step an event kind marks as reached ("seats_held" -> Seats held). */
const EVENT_STEP: Record<string, OpenStage> = {
  sent: 'received',
  claimed: 'processing',
  seats_held: 'held',
  payment_check: 'checking',
  ticketed: 'ticketed',
};

const stepIndex = (id: OpenStage) => STAGE_STEPS.findIndex((s) => s.id === id);

export type StepState = 'done' | 'current' | 'todo' | 'skipped';
export type StageTimeline = {
  steps: { id: OpenStage; title: string; waiting: string; state: StepState; at: Date | null }[];
  end: { kind: 'cancelled' | 'expired'; at: Date | null } | null;
  /** How many of the seven steps are done (for a progress meter). */
  done: number;
};

/**
 * The tracking page's timeline. Steps up to the current one are done (Payment checked is done only
 * once the ticket is issued); the current one is what is being waited on. A closed enquiry keeps the
 * steps its events reached and skips the rest. `contactedAt` and `payAskedAt` time the two steps
 * that have no event of their own.
 */
export function stageTimeline(
  status: EnquiryStatus,
  events: { kind: string; at: Date }[],
  facts: StageFacts & { contactedAt?: Date | null; payAskedAt?: Date | null },
): StageTimeline {
  const lastAt = (kind: string) => {
    let found: Date | null = null;
    for (const e of events) if (e.kind === kind && (!found || e.at.getTime() >= found.getTime())) found = e.at;
    return found;
  };
  const closed = status === 'cancelled' || status === 'expired';
  const stage = stageOf(status, facts);
  let reached: number;
  if (closed) {
    reached = Math.max(0, ...events.map((e) => (EVENT_STEP[e.kind] ? stepIndex(EVENT_STEP[e.kind]) : -1)));
    if (facts.payAsked) reached = Math.max(reached, stepIndex('awaiting_pay'));
    else if (facts.contacted) reached = Math.max(reached, stepIndex('contacting'));
  } else {
    // the stage reached is done; the step after it is the one being waited on. A payment being
    // checked is the exception: Payment checked is what is waited on, not done.
    reached = stage === 'checking' ? stepIndex('checking') - 1 : stepIndex(stage as OpenStage);
  }
  const atOf = (id: OpenStage): Date | null => {
    if (id === 'contacting') return facts.contactedAt ?? null;
    if (id === 'awaiting_pay') return facts.payAskedAt ?? null;
    const kind = Object.keys(EVENT_STEP).find((k) => EVENT_STEP[k] === id);
    return kind ? lastAt(kind) : null;
  };
  const steps = STAGE_STEPS.map((s, i) => {
    const state: StepState = i <= reached ? 'done' : closed ? 'skipped' : i === reached + 1 ? 'current' : 'todo';
    const waiting = s.id === 'checking' && stage === 'checking' ? CHECKING_NOW : s.waiting;
    return { ...s, waiting, state, at: i <= reached ? atOf(s.id) : null };
  });
  return { steps, end: closed ? { kind: status, at: lastAt(status) } : null, done: steps.filter((s) => s.state === 'done').length };
}

/** Who looks after an enquiry, as the customer sees it. */
export type Handler = { kind: 'agent'; firstName: string } | { kind: 'team'; firstName: string | null };

/** "Ravi Kumar" -> "Ravi". Empty or odd names fall back to null. */
export function firstName(name: string | null | undefined): string | null {
  const first = String(name ?? '').trim().split(/\s+/)[0];
  return first ? first : null;
}

/**
 * Who will contact the customer, before they send: an agent in a city on their route first, with
 * the team as the fallback, or the team straight away.
 */
export type RoutingPreview = { kind: 'agent'; city: string; minutes: number } | { kind: 'team' };

/** The line before Send: "An agent in Trichy will call you within 15 minutes; if not, our ticket team will." */
export function routingLine(r: RoutingPreview): string {
  if (r.kind === 'team') return 'Our ticket team will contact you.';
  return `An agent in ${r.city} will call you within ${r.minutes} ${r.minutes === 1 ? 'minute' : 'minutes'}; if not, our ticket team will.`;
}

/**
 * Who has an open enquiry now, in a line: "Ravi, our agent in Trichy, is handling this",
 * "Our ticket team is handling this", or, still waiting, who picks it up and by when.
 */
export function handlerLine(
  stage: Stage,
  handler: Handler | null,
  waiting: { agentCity: string | null; teamAt: Date | null; now: Date; time: (d: Date) => string },
): string {
  if (stage === 'cancelled' || stage === 'expired') return handler ? `Handled by ${handler.kind === 'agent' ? `${handler.firstName}, a travel agent` : 'our ticket team'}.` : 'Nobody is handling this now.';
  if (handler?.kind === 'agent') return `${handler.firstName}, a travel agent who works with us, is handling this.`;
  if (handler?.kind === 'team') return handler.firstName ? `${handler.firstName} from our ticket team is handling this.` : 'Our ticket team is handling this.';
  if (waiting.agentCity && waiting.teamAt && waiting.teamAt.getTime() > waiting.now.getTime()) {
    return `An agent in ${waiting.agentCity} will pick this up by ${waiting.time(waiting.teamAt)}; if not, our ticket team will.`;
  }
  return 'Our ticket team will pick this up and contact you.';
}
