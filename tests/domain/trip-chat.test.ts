import { describe, expect, it } from 'vitest';
import { maySendScreenshot, showsSuggestions, tripChatHref, tripThreadAccess } from '@/lib/domain/chat';

/* An agent's chat with a trip's conductor: only that agent and that trip's conductor write; admin reads. */

describe('trip chat access', () => {
  const ctx = { agentId: 7, conductorId: 3 };

  it('lets the thread’s own agent and the trip’s conductor write', () => {
    expect(tripThreadAccess(ctx, { id: 7, role: 'agent' })).toBe('write');
    expect(tripThreadAccess(ctx, { id: 3, role: 'conductor' })).toBe('write');
  });

  it('shuts out another agent and another conductor', () => {
    expect(tripThreadAccess(ctx, { id: 8, role: 'agent' })).toBeNull();
    expect(tripThreadAccess(ctx, { id: 4, role: 'conductor' })).toBeNull();
  });

  it('lets admin read only, and nobody else in', () => {
    expect(tripThreadAccess(ctx, { id: 1, role: 'admin' })).toBe('read');
    expect(tripThreadAccess(ctx, { id: 2, role: 'team' })).toBeNull();
    expect(tripThreadAccess(ctx, { id: 7, role: 'customer' })).toBeNull();
  });

  it('leaves the agent reading only while the trip has no conductor', () => {
    expect(tripThreadAccess({ agentId: 7, conductorId: null }, { id: 7, role: 'agent' })).toBe('read');
    expect(tripThreadAccess({ agentId: 7, conductorId: null }, { id: 3, role: 'conductor' })).toBeNull();
  });

  it('takes no screenshots and no suggested questions', () => {
    expect(maySendScreenshot('trip', 'agent')).toBe(false);
    expect(showsSuggestions('trip', 'agent')).toBe(false);
  });

  it('lives on the agent’s trip page', () => {
    expect(tripChatHref(12)).toBe('/agent/trips/12/chat');
  });
});
