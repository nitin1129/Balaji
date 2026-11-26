import { describe, expect, it } from 'vitest';
import { firstName, handlerLine, routingLine, STAGE_CHIP, STAGE_STEPS, stageOf, stageTimeline } from '@/lib/domain/customer-stage';

const at = (m: number) => new Date(Date.UTC(2026, 10, 26, 6, m));
const time = (d: Date) => `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
const none = { contacted: false, payAsked: false };

describe('stageOf', () => {
  it('reads the five open statuses, and the two steps that come from what happened around them', () => {
    expect(stageOf('sent', none)).toBe('received');
    expect(stageOf('claimed', none)).toBe('processing');
    expect(stageOf('claimed', { contacted: true, payAsked: false })).toBe('contacting');
    expect(stageOf('seats_held', none)).toBe('held');
    expect(stageOf('seats_held', { contacted: true, payAsked: true })).toBe('awaiting_pay');
    expect(stageOf('payment_check', none)).toBe('checking');
    expect(stageOf('ticketed', none)).toBe('ticketed');
    expect(stageOf('cancelled', none)).toBe('cancelled');
    expect(stageOf('expired', none)).toBe('expired');
  });

  it('has a chip for every stage, in plain words', () => {
    expect(STAGE_CHIP.processing.label).toBe('Being processed');
    expect(STAGE_CHIP.awaiting_pay).toEqual({ label: 'Waiting for payment', tone: 'act' });
    expect(STAGE_STEPS.map((s) => s.title)).toEqual(['Received', 'Being processed', 'Contacting you', 'Seats held', 'Waiting for payment', 'Payment checked', 'Ticket issued']);
  });
});

describe('stageTimeline', () => {
  it('a new enquiry: received is done, being processed is next', () => {
    const t = stageTimeline('sent', [{ kind: 'sent', at: at(0) }], none);
    expect(t.steps.map((s) => s.state)).toEqual(['done', 'current', 'todo', 'todo', 'todo', 'todo', 'todo']);
    expect(t.steps[0].at).toEqual(at(0));
    expect(t.done).toBe(1);
    expect(t.end).toBeNull();
  });

  it('times Contacting you and Waiting for payment from the chat and the pay request', () => {
    const t = stageTimeline(
      'seats_held',
      [
        { kind: 'sent', at: at(0) },
        { kind: 'claimed', at: at(2) },
        { kind: 'seats_held', at: at(9) },
      ],
      { contacted: true, payAsked: true, contactedAt: at(4), payAskedAt: at(10) },
    );
    expect(t.steps.map((s) => s.state)).toEqual(['done', 'done', 'done', 'done', 'done', 'current', 'todo']);
    expect(t.steps[2].at).toEqual(at(4));
    expect(t.steps[4].at).toEqual(at(10));
    expect(t.steps[5].waiting).toMatch(/Pay by UPI/);
  });

  it('a payment being checked keeps Payment checked as the step waited on', () => {
    const t = stageTimeline('payment_check', [{ kind: 'payment_check', at: at(20) }], { contacted: true, payAsked: false });
    expect(t.steps[5].state).toBe('current');
    expect(t.steps[5].waiting).toMatch(/checking your payment/);
    expect(t.steps[4].state).toBe('done');
  });

  it('a ticket: every step done', () => {
    const t = stageTimeline('ticketed', [{ kind: 'ticketed', at: at(30) }], none);
    expect(t.steps.every((s) => s.state === 'done')).toBe(true);
    expect(t.steps[6].at).toEqual(at(30));
  });

  it('cancelled: keeps the steps reached, skips the rest, and says when it ended', () => {
    const t = stageTimeline(
      'cancelled',
      [
        { kind: 'sent', at: at(0) },
        { kind: 'claimed', at: at(2) },
        { kind: 'cancelled', at: at(5) },
      ],
      { contacted: true, payAsked: false },
    );
    expect(t.steps.map((s) => s.state)).toEqual(['done', 'done', 'done', 'skipped', 'skipped', 'skipped', 'skipped']);
    expect(t.end).toEqual({ kind: 'cancelled', at: at(5) });
  });
});

describe('who will contact you', () => {
  it('says the agent city and the minutes, or the team', () => {
    expect(routingLine({ kind: 'agent', city: 'Trichy', minutes: 15 })).toBe('An agent in Trichy will call you within 15 minutes; if not, our ticket team will.');
    expect(routingLine({ kind: 'agent', city: 'Trichy', minutes: 1 })).toContain('within 1 minute;');
    expect(routingLine({ kind: 'team' })).toBe('Our ticket team will contact you.');
  });

  it('names who has it by first name only', () => {
    const w = { agentCity: null, teamAt: null, now: at(0), time };
    expect(handlerLine('processing', { kind: 'agent', firstName: 'Ravi' }, w)).toBe('Ravi, a travel agent who works with us, is handling this.');
    expect(handlerLine('processing', { kind: 'team', firstName: 'Priya' }, w)).toBe('Priya from our ticket team is handling this.');
    expect(handlerLine('received', null, { ...w, agentCity: 'Trichy', teamAt: at(15) })).toBe('An agent in Trichy will pick this up by 6:15; if not, our ticket team will.');
    expect(handlerLine('received', null, { ...w, agentCity: 'Trichy', teamAt: at(0) })).toBe('Our ticket team will pick this up and contact you.');
    expect(firstName('  Ravi   Kumar ')).toBe('Ravi');
    expect(firstName('')).toBeNull();
  });
});
