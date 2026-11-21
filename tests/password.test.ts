import { describe, expect, it } from 'vitest';
import { generatePassword } from '@/lib/password';

describe('generatePassword', () => {
  it('makes four groups of four, easy to read aloud, long enough for any account', () => {
    const p = generatePassword();
    expect(p).toMatch(/^[a-zA-Z2-9]{4}(-[a-zA-Z2-9]{4}){3}$/);
    expect(p.length).toBeGreaterThanOrEqual(10);
  });

  it('never uses letters and digits that are easy to mix up', () => {
    for (let i = 0; i < 200; i++) expect(generatePassword()).not.toMatch(/[01lIoO]/);
  });

  it('always has a lower-case letter, a capital and a digit, and is different every time', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const p = generatePassword();
      expect(p).toMatch(/[a-z]/);
      expect(p).toMatch(/[A-Z]/);
      expect(p).toMatch(/\d/);
      seen.add(p);
    }
    expect(seen.size).toBe(200);
  });
});
