import { describe, expect, it } from 'vitest';
import { bpsWords, inAgentWindow, isUrgent, percentToBps, queueOrder, routeFor, sameCity, teamAt, tidyCity, windowLeft } from '@/lib/domain/queue';

const S = { enquiryClaimMinutes: 15, enquiryClaimMinutesSoon: 5 };
const MIN = 60_000;

describe('teamAt', () => {
  it('gives the agents 15 minutes when boarding is days away', () => {
    const created = new Date('2026-11-26T06:00:00Z');
    const board = new Date('2026-11-29T15:00:00Z');
    expect(teamAt(created, board, S).getTime()).toBe(created.getTime() + 15 * MIN);
  });

  it('gives them 5 minutes when boarding is tomorrow in India, across midnight UTC', () => {
    // 20:00 UTC on the 26th is 01:30 on the 27th in India; boarding 22:00 IST on the 28th is "tomorrow"
    const created = new Date('2026-11-26T20:00:00Z');
    const board = new Date('2026-11-28T16:30:00Z');
    expect(teamAt(created, board, S).getTime()).toBe(created.getTime() + 5 * MIN);
  });
});

describe('isUrgent', () => {
  const now = new Date('2026-11-26T06:00:00Z'); // 11:30 IST on the 26th
  it('is today or tomorrow in India', () => {
    expect(isUrgent(new Date('2026-11-26T15:00:00Z'), now)).toBe(true);
    expect(isUrgent(new Date('2026-11-27T15:00:00Z'), now)).toBe(true);
    expect(isUrgent(new Date('2026-11-28T15:00:00Z'), now)).toBe(false);
  });
});

describe('routeFor', () => {
  it('sends to agents only when there are some and the customer did not ask for the team', () => {
    expect(routeFor(true, 'agents')).toBe('agents');
    expect(routeFor(false, 'agents')).toBe('team');
    expect(routeFor(true, 'team')).toBe('team');
  });
});

describe('the agent window', () => {
  const at = new Date('2026-11-26T06:15:00Z');
  it('is open until team_at for an unclaimed agent enquiry', () => {
    expect(inAgentWindow({ route: 'agents', teamAt: at, claimedBy: null }, new Date(at.getTime() - 1000))).toBe(true);
    expect(inAgentWindow({ route: 'agents', teamAt: at, claimedBy: null }, at)).toBe(false);
    expect(inAgentWindow({ route: 'agents', teamAt: at, claimedBy: 4 }, new Date(at.getTime() - 1000))).toBe(false);
    expect(inAgentWindow({ route: 'team', teamAt: at, claimedBy: null }, new Date(at.getTime() - 1000))).toBe(false);
  });
  it('counts down in words', () => {
    expect(windowLeft(at, new Date(at.getTime() - 12 * MIN - 5000))).toBe('12 min left');
    expect(windowLeft(at, new Date(at.getTime() - 20_000))).toBe('Less than a minute left');
    expect(windowLeft(at, at)).toBeNull();
  });
});

describe('cities', () => {
  it('are tidied and matched without case or spaces', () => {
    expect(tidyCity('  trichy ')).toBe('Trichy');
    expect(tidyCity('new   delhi')).toBe('New Delhi');
    expect(sameCity('madurai', 'Madurai ')).toBe(true);
    expect(sameCity('Madurai', 'Trichy')).toBe(false);
  });
});

describe('queueOrder', () => {
  it('puts urgent first, then the soonest boarding, then the oldest', () => {
    const t = (h: number) => new Date(Date.UTC(2026, 10, 26, h));
    const items = [
      { id: 1, urgent: false, boardAt: t(10), createdAt: t(1) },
      { id: 2, urgent: true, boardAt: t(12), createdAt: t(2) },
      { id: 3, urgent: true, boardAt: t(11), createdAt: t(3) },
      { id: 4, urgent: true, boardAt: t(11), createdAt: t(0) },
    ];
    expect(items.sort(queueOrder).map((i) => i.id)).toEqual([4, 3, 2, 1]);
  });
});

describe('commission rates', () => {
  it('read and write as percents', () => {
    expect(bpsWords(250)).toBe('2.5 %');
    expect(bpsWords(500)).toBe('5 %');
    expect(percentToBps('2.5')).toBe(250);
    expect(percentToBps('50')).toBe(5000);
    expect(percentToBps('50.01')).toBeNull();
    expect(percentToBps('abc')).toBeNull();
  });
});
