import { describe, expect, it } from 'vitest';
import {
  MAX_MESSAGE,
  POLL_MS,
  SUGGESTED_QUESTIONS,
  afterId,
  badgeText,
  cleanMessage,
  maySendScreenshot,
  pollDelay,
  showsSuggestions,
  threadAccess,
  type ThreadContext,
} from '@/lib/domain/chat';

const NOW = new Date('2027-03-09T06:30:00Z');
const LATER = new Date('2027-03-09T06:45:00Z');

const customer = { id: 1, role: 'customer' };
const other = { id: 2, role: 'customer' };
const agent = { id: 10, role: 'agent' };
const otherAgent = { id: 11, role: 'agent' };
const team = { id: 20, role: 'team' };
const admin = { id: 30, role: 'admin' };
const conductor = { id: 40, role: 'conductor' };
const otherConductor = { id: 41, role: 'conductor' };

const base: ThreadContext = { customerId: 1, claimedBy: null, claimerRole: null, route: 'agents', teamAt: LATER, conductorId: 40 };
const agentOwns: ThreadContext = { ...base, claimedBy: 10, claimerRole: 'agent' };
const teamOwns: ThreadContext = { ...base, claimedBy: 20, claimerRole: 'team' };

describe('cleanMessage', () => {
  it('trims, keeps line breaks and stores markup as text', () => {
    expect(cleanMessage('  hello  ')).toEqual({ ok: true, body: 'hello' });
    expect(cleanMessage('a\r\nb')).toEqual({ ok: true, body: 'a\nb' });
    expect(cleanMessage('a\n\n\n\nb')).toEqual({ ok: true, body: 'a\n\nb' });
    expect(cleanMessage('<b>hi</b>')).toEqual({ ok: true, body: '<b>hi</b>' });
    expect(cleanMessage('bell\u0007 tab\there')).toEqual({ ok: true, body: 'bell tabhere' });
  });

  it('refuses blank, non-text and over 1000 characters', () => {
    expect(cleanMessage('   ').ok).toBe(false);
    expect(cleanMessage(null).ok).toBe(false);
    expect(cleanMessage(12).ok).toBe(false);
    expect(cleanMessage('x'.repeat(MAX_MESSAGE)).ok).toBe(true);
    const long = cleanMessage('x'.repeat(MAX_MESSAGE + 1));
    expect(long.ok).toBe(false);
    if (!long.ok) expect(long.error).toMatch(/1000/);
  });
});

describe('small rules', () => {
  it('reads the polling cursor as a whole number from 0', () => {
    expect(afterId('42')).toBe(42);
    expect(afterId(null)).toBe(0);
    expect(afterId('-1')).toBe(0);
    expect(afterId('1e3')).toBe(0);
    expect(afterId('9'.repeat(20))).toBe(0);
  });

  it('caps badges at 9+', () => {
    expect(badgeText(3)).toBe('3');
    expect(badgeText(9)).toBe('9');
    expect(badgeText(10)).toBe('9+');
  });

  it('polls every 4 s seen and 20 s hidden', () => {
    expect(POLL_MS).toEqual({ open: 4000, hidden: 20000 });
    expect(pollDelay(true)).toBe(4000);
    expect(pollDelay(false)).toBe(20000);
  });

  it('has the five suggested questions, shown to the people answering a customer', () => {
    expect(SUGGESTED_QUESTIONS).toHaveLength(5);
    expect(SUGGESTED_QUESTIONS).toContain('Where will you board?');
    expect(showsSuggestions('customer', 'team')).toBe(true);
    expect(showsSuggestions('customer', 'agent')).toBe(true);
    expect(showsSuggestions('customer', 'customer')).toBe(false);
    expect(showsSuggestions('conductor', 'agent')).toBe(false);
  });

  it('takes screenshots from the customer in their thread and the agent in the conductor thread only', () => {
    expect(maySendScreenshot('customer', 'customer')).toBe(true);
    expect(maySendScreenshot('conductor', 'agent')).toBe(true);
    expect(maySendScreenshot('customer', 'team')).toBe(false);
    expect(maySendScreenshot('customer', 'agent')).toBe(false);
    expect(maySendScreenshot('conductor', 'conductor')).toBe(false);
  });
});

describe('threadAccess: the customer thread', () => {
  it('the customer writes their own, never another customer', () => {
    expect(threadAccess(base, 'customer', customer, NOW)).toBe('write');
    expect(threadAccess(base, 'customer', other, NOW)).toBeNull();
  });

  it('the claiming agent writes; another agent, or any agent before claiming, gets nothing', () => {
    expect(threadAccess(agentOwns, 'customer', agent, NOW)).toBe('write');
    expect(threadAccess(agentOwns, 'customer', otherAgent, NOW)).toBeNull();
    expect(threadAccess(base, 'customer', agent, NOW)).toBeNull();
  });

  it('the team: hidden while an agent owns it or inside the agents window, writes once it is the team side', () => {
    expect(threadAccess(agentOwns, 'customer', team, LATER)).toBeNull();
    expect(threadAccess(base, 'customer', team, NOW)).toBeNull();
    expect(threadAccess(base, 'customer', team, LATER)).toBe('write');
    expect(threadAccess({ ...base, route: 'team' }, 'customer', team, NOW)).toBe('write');
    expect(threadAccess(teamOwns, 'customer', team, NOW)).toBe('write');
  });

  it('admin writes on the team side and only reads an agent-owned one', () => {
    expect(threadAccess(teamOwns, 'customer', admin, NOW)).toBe('write');
    expect(threadAccess(agentOwns, 'customer', admin, NOW)).toBe('read');
  });

  it('conductors never see the customer thread', () => {
    expect(threadAccess(agentOwns, 'customer', conductor, NOW)).toBeNull();
  });
});

describe('threadAccess: the conductor thread', () => {
  it('the claiming agent and the trip conductor write', () => {
    expect(threadAccess(agentOwns, 'conductor', agent, NOW)).toBe('write');
    expect(threadAccess(agentOwns, 'conductor', conductor, NOW)).toBe('write');
  });

  it('another trip conductor, another agent, the team and customers get nothing; admin reads', () => {
    expect(threadAccess(agentOwns, 'conductor', otherConductor, NOW)).toBeNull();
    expect(threadAccess(agentOwns, 'conductor', otherAgent, NOW)).toBeNull();
    expect(threadAccess(agentOwns, 'conductor', team, NOW)).toBeNull();
    expect(threadAccess(agentOwns, 'conductor', customer, NOW)).toBeNull();
    expect(threadAccess(agentOwns, 'conductor', admin, NOW)).toBe('read');
  });

  it('once no agent owns the enquiry, the conductor can only read it', () => {
    expect(threadAccess(teamOwns, 'conductor', conductor, NOW)).toBe('read');
    expect(threadAccess(teamOwns, 'conductor', agent, NOW)).toBeNull();
  });
});
