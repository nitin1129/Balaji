import { describe, expect, it } from 'vitest';
import { isGone } from '@/components/staff/requests/gone';

describe('isGone: a refusal that means the request is no longer there to decide', () => {
  it('drops the card for decided, run-out, let-go and unknown requests', () => {
    for (const m of [
      'Already decided by Ravi: they approved it.',
      'This hold has run out, so the request lapsed. Hold the seats again.',
      'This hold was let go, so the request is closed.',
      'This request is no longer waiting. Open the booking to see where it stands.',
      'We could not find that request.',
    ]) {
      expect(isGone(m)).toBe(true);
    }
  });

  it('keeps the card for a server error, an offline error or a seat problem', () => {
    for (const m of [
      'Not saved. Something went wrong on our side. Try again in a minute.',
      'Not saved. Check the connection and try again.',
      'Those seats are busy right now. Try again.',
      'S5 is not free from Chennai to Trichy. Pick another seat.',
    ]) {
      expect(isGone(m)).toBe(false);
    }
  });
});
